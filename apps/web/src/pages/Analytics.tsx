import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { todayIn, type AnalyticsSummary, type CurrencyCount, type Forecast } from 'shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { BarList, ChartCard, ColumnChart, DataTable, StatTile, VIZ } from '../components/charts';
import { Field, PageHeader, SelectField } from '../components/ui';
import { compactMoney, monthLabel, money, shortDate } from '../format';

const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + m - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

export function Analytics() {
  const { user } = useAuth();
  const thisMonth = todayIn(user!.timezone).slice(0, 7);
  const [preset, setPreset] = useState('12');
  const [custom, setCustom] = useState({ from: addMonths(thisMonth, -5), to: thisMonth });
  const range = preset === 'custom' ? custom : presetRange(preset, thisMonth);

  const currencies = useQuery({ queryKey: ['analytics', 'currencies'], queryFn: () => api<CurrencyCount[]>('/analytics/currencies') });
  const [picked, setPicked] = useState<string | null>(null);
  const currency = picked ?? currencies.data?.[0]?.currency ?? 'NGN';

  const summary = useQuery({
    queryKey: ['analytics', 'summary', range, currency],
    queryFn: () => api<AnalyticsSummary>(`/analytics/summary?from=${range.from}&to=${range.to}&currency=${currency}`),
    enabled: !!currencies.data && range.from <= range.to,
  });
  const forecast = useQuery({
    queryKey: ['analytics', 'forecast', currency],
    queryFn: () => api<Forecast>(`/analytics/forecast?days=91&currency=${currency}`),
    enabled: !!currencies.data,
  });

  const s = summary.data;
  const nothingYet = s?.kpis.paymentCount === 0 && !!forecast.data?.weeks.every((w) => !w.totalMinor);

  return (
    <>
      <PageHeader
        title="Analytics"
        sub={`What you’ve spent from ${monthLabel(range.from)} to ${monthLabel(range.to)}, and what’s coming up.`}
        actions={
          <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto sm:gap-4">
            <div className="min-w-0 flex-1 sm:w-52 sm:flex-none">
              <SelectField label="Range" value={preset} onChange={(e) => setPreset(e.target.value)}>
                <option value="3">Last 3 months</option>
                <option value="6">Last 6 months</option>
                <option value="12">Last 12 months</option>
                <option value="ytd">Year to date</option>
                <option value="custom">Custom…</option>
              </SelectField>
            </div>
            {preset === 'custom' && (
              <>
                <Field label="From" type="month" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
                <Field label="To" type="month" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
              </>
            )}
            {(currencies.data?.length ?? 0) > 1 && (
              <div className="w-28 sm:w-36">
                <SelectField label="Currency" value={currency} onChange={(e) => setPicked(e.target.value)}>
                  {currencies.data!.map((c) => <option key={c.currency}>{c.currency}</option>)}
                </SelectField>
              </div>
            )}
          </div>
        }
      />

      {!s && <p className="text-muted">{summary.isError ? 'Couldn’t load analytics.' : 'Loading…'}</p>}
      {s && nothingYet && (
        <p className="rounded-[20px] bg-canvas px-6 py-10 text-center text-[15px] text-text">
          Mark a few payments to see trends. <Link to="/" className="font-semibold text-blue-text hover:underline">Go to the dashboard</Link>
        </p>
      )}
      {s && !nothingYet && <Report s={s} range={range} forecast={forecast.data} currency={currency} />}
    </>
  );
}

/** A preset's months, ending this month: "ytd" from January, otherwise the last N months. */
function presetRange(preset: string, thisMonth: string) {
  if (preset === 'ytd') return { from: `${thisMonth.slice(0, 4)}-01`, to: thisMonth };
  return { from: addMonths(thisMonth, -(Number(preset) - 1)), to: thisMonth };
}

/** Everything below the header once the summary has loaded and there's something to show. */
function Report({ s, range, forecast, currency }: Readonly<{ s: AnalyticsSummary; range: { from: string; to: string }; forecast?: Forecast; currency: string }>) {
  const fmt = (n: number) => money(n, currency);
  const axis = (n: number) => compactMoney(n, currency);
  const weeks = forecast?.weeks.map((w) => {
    const overdueMinor = w.items.filter((i) => i.overdue).reduce((t, i) => t + i.amountMinor, 0);
    return { weekStart: w.weekStart, dueMinor: w.totalMinor - overdueMinor, overdueMinor };
  });
  const hasOverdue = !!weeks?.some((w) => w.overdueMinor);
  return (
    <div className="space-y-11 sm:space-y-16">
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:gap-x-8 lg:grid-cols-4">
        <StatTile label="Total spent" value={fmt(s.kpis.totalSpentMinor)} sub={`${s.kpis.paymentCount} payments, ${monthLabel(range.from)} to ${monthLabel(range.to)}`} />
        <StatTile label="Average per month" value={fmt(s.kpis.avgPerMonthMinor)} sub={`Over ${s.months.length} months`} />
        <StatTile label="Committed recurring" value={fmt(s.kpis.committedMonthlyMinor)} sub="Per month, active expenses now" />
        <StatTile label="Paid on time" value={s.kpis.onTimeRate === null ? '—' : `${Math.round(s.kpis.onTimeRate * 100)}%`} sub="Paid on or before the due date" />
      </div>

      <ChartCard
        title="Spend per month"
        subtitle="Recurring and one-off, from recorded payments"
        legend={[{ label: 'Recurring', color: VIZ.series1 }, { label: 'One-off', color: VIZ.series2 }]}
        empty={!s.kpis.paymentCount}
        table={{ head: ['Month', 'Recurring', 'One-off'], rows: s.spendByMonth.map((m) => ({ key: m.month, cells: [monthLabel(m.month), fmt(m.recurringMinor), fmt(m.oneOffMinor)] })) }}
      >
        <ColumnChart
          data={s.spendByMonth}
          x="month"
          xFormat={(m) => monthLabel(m).split(' ')[0]}
          format={axis}
          labels
          height={260}
          series={[
            { key: 'recurringMinor', label: 'Recurring', color: VIZ.series1 },
            { key: 'oneOffMinor', label: 'One-off', color: VIZ.series2 },
          ]}
        />
      </ChartCard>

      <div className="grid gap-11 lg:grid-cols-2 lg:gap-16">
        <ChartCard title="Spend by category" subtitle="Payments in this range" empty={!s.spendByCategory.length}
          table={{ head: ['Category', 'Spent'], rows: s.spendByCategory.map((c) => ({ key: c.name, cells: [c.name, fmt(c.totalMinor)] })) }}>
          <BarList data={s.spendByCategory} label="name" value="totalMinor" format={fmt} />
        </ChartCard>
        <ChartCard title="Committed by category" subtitle="Monthly equivalent of active recurring expenses" empty={!s.committedByCategory.length}
          table={{ head: ['Category', 'Per month'], rows: s.committedByCategory.map((c) => ({ key: c.name, cells: [c.name, fmt(c.monthlyMinor)] })) }}>
          <BarList data={s.committedByCategory} label="name" value="monthlyMinor" format={fmt} />
        </ChartCard>
      </div>

      {forecast && weeks && (
        <ChartCard
          title="Next 13 weeks"
          subtitle={forecast.overdueMinor ? `Includes ${fmt(forecast.overdueMinor)} already past due, shown in this week` : 'What’s due, week by week'}
          legend={hasOverdue ? [{ label: 'Due', color: VIZ.series1 }, { label: 'Overdue', color: VIZ.critical }] : undefined}
          table={{ head: ['Week of', 'Due', 'Items'], rows: forecast.weeks.map((w) => ({ key: w.weekStart, cells: [shortDate(w.weekStart), fmt(w.totalMinor), w.items.map((i) => i.name + (i.overdue ? ' (overdue)' : '')).join(', ')] })) }}
        >
          <ColumnChart
            data={weeks}
            x="weekStart"
            xFormat={shortDate}
            format={axis}
            labels
            height={240}
            series={[
              { key: 'dueMinor', label: 'Due', color: VIZ.series1 },
              ...(hasOverdue ? [{ key: 'overdueMinor', label: 'Overdue', color: VIZ.critical }] : []),
            ]}
          />
        </ChartCard>
      )}

      <div className="grid gap-11 lg:grid-cols-2 lg:gap-16">
        <section className="min-w-0 space-y-4 sm:space-y-5">
          <div>
            <h2 className="display text-[22px] sm:text-[28px]">Top providers</h2>
            <p className="mt-1 text-[15px] text-muted">Who you paid the most in this range</p>
          </div>
          {s.topProviders.length ? (
            <DataTable head={['Provider', 'Payments', 'Total']} rows={s.topProviders.map((p) => ({ key: p.provider, cells: [p.provider, p.count, fmt(p.totalMinor)] }))} />
          ) : <p className="text-sm text-muted">No payments in this range.</p>}
        </section>
        <section className="min-w-0 space-y-4 sm:space-y-5">
          <div>
            <h2 className="display text-[22px] sm:text-[28px]">Expected vs actual</h2>
            <p className="mt-1 text-[15px] text-muted">Recurring bills whose average payment is more than 5% away from the expected amount</p>
          </div>
          {s.expectedVsActual.length ? (
            <div className="overflow-x-auto">
              <DataTable
                head={['Expense', 'Expected', 'Avg paid', 'Difference']}
                rows={s.expectedVsActual.map((r) => {
                  const pct = Math.round(((r.actualAvgMinor - r.expectedMinor) / r.expectedMinor) * 100);
                  return {
                    key: r.expenseId,
                    cells: [
                    <Link key="name" className="hover:underline" to={`/expenses/${r.expenseId}`}>{r.name}</Link>,
                    fmt(r.expectedMinor),
                    fmt(r.actualAvgMinor),
                    <span key="diff" className="inline-flex items-center gap-1 font-semibold text-ink">
                      <Arrow up={pct > 0} />
                      <span className="sr-only">{pct > 0 ? 'Up' : 'Down'}</span>
                      {Math.abs(pct)}%
                    </span>,
                    ],
                  };
                })}
              />
            </div>
          ) : <p className="text-sm text-muted">Recurring payments match their expected amounts (within 5%).</p>}
        </section>
      </div>
    </div>
  );
}

/** Lucide arrow-up / arrow-down (not in Icon.tsx yet). */
function Arrow({ up }: Readonly<{ up: boolean }>) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {up ? <><path d="m5 12 7-7 7 7" /><path d="M12 19V5" /></> : <><path d="M12 5v14" /><path d="m19 12-7 7-7-7" /></>}
    </svg>
  );
}
