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
  endsOn: null,
  nextDueDate: new Date('2027-01-15T00:00:00Z'),
  settledAt: null,
  source: 'manual',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  ...extra,
});

/** Just enough Prisma for update(): returns `existing`, records the data written. `paid`: a payment already recorded. */
function serviceWith(existing: ExpenseRow, paid: Record<string, unknown> | null = null) {
  const writes: Record<string, unknown>[] = [];
  const prisma = {
    expense: {
      findFirst: async () => existing,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        writes.push(data);
        return { ...existing, ...data };
      },
      // Mark paid / skip: the conditional move of the due date.
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        writes.push(data);
        return { count: 1 };
      },
    },
    payment: {
      findUnique: async () => paid && { note: null, createdAt: new Date(), expense: { name: existing.name, category: null }, ...paid },
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'payment-1',
        note: null,
        createdAt: new Date(),
        ...data,
        expense: { name: existing.name, category: null },
      }),
    },
    user: { findUniqueOrThrow: async () => ({ timezone: 'UTC' }) },
  } as unknown as PrismaService;
  (prisma as unknown as { $transaction: (run: (tx: unknown) => unknown) => unknown }).$transaction = (run) => run(prisma);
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

describe('a recurring expense with an end date', () => {
  const lastDue = row({ endsOn: new Date('2027-01-15T00:00:00Z') }); // every 6 months, next due 15 Jan, ends 15 Jan

  it('settles on its last payment instead of moving to a date past the end', async () => {
    const { service, writes } = serviceWith(lastDue);
    await service.pay('user-1', 'expense-1', {});
    expect(writes[0]).toEqual({ settledAt: expect.any(Date) });
  });

  it('settles when its last due date is skipped', async () => {
    const { service, writes } = serviceWith(lastDue);
    await service.skip('user-1', 'expense-1');
    expect(writes[0]).toEqual({ settledAt: expect.any(Date) });
  });

  it('still moves to the next date when that is on or before the end', async () => {
    // Every 6 months: 15 Jan → 15 Jul, the last.
    const { service, writes } = serviceWith(row({ endsOn: new Date('2027-07-15T00:00:00Z') }));
    await service.pay('user-1', 'expense-1', {});
    expect(writes[0]).toEqual({ nextDueDate: new Date('2027-07-15T00:00:00Z') });
  });

  it('reopens at the next date when a finished one is given a later end', async () => {
    const { service, writes } = serviceWith(row({ endsOn: new Date('2027-01-15T00:00:00Z'), settledAt: new Date('2027-01-15T09:00:00Z') }));
    await service.update('user-1', 'expense-1', { schedule: { unit: 'month', count: 6, endsOn: '2027-12-31' } });
    expect(writes[0]).toMatchObject({ settledAt: null, nextDueDate: new Date('2027-07-15T00:00:00Z'), endsOn: new Date('2027-12-31T00:00:00Z') });
  });

  it('refuses an end before the date still owed', async () => {
    const { service } = serviceWith(row({}));
    await expect(
      service.update('user-1', 'expense-1', { schedule: { unit: 'month', count: 6, endsOn: '2027-01-01' } }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a due date after the end', async () => {
    const { service } = serviceWith(lastDue);
    await expect(service.update('user-1', 'expense-1', { nextDueDate: '2027-02-15' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('Mark paid and Skip sent again', () => {
  const paymentId = '6f1c1a3e-0b7a-4f7e-9a51-2b8c3d4e5f60';
  const recorded = {
    id: paymentId,
    userId: 'user-1',
    expenseId: 'expense-1',
    paidOn: new Date('2027-01-15T00:00:00Z'),
    amountMinor: 5_000n,
    currency: 'NGN',
    forDueDate: new Date('2027-01-15T00:00:00Z'),
  };

  it('returns the payment a first attempt made instead of paying the next bill', async () => {
    const { service, writes } = serviceWith(row({ nextDueDate: new Date('2027-07-15T00:00:00Z') }), recorded);
    const { payment } = await service.pay('user-1', 'expense-1', { id: paymentId, forDueDate: '2027-01-15', note: null });
    expect(payment.id).toBe(paymentId);
    expect(writes).toEqual([]);
  });

  it('refuses a payment id that belongs to another expense', async () => {
    const { service } = serviceWith(row({}), { ...recorded, expenseId: 'expense-2' });
    await expect(service.pay('user-1', 'expense-1', { id: paymentId, note: null })).rejects.toBeInstanceOf(ConflictException);
  });

  it('records the payment under the id it was given', async () => {
    const { service } = serviceWith(row({}));
    const { payment } = await service.pay('user-1', 'expense-1', { id: paymentId, forDueDate: '2027-01-15', note: null });
    expect(payment.id).toBe(paymentId);
  });

  it('refuses to pay a bill that is no longer the one due', async () => {
    const { service, writes } = serviceWith(row({ nextDueDate: new Date('2027-07-15T00:00:00Z') }));
    await expect(service.pay('user-1', 'expense-1', { id: paymentId, forDueDate: '2027-01-15', note: null })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(writes).toEqual([]);
  });

  it('counts a skip already past its bill as done', async () => {
    const { service, writes } = serviceWith(row({ nextDueDate: new Date('2027-07-15T00:00:00Z') }));
    expect((await service.skip('user-1', 'expense-1', { forDueDate: '2027-01-15' })).nextDueDate).toBe('2027-07-15');
    const finished = serviceWith(row({ endsOn: new Date('2027-01-15T00:00:00Z'), settledAt: new Date('2027-01-15T09:00:00Z') }));
    await finished.service.skip('user-1', 'expense-1', { forDueDate: '2027-01-15' });
    expect([...writes, ...finished.writes]).toEqual([]);
  });

  it('skips the bill it names', async () => {
    const { service, writes } = serviceWith(row({}));
    await service.skip('user-1', 'expense-1', { forDueDate: '2027-01-15' });
    expect(writes).toEqual([{ nextDueDate: new Date('2027-07-15T00:00:00Z') }]);
  });
});
