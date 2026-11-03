import { describe, expect, it } from 'vitest';
import { bucketize, committedTotals } from './dashboard.js';
import type { Expense } from './expenses.js';

const e = (name: string, nextDueDate: string | null, extra: Partial<Expense> = {}): Expense => ({
  id: name, kind: 'recurring', name, category: null, provider: null, amountMinor: 100, currency: 'NGN',
  paymentMethod: null, autoRenew: false, status: 'active', notes: null,
  schedule: { unit: 'month', count: 1, anchorDay: 1 }, nextDueDate, missedPeriods: 0,
  monthlyEquivalentMinor: 100, annualEquivalentMinor: 1200, settledAt: null, source: 'manual', createdAt: '', ...extra,
});

describe('bucketize (today = 2026-11-03)', () => {
  const list = [
    e('Rent', '2026-10-01'),
    e('Mobile Data', '2026-10-30'),
    e('Today', '2026-11-03'),
    e('Insurance', '2026-11-07'),
    e('Water bill', '2027-01-01'),
    e('Spotify', null),
    e('Paused', '2026-09-01', { status: 'paused' }),
    e('Cancelled', '2026-09-01', { status: 'cancelled' }),
    e('Settled one-off', '2026-10-01', { kind: 'one_off', schedule: null, settledAt: '2026-10-02T00:00:00Z' }),
  ];
  const b = bucketize(list, '2026-11-03', 7);
  const names = (xs: Expense[]) => xs.map((x) => x.name);

  it('splits past due (oldest first), due today, upcoming within the window, needs date', () => {
    expect(names(b.pastDue)).toEqual(['Rent', 'Mobile Data']);
    expect(names(b.dueToday)).toEqual(['Today']);
    expect(names(b.upcoming)).toEqual(['Insurance']); // Water bill is beyond 7 days
    expect(names(b.needsDate)).toEqual(['Spotify']);
  });

  it('upcoming window is inclusive of the last day', () => {
    expect(names(bucketize([e('Edge', '2026-11-10')], '2026-11-03', 7).upcoming)).toEqual(['Edge']);
    expect(bucketize([e('Out', '2026-11-11')], '2026-11-03', 7).upcoming).toEqual([]);
  });
});

it('totals per currency over active recurring only', () => {
  const t = committedTotals([
    e('A', null),
    e('B', null, { currency: 'USD', monthlyEquivalentMinor: 5, annualEquivalentMinor: 60 }),
    e('C', null, { status: 'paused' }),
    e('D', null, { kind: 'one_off', monthlyEquivalentMinor: null, annualEquivalentMinor: null }),
  ]);
  expect(t).toEqual([
    { currency: 'NGN', monthlyMinor: 100, annualMinor: 1200 },
    { currency: 'USD', monthlyMinor: 5, annualMinor: 60 },
  ]);
});
