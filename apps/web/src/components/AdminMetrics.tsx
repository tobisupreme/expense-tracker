import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { AdminMetrics as Metrics } from 'shared';
import { api } from '../api';
import { shortDate } from '../format';
import { ChartCard, ColumnChart, StatTile, TrendLine, VIZ } from './charts';
import { SelectField } from './ui';

const n = (v: number) => String(Math.round(v));
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

/** Aggregate-only product metrics (docs/spec/analytics.md §2). */
export function AdminMetrics() {
  const [days, setDays] = useState('30');
  const m = useQuery({ queryKey: ['admin', 'metrics', days], queryFn: () => api<Metrics>(`/admin/metrics?days=${days}`) }).data;

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <h2 className="text-lg font-semibold">Product metrics</h2>
        <SelectField label="Range" value={days} onChange={(e) => setDays(e.target.value)}>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </SelectField>
      </div>
      {!m ? <p className="text-stone-500">Loading…</p> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Users" value={m.kpis.totalUsers} sub={`${Math.round(m.kpis.verifiedPct * 100)}% verified`} />
            <StatTile label="Signups" value={m.kpis.signupsInRange} sub={`last ${m.days} days`} />
            <StatTile label="Active (DAU / WAU / MAU)" value={`${m.kpis.dau} / ${m.kpis.wau} / ${m.kpis.mau}`} />
            <StatTile label="Signup method" value={`${m.signupMethod.password} / ${m.signupMethod.google}`} sub="password / Google" />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <ChartCard title="Signups per day" table={{ head: ['Day', 'Signups'], rows: m.signupsByDay.map((d) => [d.day, d.count]) }}>
              <TrendLine data={m.signupsByDay} x="day" xFormat={shortDate} format={n} series={[{ key: 'count', label: 'Signups', color: VIZ.series1 }]} />
            </ChartCard>
            <ChartCard title="Active users per day" table={{ head: ['Day', 'Active users'], rows: m.activeByDay.map((d) => [d.day, d.count]) }}>
              <TrendLine data={m.activeByDay} x="day" xFormat={shortDate} format={n} series={[{ key: 'count', label: 'Active users', color: VIZ.series1 }]} />
            </ChartCard>
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-lg border border-stone-200 bg-white p-4">
              <h3 className="font-semibold">Activation</h3>
              <p className="text-sm text-stone-600">Users who signed up in range</p>
              <ol className="mt-4 space-y-3 text-sm">
                {[
                  ['Signed up', m.funnel.signedUp],
                  ['Added an expense', m.funnel.addedExpense],
                  ['Marked a payment', m.funnel.markedPaid],
                ].map(([label, v], i) => (
                  <li key={label}>
                    <div className="flex justify-between"><span>{label}</span><span className="tabular-nums">{v} · {pct(v as number, m.funnel.signedUp)}</span></div>
                    {/* ordinal steps of the sequential blue ramp (250 → 450 → 550), never lighter than 2:1 */}
                    <div className="mt-1 h-2 rounded bg-stone-100"><div className="h-2 rounded" style={{ width: pct(v as number, m.funnel.signedUp).replace('—', '0%'), background: ['#86b6ef', '#2a78d6', '#1c5cab'][i] }} /></div>
                  </li>
                ))}
              </ol>
            </section>
            <ChartCard title="Expenses created" subtitle="Manual vs CSV import" table={{ head: ['Day', 'Manual', 'Import'], rows: m.expensesBySource.map((d) => [d.day, d.manual, d.import]) }}>
              <ColumnChart data={m.expensesBySource} x="day" xFormat={shortDate} format={n} height={200} series={[
                { key: 'manual', label: 'Manual', color: VIZ.series1 },
                { key: 'import', label: 'Import', color: VIZ.series2 },
              ]} />
            </ChartCard>
            <ChartCard title="Digest emails" subtitle="Sent vs failed" table={{ head: ['Day', 'Sent', 'Failed'], rows: m.digests.map((d) => [d.day, d.sent, d.failed]) }}>
              <ColumnChart data={m.digests} x="day" xFormat={shortDate} format={n} height={200} series={[
                { key: 'sent', label: 'Sent', color: VIZ.series1 },
                { key: 'failed', label: '✕ Failed', color: VIZ.critical },
              ]} />
            </ChartCard>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatTile label="Bot checks rejected" value={m.security.turnstileReject} sub={`last ${m.days} days`} />
            <StatTile label="Bot check fail-opens" value={m.security.turnstileFailOpen} sub="Cloudflare unreachable" />
            <StatTile label="Disposable emails blocked" value={m.security.disposableReject} sub={`last ${m.days} days`} />
          </div>
        </>
      )}
    </div>
  );
}
