import { describe, expect, it } from 'vitest';
import { bucketize, committedTotals, DashboardQuery, periodOf, spentTotals } from './dashboard.js';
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

describe('periodOf', () => {
  // 2026-12-07 is a Monday.
  it('starts the week on the locale day', () => {
    expect(periodOf('week', '2026-12-07', 1)).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    expect(periodOf('week', '2026-12-07', 7)).toEqual({ start: '2026-12-06', end: '2026-12-12' }); // Sunday start
    expect(periodOf('week', '2026-12-07', 6)).toEqual({ start: '2026-12-05', end: '2026-12-11' }); // Saturday start
  });

  it('handles today being the first or last day of the week', () => {
    expect(periodOf('week', '2026-12-13', 1)).toEqual({ start: '2026-12-07', end: '2026-12-13' }); // Sunday, Monday start
    expect(periodOf('week', '2026-12-06', 7)).toEqual({ start: '2026-12-06', end: '2026-12-12' }); // Sunday, Sunday start
    expect(periodOf('week', '2026-12-11', 6)).toEqual({ start: '2026-12-05', end: '2026-12-11' }); // Friday, Saturday start
  });

  it('covers this week and next for two weeks, across month and year ends', () => {
    expect(periodOf('two_weeks', '2026-12-09', 1)).toEqual({ start: '2026-12-07', end: '2026-12-20' });
    expect(periodOf('two_weeks', '2026-11-25', 1)).toEqual({ start: '2026-11-23', end: '2026-12-06' });
    expect(periodOf('two_weeks', '2026-12-29', 1)).toEqual({ start: '2026-12-28', end: '2027-01-10' });
  });

  it('covers the calendar month, including year end and leap February', () => {
    expect(periodOf('month', '2026-12-07', 1)).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(periodOf('month', '2026-12-31', 1)).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(periodOf('month', '2028-02-10', 1)).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(periodOf('month', '2027-02-10', 1)).toEqual({ start: '2027-02-01', end: '2027-02-28' });
  });
});

describe('spentTotals', () => {
  it('sums per currency and splits bills from one-offs', () => {
    expect(
      spentTotals([
        { currency: 'NGN', amountMinor: 750_000, kind: 'recurring' },
        { currency: 'NGN', amountMinor: 2_250_000, kind: 'one_off' },
        { currency: 'USD', amountMinor: 999, kind: 'recurring' },
      ]),
    ).toEqual([
      { currency: 'NGN', totalMinor: 3_000_000, billsMinor: 750_000, oneOffMinor: 2_250_000 },
      { currency: 'USD', totalMinor: 999, billsMinor: 999, oneOffMinor: 0 },
    ]);
  });
});

describe('DashboardQuery', () => {
  it('defaults the week start to Monday and leaves the range to the user setting', () => {
    expect(DashboardQuery.parse({})).toEqual({ weekStart: 1 });
  });
  it('coerces query-string values and rejects bad ones', () => {
    expect(DashboardQuery.parse({ range: 'two_weeks', weekStart: '7' })).toEqual({ range: 'two_weeks', weekStart: 7 });
    expect(DashboardQuery.safeParse({ weekStart: '0' }).success).toBe(false);
    expect(DashboardQuery.safeParse({ range: 'year' }).success).toBe(false);
  });
});
