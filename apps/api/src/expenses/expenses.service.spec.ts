import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service';
import { ExpensesService } from './expenses.service';
import type { ExpenseRow } from './mappers';

const row = (extra: Partial<ExpenseRow>): ExpenseRow => ({
  id: 'expense-1',
  userId: 'user-1',
  kind: 'recurring',
  name: 'Insurance',
  categoryId: null,
  category: null,
  provider: null,
  amountMinor: 5_000n,
  currency: 'NGN',
  paymentMethodId: null,
  paymentMethod: null,
  autoRenew: true,
  status: 'active',
  notes: null,
  intervalUnit: 'month',
  intervalCount: 6,
  anchorDay: 15,
  nextDueDate: new Date('2027-01-15T00:00:00Z'),
  settledAt: null,
  source: 'manual',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  ...extra,
});

/** Just enough Prisma for update(): returns `existing`, records the data written. */
function serviceWith(existing: ExpenseRow) {
  const writes: Record<string, unknown>[] = [];
  const prisma = {
    expense: {
      findFirst: async () => existing,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        writes.push(data);
        return { ...existing, ...data };
      },
    },
    user: { findUniqueOrThrow: async () => ({ timezone: 'UTC' }) },
  } as unknown as PrismaService;
  return { service: new ExpensesService(prisma), writes };
}

describe('ExpensesService.update kind switching', () => {
  it('recurring → one-off drops the schedule and auto-renew', async () => {
    const { service, writes } = serviceWith(row({}));
    const updated = await service.update('user-1', 'expense-1', { kind: 'one_off' });
    expect(writes[0]).toMatchObject({ kind: 'one_off', intervalUnit: null, intervalCount: null, anchorDay: null, autoRenew: false });
    expect(updated.schedule).toBeNull();
  });

  it('one-off → recurring needs a schedule', async () => {
    const { service } = serviceWith(row({ kind: 'one_off', intervalUnit: null, intervalCount: null, anchorDay: null }));
    await expect(service.update('user-1', 'expense-1', { kind: 'recurring' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('a paid one-off → recurring is unpaid again and needs a date unless one is given', async () => {
    const paid = row({
      kind: 'one_off',
      intervalUnit: null,
      intervalCount: null,
      anchorDay: null,
      settledAt: new Date('2026-12-01T00:00:00Z'),
    });
    const withoutDate = serviceWith(paid);
    await withoutDate.service.update('user-1', 'expense-1', { kind: 'recurring', schedule: { unit: 'month', count: 1 } });
    expect(withoutDate.writes[0]).toMatchObject({ kind: 'recurring', settledAt: null, nextDueDate: null, intervalUnit: 'month', intervalCount: 1 });

    const withDate = serviceWith(paid);
    await withDate.service.update('user-1', 'expense-1', {
      kind: 'recurring',
      schedule: { unit: 'month', count: 1 },
      nextDueDate: '2027-01-31',
    });
    expect(withDate.writes[0]).toMatchObject({ nextDueDate: new Date('2027-01-31T00:00:00Z'), anchorDay: 31 });
  });

  it('still rejects a schedule on a one-off', async () => {
    const { service } = serviceWith(row({}));
    await expect(
      service.update('user-1', 'expense-1', { kind: 'one_off', schedule: { unit: 'month', count: 1 } }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('ExpensesService.create with a client id', () => {
  const input = { id: 'expense-1', kind: 'one_off', name: 'Taxi', amountMinor: 5_000, currency: 'NGN', autoRenew: false, status: 'active' } as const;

  /** findUnique answers from `stored` in turn; create fails with `createError` when given. */
  function serviceFor(stored: (ExpenseRow | null)[], createError?: { code: string }) {
    let inserts = 0;
    const prisma = {
      expense: {
        findUnique: async () => stored.shift() ?? null,
        create: async () => {
          inserts += 1;
          if (createError) throw createError;
          return row({ kind: 'one_off', intervalUnit: null, intervalCount: null, anchorDay: null });
        },
      },
      user: { findUniqueOrThrow: async () => ({ timezone: 'UTC' }) },
    } as unknown as PrismaService;
    return { service: new ExpensesService(prisma), inserts: () => inserts };
  }

  it('returns the row a previous attempt created instead of adding another', async () => {
    const { service, inserts } = serviceFor([row({})]);
    expect((await service.create('user-1', input)).id).toBe('expense-1');
    expect(inserts()).toBe(0);
  });

  it('refuses an id that belongs to someone else', async () => {
    const { service } = serviceFor([row({ userId: 'user-2' })]);
    await expect(service.create('user-1', input)).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns the winner when two attempts race', async () => {
    const { service, inserts } = serviceFor([null, row({})], { code: 'P2002' });
    expect((await service.create('user-1', input)).id).toBe('expense-1');
    expect(inserts()).toBe(1);
  });
});
