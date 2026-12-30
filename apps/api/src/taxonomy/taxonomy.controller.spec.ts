import { ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service';
import { CategoriesController } from './taxonomy.controller';

type Row = { id: string; userId: string; name: string };

/** Just enough Prisma for create(): a list of category rows. */
function controllerWith(rows: Row[]) {
  const matches = (row: Row, where: { id?: string; userId?: string; name?: { equals: string } }) =>
    (!where.id || row.id === where.id) &&
    (!where.userId || row.userId === where.userId) &&
    (!where.name || row.name.toLowerCase() === where.name.equals.toLowerCase());
  const category = {
    findFirst: async ({ where }: { where: Parameters<typeof matches>[1] }) => rows.find((row) => matches(row, where)) ?? null,
    create: async ({ data }: { data: Omit<Row, 'id'> & { id?: string } }) => {
      const row = { id: data.id ?? 'server-id', ...data };
      rows.push(row);
      return { id: row.id, name: row.name };
    },
  };
  return new CategoriesController({ category } as unknown as PrismaService);
}

describe('creating a category with a client id', () => {
  it('keeps the id the client gave it', async () => {
    const controller = controllerWith([]);
    await expect(controller.create('user-1', { id: 'client-id', name: 'Food' })).resolves.toEqual({ id: 'client-id', name: 'Food' });
  });

  it('returns the row a retried create already added, instead of a name clash', async () => {
    const controller = controllerWith([{ id: 'client-id', userId: 'user-1', name: 'Food' }]);
    await expect(controller.create('user-1', { id: 'client-id', name: 'Food' })).resolves.toEqual({ id: 'client-id', name: 'Food' });
  });

  it("refuses an id that belongs to another user's row", async () => {
    const controller = controllerWith([{ id: 'client-id', userId: 'user-2', name: 'Food' }]);
    await expect(controller.create('user-1', { id: 'client-id', name: 'Food' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('still refuses a name the user already has under another id', async () => {
    const controller = controllerWith([{ id: 'other-id', userId: 'user-1', name: 'food' }]);
    await expect(controller.create('user-1', { id: 'client-id', name: 'Food' })).rejects.toBeInstanceOf(ConflictException);
  });
});
