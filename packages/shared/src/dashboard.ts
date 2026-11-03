import { z } from 'zod';
import { addDays } from './recurrence.js';
import { Expense, type Expense as ExpenseT } from './expenses.js';

export const CurrencyTotal = z.object({ currency: z.string(), monthlyMinor: z.number(), annualMinor: z.number() });
export type CurrencyTotal = z.infer<typeof CurrencyTotal>;

export const Dashboard = z.object({
  today: z.string(),
  upcomingDays: z.number(),
  pastDue: z.array(Expense),
  dueToday: z.array(Expense),
  upcoming: z.array(Expense),
  needsDate: z.array(Expense),
  totals: z.array(CurrencyTotal),
});
export type Dashboard = z.infer<typeof Dashboard>;

export type Buckets = Pick<Dashboard, 'pastDue' | 'dueToday' | 'upcoming' | 'needsDate'>;

/**
 * docs/spec/recurrence-and-reminders.md#dashboard-buckets. Only active, unsettled expenses count;
 * auto-renew is bucketed like anything else. Upcoming = today < due <= today + upcomingDays.
 */
export function bucketize(expenses: ExpenseT[], today: string, upcomingDays: number): Buckets {
  const horizon = addDays(today, upcomingDays);
  const b: Buckets = { pastDue: [], dueToday: [], upcoming: [], needsDate: [] };
  for (const e of expenses) {
    if (e.status !== 'active' || e.settledAt) continue;
    const d = e.nextDueDate;
    if (!d) b.needsDate.push(e);
    else if (d < today) b.pastDue.push(e);
    else if (d === today) b.dueToday.push(e);
    else if (d <= horizon) b.upcoming.push(e);
  }
  const byDate = (x: ExpenseT, y: ExpenseT) => x.nextDueDate!.localeCompare(y.nextDueDate!) || x.name.localeCompare(y.name);
  const byName = (x: ExpenseT, y: ExpenseT) => x.name.localeCompare(y.name);
  b.pastDue.sort(byDate); // oldest first
  b.upcoming.sort(byDate); // soonest first
  b.dueToday.sort(byName);
  b.needsDate.sort(byName);
  return b;
}

/** Committed cost of active recurring expenses, per currency (no FX). */
export function committedTotals(expenses: ExpenseT[]): CurrencyTotal[] {
  const m = new Map<string, CurrencyTotal>();
  for (const e of expenses) {
    if (e.status !== 'active' || e.monthlyEquivalentMinor === null) continue;
    const t = m.get(e.currency) ?? { currency: e.currency, monthlyMinor: 0, annualMinor: 0 };
    t.monthlyMinor += e.monthlyEquivalentMinor;
    t.annualMinor += e.annualEquivalentMinor ?? 0;
    m.set(e.currency, t);
  }
  return [...m.values()].sort((a, b) => b.annualMinor - a.annualMinor);
}
