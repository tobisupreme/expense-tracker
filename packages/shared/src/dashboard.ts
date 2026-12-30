import { z } from 'zod';
import { addDays, daysInMonth } from './recurrence.js';
import { Expense, type Expense as ExpenseT } from './expenses.js';

export const CurrencyTotal = z.object({ currency: z.string(), monthlyMinor: z.number(), annualMinor: z.number() });
export type CurrencyTotal = z.infer<typeof CurrencyTotal>;

export const DashboardRange = z.enum(['week', 'two_weeks', 'month']);
export type DashboardRange = z.infer<typeof DashboardRange>;

/** weekStart is the locale's first day of the week, 1 = Monday … 7 = Sunday (Intl weekInfo). */
export const DashboardQuery = z.object({
  range: DashboardRange.optional(),
  weekStart: z.coerce.number().int().min(1).max(7).default(1),
});
export type DashboardQuery = z.infer<typeof DashboardQuery>;

/** Money paid in the period so far, per currency, split by the kind of expense it was paid on. */
export const SpentTotal = z.object({
  currency: z.string(),
  totalMinor: z.number(),
  billsMinor: z.number(),
  oneOffMinor: z.number(),
});
export type SpentTotal = z.infer<typeof SpentTotal>;

export const Dashboard = z.object({
  today: z.string(),
  range: DashboardRange,
  periodStart: z.string(),
  periodEnd: z.string(),
  upcomingDays: z.number(),
  pastDue: z.array(Expense),
  dueToday: z.array(Expense),
  upcoming: z.array(Expense),
  needsDate: z.array(Expense),
  totals: z.array(CurrencyTotal),
  spent: z.array(SpentTotal),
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
    if (e.status !== 'active' || e.settledAt || e.monthlyEquivalentMinor === null) continue; // settled: its last payment is made
    const t = m.get(e.currency) ?? { currency: e.currency, monthlyMinor: 0, annualMinor: 0 };
    t.monthlyMinor += e.monthlyEquivalentMinor;
    t.annualMinor += e.annualEquivalentMinor ?? 0;
    m.set(e.currency, t);
  }
  return [...m.values()].sort((a, b) => b.annualMinor - a.annualMinor);
}

/** The calendar period a range covers, containing `today`. Weeks start on `weekStart` (1 = Mon … 7 = Sun). */
export function periodOf(range: DashboardRange, today: string, weekStart: number): { start: string; end: string } {
  if (range === 'month') {
    const [year, month] = today.split('-').map(Number);
    return { start: `${today.slice(0, 8)}01`, end: `${today.slice(0, 8)}${String(daysInMonth(year, month)).padStart(2, '0')}` };
  }
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7; // 1 = Mon … 7 = Sun
  const start = addDays(today, -((weekday - weekStart + 7) % 7));
  return { start, end: addDays(start, range === 'week' ? 6 : 13) };
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function spentTotals(payments: { currency: string; amountMinor: number; kind: ExpenseT['kind'] }[]): SpentTotal[] {
  const byCurrency = new Map<string, SpentTotal>();
  for (const payment of payments) {
    const total = byCurrency.get(payment.currency) ?? { currency: payment.currency, totalMinor: 0, billsMinor: 0, oneOffMinor: 0 };
    total.totalMinor += payment.amountMinor;
    if (payment.kind === 'one_off') total.oneOffMinor += payment.amountMinor;
    else total.billsMinor += payment.amountMinor;
    byCurrency.set(payment.currency, total);
  }
  return [...byCurrency.values()].sort((left, right) => right.totalMinor - left.totalMinor);
}

export type DashboardInput = {
  /** Any status: only active ones count. */
  expenses: ExpenseT[];
  /** Each with the kind of expense it paid; only those from the period's start to today count. */
  payments: { paidOn: string; currency: string; amountMinor: number; kind: ExpenseT['kind'] }[];
  today: string;
  range: DashboardRange;
  weekStart: number;
  /** The email digest's look-ahead: upcoming never reaches less far than this. */
  leadDays: number;
};

/** The whole dashboard, so the API and the web app (from data on the device) build the same one. */
export function buildDashboard({ expenses, payments, today, range, weekStart, leadDays }: DashboardInput): Dashboard {
  const { start, end } = periodOf(range, today, weekStart);
  const upcomingDays = Math.max(daysBetween(today, end), leadDays);
  const active = expenses.filter((expense) => expense.status === 'active');
  return {
    today,
    range,
    periodStart: start,
    periodEnd: end,
    upcomingDays,
    ...bucketize(active, today, upcomingDays),
    totals: committedTotals(active),
    spent: spentTotals(payments.filter((payment) => payment.paidOn >= start && payment.paidOn <= today)),
  };
}
