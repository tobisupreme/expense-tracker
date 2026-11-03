import { z } from 'zod';

export const YearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

export const AnalyticsQuery = z.object({ from: YearMonth, to: YearMonth, currency: z.string().length(3).toUpperCase() });
export const ForecastQuery = z.object({ days: z.coerce.number().int().min(7).max(365).default(90), currency: z.string().length(3).toUpperCase() });

const Amount = z.number();
export const AnalyticsSummary = z.object({
  currency: z.string(),
  months: z.array(z.string()),
  kpis: z.object({
    totalSpentMinor: Amount,
    avgPerMonthMinor: Amount,
    committedMonthlyMinor: Amount,
    onTimeRate: z.number().nullable(), // 0..1, null when no payment has a due date
    paymentCount: z.number(),
  }),
  spendByMonth: z.array(z.object({ month: z.string(), recurringMinor: Amount, oneOffMinor: Amount })),
  spendByCategory: z.array(z.object({ name: z.string(), totalMinor: Amount })),
  committedByCategory: z.array(z.object({ name: z.string(), monthlyMinor: Amount })),
  topProviders: z.array(z.object({ provider: z.string(), count: z.number(), totalMinor: Amount })),
  expectedVsActual: z.array(z.object({ expenseId: z.string(), name: z.string(), expectedMinor: Amount, actualAvgMinor: Amount, payments: z.number() })),
});
export type AnalyticsSummary = z.infer<typeof AnalyticsSummary>;

export const Forecast = z.object({
  currency: z.string(),
  overdueMinor: Amount,
  weeks: z.array(z.object({ weekStart: z.string(), totalMinor: Amount, items: z.array(z.object({ expenseId: z.string(), name: z.string(), dueDate: z.string(), amountMinor: Amount, overdue: z.boolean() })) })),
});
export type Forecast = z.infer<typeof Forecast>;

export const CurrencyCount = z.object({ currency: z.string(), activeExpenses: z.number() });
export type CurrencyCount = z.infer<typeof CurrencyCount>;

const Daily = z.array(z.object({ day: z.string(), count: z.number() }));
export const AdminMetrics = z.object({
  days: z.number(),
  kpis: z.object({ totalUsers: z.number(), verifiedPct: z.number(), dau: z.number(), wau: z.number(), mau: z.number(), signupsInRange: z.number() }),
  signupsByDay: Daily,
  activeByDay: Daily,
  signupMethod: z.object({ password: z.number(), google: z.number() }),
  funnel: z.object({ signedUp: z.number(), addedExpense: z.number(), markedPaid: z.number() }),
  expensesBySource: z.array(z.object({ day: z.string(), manual: z.number(), import: z.number() })),
  digests: z.array(z.object({ day: z.string(), sent: z.number(), failed: z.number() })),
  security: z.object({ turnstileReject: z.number(), turnstileFailOpen: z.number(), disposableReject: z.number() }),
});
export type AdminMetrics = z.infer<typeof AdminMetrics>;
