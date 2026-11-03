import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { todayIn, type AnalyticsSummary, type CurrencyCount, type Forecast } from 'shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { BarList, ChartCard, ColumnChart, StatTile, VIZ } from '../components/charts';
import { Card, Field, SelectField } from '../components/ui';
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
  const range =
    preset === 'custom' ? custom : preset === 'ytd' ? { from: `${thisMonth.slice(0, 4)}-01`, to: thisMonth } : { from: addMonths(thisMonth, -(Number(preset) - 1)), to: thisMonth };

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

  const fmt = (n: number) => money(n, currency);
  const axis = (n: number) => compactMoney(n, currency);
  const s = summary.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold">Analytics</h1>
        {/* Filters: one row, above the charts */}
        <div className="flex flex-wrap items-end gap-3">
          <SelectField label="Range" value={preset} onChange={(e) => setPreset(e.target.value)}>
            <option value="3">Last 3 months</option>
            <option value="6">Last 6 months</option>
            <option value="12">Last 12 months</option>
            <option value="ytd">Year to date</option>
            <option value="custom">Custom…</option>
          </SelectField>
          {preset === 'custom' && (
            <>
              <Field label="From" type="month" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
              <Field label="To" type="month" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            </>
          )}
          {(currencies.data?.length ?? 0) > 1 && (
            <SelectField label="Currency" value={currency} onChange={(e) => setPicked(e.target.value)}>
              {currencies.data!.map((c) => <option key={c.currency}>{c.currency}</option>)}
            </SelectField>
          )}
        </div>
      </div>

      {!s ? (
        <p className="text-stone-500">{summary.isError ? 'Couldn’t load analytics.' : 'Loading…'}</p>
      ) : s.kpis.paymentCount === 0 && forecast.data?.weeks.every((w) => !w.totalMinor) ? (
        <Card>
          <p className="py-6 text-center text-sm text-stone-600">
            Mark a few payments to see trends. <Link to="/" className="text-brand-700 underline">Go to the dashboard</Link>
          </p>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Total spent" value={fmt(s.kpis.totalSpentMinor)} sub={`${s.kpis.paymentCount} payments · ${monthLabel(range.from)} – ${monthLabel(range.to)}`} />
            <StatTile label="Average per month" value={fmt(s.kpis.avgPerMonthMinor)} sub={`over ${s.months.length} months`} />
            <StatTile label="Committed recurring" value={fmt(s.kpis.committedMonthlyMinor)} sub="per month, active expenses now" />
            <StatTile label="Paid on time" value={s.kpis.onTimeRate === null ? '—' : `${Math.round(s.kpis.onTimeRate * 100)}%`} sub="paid on or before the due date" />
          </div>

          <ChartCard
            title="Spend per month"
            subtitle="Recurring vs one-off, from recorded payments"
            empty={!s.kpis.paymentCount}
            table={{ head: ['Month', 'Recurring', 'One-off'], rows: s.spendByMonth.map((m) => [monthLabel(m.month), fmt(m.recurringMinor), fmt(m.oneOffMinor)]) }}
          >
            <ColumnChart
              data={s.spendByMonth}
              x="month"
              xFormat={monthLabel}
              format={axis}
              series={[
                { key: 'recurringMinor', label: 'Recurring', color: VIZ.series1 },
                { key: 'oneOffMinor', label: 'One-off', color: VIZ.series2 },
              ]}
            />
          </ChartCard>

          <div className="grid gap-6 lg:grid-cols-2">
            <ChartCard title="Spend by category" subtitle="Payments in range" empty={!s.spendByCategory.length}
              table={{ head: ['Category', 'Spent'], rows: s.spendByCategory.map((c) => [c.name, fmt(c.totalMinor)]) }}>
              <BarList data={s.spendByCategory} label="name" value="totalMinor" format={axis} />
            </ChartCard>
            <ChartCard title="Committed recurring cost by category" subtitle="Monthly equivalent of active recurring expenses" empty={!s.committedByCategory.length}
              table={{ head: ['Category', 'Per month'], rows: s.committedByCategory.map((c) => [c.name, fmt(c.monthlyMinor)]) }}>
              <BarList data={s.committedByCategory} label="name" value="monthlyMinor" format={axis} />
            </ChartCard>
          </div>

          {forecast.data && (
            <ChartCard
              title="Next 13 weeks"
              subtitle={forecast.data.overdueMinor ? `Includes ${fmt(forecast.data.overdueMinor)} already past due, shown in this week` : 'What’s due, week by week'}
              table={{ head: ['Week of', 'Due', 'Items'], rows: forecast.data.weeks.map((w) => [shortDate(w.weekStart), fmt(w.totalMinor), w.items.map((i) => i.name + (i.overdue ? ' (overdue)' : '')).join(', ')]) }}
            >
              <ColumnChart data={forecast.data.weeks} x="weekStart" xFormat={shortDate} format={axis} series={[{ key: 'totalMinor', label: 'Due', color: VIZ.series1 }]} />
            </ChartCard>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Top providers">
              {s.topProviders.length ? (
                <table className="w-full text-left text-sm">
                  <thead className="text-stone-500"><tr><th className="py-1 font-medium">Provider</th><th className="text-right font-medium">Payments</th><th className="text-right font-medium">Total</th></tr></thead>
                  <tbody>{s.topProviders.map((p) => <tr key={p.provider} className="border-t border-stone-100"><td className="py-1.5">{p.provider}</td><td className="text-right tabular-nums">{p.count}</td><td className="text-right tabular-nums">{fmt(p.totalMinor)}</td></tr>)}</tbody>
                </table>
              ) : <p className="text-sm text-stone-500">No payments in this range.</p>}
            </Card>
            <Card title="Expected vs actual">
              {s.expectedVsActual.length ? (
                <table className="w-full text-left text-sm">
                  <thead className="text-stone-500"><tr><th className="py-1 font-medium">Expense</th><th className="text-right font-medium">Expected</th><th className="text-right font-medium">Avg paid</th><th className="text-right font-medium">Diff</th></tr></thead>
                  <tbody>{s.expectedVsActual.map((r) => {
                    const pct = Math.round(((r.actualAvgMinor - r.expectedMinor) / r.expectedMinor) * 100);
                    return <tr key={r.expenseId} className="border-t border-stone-100"><td className="py-1.5"><Link className="hover:underline" to={`/expenses/${r.expenseId}`}>{r.name}</Link></td><td className="text-right tabular-nums">{fmt(r.expectedMinor)}</td><td className="text-right tabular-nums">{fmt(r.actualAvgMinor)}</td><td className="text-right tabular-nums">{pct > 0 ? '▲ +' : '▼ '}{pct}%</td></tr>;
                  })}</tbody>
                </table>
              ) : <p className="text-sm text-stone-500">Recurring payments match their expected amounts (within 5%).</p>}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
