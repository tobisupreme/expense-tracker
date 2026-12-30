import { describe, expect, it } from 'vitest';
import { ExpenseCreate, ExpenseUpdate } from './expenses.js';

it('PATCH payloads only contain what the client sent (no defaults sneaking in)', () => {
  expect(ExpenseUpdate.parse({ nextDueDate: '2026-12-01' })).toEqual({ nextDueDate: '2026-12-01' });
});

it('create applies defaults', () => {
  const e = ExpenseCreate.parse({ kind: 'one_off', name: 'X', amountMinor: 1, currency: 'ngn' });
  expect(e).toMatchObject({ autoRenew: false, status: 'active', currency: 'NGN' });
});

describe('a schedule end', () => {
  const gym = { kind: 'recurring', name: 'Gym', amountMinor: 9_000, currency: 'NGN', nextDueDate: '2027-01-31' } as const;

  it('is optional, and accepted on or after the next due date', () => {
    expect(ExpenseCreate.safeParse({ ...gym, schedule: { unit: 'month', count: 1 } }).success).toBe(true);
    expect(ExpenseCreate.safeParse({ ...gym, schedule: { unit: 'month', count: 1, endsOn: '2027-01-31' } }).success).toBe(true);
  });

  it('can’t come before the next due date', () => {
    expect(ExpenseCreate.safeParse({ ...gym, schedule: { unit: 'month', count: 1, endsOn: '2027-01-30' } }).success).toBe(false);
    expect(ExpenseUpdate.safeParse({ nextDueDate: '2027-01-31', schedule: { unit: 'month', count: 1, endsOn: '2027-01-30' } }).success).toBe(false);
  });
});

