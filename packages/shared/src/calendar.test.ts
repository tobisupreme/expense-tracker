import { expect, it } from 'vitest';
import { projectEvents } from './calendar.js';
import type { Expense, Payment } from './expenses.js';

const rent: Expense = {
  id: 'rent', kind: 'recurring', name: 'Rent', category: { id: 'c', name: 'Housing' }, provider: null, amountMinor: 100,
  currency: 'NGN', paymentMethod: null, autoRenew: true, status: 'active', notes: null,
  schedule: { unit: 'month', count: 1, anchorDay: 1 }, nextDueDate: '2026-10-01', missedPeriods: 2,
  monthlyEquivalentMinor: 100, annualEquivalentMinor: 1200, settledAt: null, source: 'manual', createdAt: '',
};
const paid: Payment = {
  id: 'p1', expenseId: 'rent', expenseName: 'Rent', categoryName: 'Housing', paidOn: '2026-09-02',
  amountMinor: 100, currency: 'NGN', forDueDate: '2026-09-01', note: null, createdAt: '',
};

it('projects overdue, due and paid events; only next_due_date is actionable', () => {
  const ev = projectEvents([rent], [paid], '2026-11-03', '2026-09-01', '2026-12-31');
  expect(ev.map((e) => `${e.date} ${e.type}${e.actionable ? ' *' : ''}`)).toEqual([
    '2026-09-02 paid',
    '2026-10-01 overdue *',
    '2026-11-01 overdue',
    '2026-12-01 due',
  ]);
});

it('skips paused/cancelled expenses but keeps their payments', () => {
  const ev = projectEvents([{ ...rent, status: 'paused' }], [paid], '2026-11-03', '2026-09-01', '2026-12-31');
  expect(ev.map((e) => e.type)).toEqual(['paid']);
});
