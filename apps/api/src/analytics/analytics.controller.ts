import { Controller, Get, Query } from '@nestjs/common';
import {
  addDays,
  AnalyticsQuery,
  committedTotals,
  daysInMonth,
  ForecastQuery,
  projectEvents,
  todayIn,
  type AnalyticsSummary,
  type CurrencyCount,
  type Forecast,
} from 'shared';
import type { z } from 'zod';
import { UserId } from '../common/auth.decorators';
import { fromDbDate, fromDbDateOrNull, toDbDate } from '../common/dates';
import { ZodPipe } from '../common/zod.pipe';
import { ExpensesService } from '../expenses/expenses.service';
import { PrismaService } from '../prisma/prisma.service';

const monthsBetween = (from: string, to: string) => {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (++m > 12) [y, m] = [y + 1, 1];
  }
  return out;
};
const sumBy = <T>(xs: T[], key: (x: T) => string, val: (x: T) => number) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + val(x));
  return m;
};

/**
 * Per-user analytics (docs/spec/analytics.md §1), one currency at a time.
 * ponytail: aggregates in TypeScript over the user's payments in range; move to SQL rollups
 * if one user's history makes this slower than ~200 ms.
 */
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly expenses: ExpensesService,
  ) {}

  @Get('currencies')
  async currencies(@UserId() userId: string): Promise<CurrencyCount[]> {
    const rows = await this.prisma.expense.groupBy({
      by: ['currency'],
      where: { userId, status: 'active' },
      _count: { _all: true },
    });
    return rows.map((r) => ({ currency: r.currency, activeExpenses: r._count._all })).sort((a, b) => b.activeExpenses - a.activeExpenses);
  }

  @Get('summary')
  async summary(@UserId() userId: string, @Query(new ZodPipe(AnalyticsQuery)) q: z.output<typeof AnalyticsQuery>): Promise<AnalyticsSummary> {
    const [ty, tm] = q.to.split('-').map(Number);
    const from = `${q.from}-01`;
    const to = `${q.to}-${String(daysInMonth(ty, tm)).padStart(2, '0')}`;
    const months = monthsBetween(q.from, q.to);

    const payments = await this.prisma.payment.findMany({
      where: { userId, currency: q.currency, paidOn: { gte: toDbDate(from), lte: toDbDate(to) } },
      include: { expense: { select: { id: true, name: true, kind: true, provider: true, amountMinor: true, category: { select: { name: true } } } } },
    });
    const p = payments.map((x) => ({
      month: fromDbDate(x.paidOn).slice(0, 7),
      amount: Number(x.amountMinor),
      kind: x.expense.kind,
      category: x.expense.category?.name ?? 'Uncategorised',
      provider: x.expense.provider ?? x.expense.name,
      onTime: x.forDueDate ? fromDbDate(x.paidOn) <= fromDbDateOrNull(x.forDueDate)! : null,
      expense: x.expense,
    }));
    const active = (await this.expenses.list(userId, { status: 'active', sort: 'nextDueDate', order: 'asc' })).filter(
      (e) => e.currency === q.currency,
    );

    const total = p.reduce((s, x) => s + x.amount, 0);
    const dated = p.filter((x) => x.onTime !== null);
    const byMonth = (kind: string) => sumBy(p.filter((x) => x.kind === kind), (x) => x.month, (x) => x.amount);
    const recurring = byMonth('recurring');
    const oneOff = byMonth('one_off');
    const sortDesc = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]);

    const providerCounts = sumBy(p, (x) => x.provider, () => 1);
    const perExpense = new Map<string, { name: string; expected: number; total: number; n: number }>();
    for (const x of p.filter((x) => x.kind === 'recurring')) {
      const cur = perExpense.get(x.expense.id) ?? { name: x.expense.name, expected: Number(x.expense.amountMinor), total: 0, n: 0 };
      cur.total += x.amount;
      cur.n++;
      perExpense.set(x.expense.id, cur);
    }

    return {
      currency: q.currency,
      months,
      kpis: {
        totalSpentMinor: total,
        avgPerMonthMinor: Math.round(total / months.length),
        committedMonthlyMinor: committedTotals(active)[0]?.monthlyMinor ?? 0,
        onTimeRate: dated.length ? dated.filter((x) => x.onTime).length / dated.length : null,
        paymentCount: p.length,
      },
      spendByMonth: months.map((month) => ({ month, recurringMinor: recurring.get(month) ?? 0, oneOffMinor: oneOff.get(month) ?? 0 })),
      spendByCategory: sortDesc(sumBy(p, (x) => x.category, (x) => x.amount)).map(([name, totalMinor]) => ({ name, totalMinor })),
      committedByCategory: sortDesc(
        sumBy(active.filter((e) => e.monthlyEquivalentMinor !== null), (e) => e.category?.name ?? 'Uncategorised', (e) => e.monthlyEquivalentMinor!),
      ).map(([name, monthlyMinor]) => ({ name, monthlyMinor })),
      topProviders: sortDesc(sumBy(p, (x) => x.provider, (x) => x.amount))
        .slice(0, 10)
        .map(([provider, totalMinor]) => ({ provider, totalMinor, count: providerCounts.get(provider)! })),
      expectedVsActual: [...perExpense]
        .map(([expenseId, v]) => ({ expenseId, name: v.name, expectedMinor: v.expected, actualAvgMinor: Math.round(v.total / v.n), payments: v.n }))
        .filter((r) => Math.abs(r.actualAvgMinor - r.expectedMinor) / r.expectedMinor > 0.05),
    };
  }

  /** What's due in the next N days, per week; everything already past due lands in week 0. */
  @Get('forecast')
  async forecast(@UserId() userId: string, @Query(new ZodPipe(ForecastQuery)) q: z.output<typeof ForecastQuery>): Promise<Forecast> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { timezone: true } });
    const today = todayIn(user.timezone);
    const end = addDays(today, q.days - 1);
    const active = (await this.expenses.list(userId, { status: 'active', sort: 'nextDueDate', order: 'asc' })).filter(
      (e) => e.currency === q.currency,
    );
    const earliest = active.reduce((m, e) => (e.nextDueDate && e.nextDueDate < m ? e.nextDueDate : m), today);
    const events = projectEvents(active, [], today, earliest, end);

    const weeks = Array.from({ length: Math.ceil(q.days / 7) }, (_, i) => ({
      weekStart: addDays(today, i * 7),
      totalMinor: 0,
      items: [] as Forecast['weeks'][number]['items'],
    }));
    let overdueMinor = 0;
    for (const e of events) {
      const overdue = e.date < today;
      const diff = Math.round((Date.parse(e.date) - Date.parse(today)) / 86_400_000);
      const w = weeks[overdue ? 0 : Math.floor(diff / 7)];
      if (!w) continue;
      w.totalMinor += e.amountMinor;
      w.items.push({ expenseId: e.expenseId, name: e.name, dueDate: e.date, amountMinor: e.amountMinor, overdue });
      if (overdue) overdueMinor += e.amountMinor;
    }
    return { currency: q.currency, overdueMinor, weeks };
  }
}
