import { expect, it } from 'vitest';
import { ExpenseCreate, ExpenseUpdate } from './expenses.js';

it('PATCH payloads only contain what the client sent (no defaults sneaking in)', () => {
  expect(ExpenseUpdate.parse({ nextDueDate: '2026-12-01' })).toEqual({ nextDueDate: '2026-12-01' });
});

it('create applies defaults', () => {
  const e = ExpenseCreate.parse({ kind: 'one_off', name: 'X', amountMinor: 1, currency: 'ngn' });
  expect(e).toMatchObject({ autoRenew: false, status: 'active', currency: 'NGN' });
});
