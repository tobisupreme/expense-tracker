import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { AdminMetrics as Metrics } from 'shared';
import { api } from '../api';
import { shortDate } from '../format';
import { ChartCard, ColumnChart, Legend, VIZ } from './charts';

const n = (v: number) => Math.round(v).toLocaleString();
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((t, r) => t + f(r), 0);

function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub: ReactNode }) {
  return (
    <div className="min-w-0 py-4 sm:py-5 lg:border-l lg:border-line lg:pl-6 lg:first:border-l-0 lg:first:pl-0">
      <div className="text-sm font-semibold text-muted">{label}</div>
      <div className="display mt-1.5 text-[32px] tabular-nums sm:text-[44px]">{value}</div>
      <div className="mt-1.5 text-sm text-text">{sub}</div>
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-4 border-t border-line pt-5">
      <div>
        <h2 className="display text-[22px]">{title}</h2>
        <p className="mt-1 text-sm text-muted">{sub}</p>
      </div>
      {children}
    </section>
  );
}

/** Aggregate-only product metrics (docs/spec/analytics.md §2). The range picker lives in the Admin header. */
export function AdminMetrics({ days }: { days: string }) {
  const m = useQuery({ queryKey: ['admin', 'metrics', days], queryFn: () => api<Metrics>(`/admin/metrics?days=${days}`) }).data;
  if (!m) return <p className="text-muted">Loading…</p>;

  const activeAvg = m.activeByDay.length ? sum(m.activeByDay, (d) => d.count) / m.activeByDay.length : 0;
  const created = sum(m.expensesBySource, (d) => d.manual + d.import);
  const sent = sum(m.digests, (d) => d.sent);
  const failed = sum(m.digests, (d) => d.failed);
  const peak = m.digests.reduce((a, d) => (d.failed > a.failed ? d : a), { day: '', failed: 0 });
  const methodTotal = m.signupMethod.password + m.signupMethod.google;

  return (
    <div className="space-y-12 sm:space-y-14">
      <div className="grid grid-cols-2 gap-x-4 border-y border-line lg:grid-cols-4">
        <Kpi label="Users" value={n(m.kpis.totalUsers)} sub={`${Math.round(m.kpis.verifiedPct * 100)}% verified`} />
        <Kpi label="Signups" value={n(m.kpis.signupsInRange)} sub={`in the last ${m.days} days`} />
        <Kpi label="Daily active" value={n(m.kpis.dau)} sub={`of ${n(m.kpis.mau)} monthly`} />
        <Kpi label="Weekly active" value={n(m.kpis.wau)} sub={`${pct(m.kpis.wau, m.kpis.totalUsers)} of all users`} />
      </div>

      <div className="grid gap-12 lg:grid-cols-2 lg:gap-16">
        <ChartCard size="md" title="Signups per day" subtitle="New accounts each day" figure={`${n(m.kpis.signupsInRange)} in range`}
          table={{ head: ['Day', 'Signups'], rows: m.signupsByDay.map((d) => ({ key: d.day, cells: [shortDate(d.day), d.count] })) }}>
          <ColumnChart data={m.signupsByDay} x="day" xFormat={shortDate} format={n} height={200} minTickGap={24} series={[{ key: 'count', label: 'Signups', color: VIZ.series1 }]} />
        </ChartCard>
        <ChartCard size="md" title="Active users per day" subtitle="Signed in and did something" figure={`Average ${activeAvg.toLocaleString(undefined, { maximumFractionDigits: 1 })}`}
          table={{ head: ['Day', 'Active users'], rows: m.activeByDay.map((d) => ({ key: d.day, cells: [shortDate(d.day), d.count] })) }}>
          <ColumnChart data={m.activeByDay} x="day" xFormat={shortDate} format={n} height={200} minTickGap={24} series={[{ key: 'count', label: 'Active users', color: VIZ.series1 }]} />
        </ChartCard>
      </div>

      <div className="grid items-start gap-12 lg:grid-cols-2 lg:gap-16">
        <Section title="Activation" sub={`People who signed up in the last ${m.days} days`}>
          <ol className="space-y-4">
            {[
              ['Signed up', m.funnel.signedUp],
              ['Added an expense', m.funnel.addedExpense],
              ['Marked a payment', m.funnel.markedPaid],
            ].map(([label, v]) => (
              <li key={label} className="space-y-2">
                <div className="flex justify-between gap-3 text-[15px]">
                  <span className="font-medium text-ink">{label}</span>
                  <span className="flex gap-2.5 tabular-nums">
                    <span className="font-semibold text-ink">{n(v as number)}</span>
                    <span className="text-muted">{pct(v as number, m.funnel.signedUp)}</span>
                  </span>
                </div>
                <div className="h-3 rounded-full bg-canvas">
                  <div className="h-3 rounded-full bg-blue" style={{ width: pct(v as number, m.funnel.signedUp).replace('—', '0%') }} />
                </div>
              </li>
            ))}
          </ol>
        </Section>
        <Section title="Signup method" sub={`How the ${n(methodTotal)} new accounts signed up`}>
          <div className="flex h-3 gap-[3px]" aria-hidden="true">
            {m.signupMethod.password > 0 && <div className="rounded-full bg-blue" style={{ flex: m.signupMethod.password }} />}
            {m.signupMethod.google > 0 && <div className="rounded-full bg-ink" style={{ flex: m.signupMethod.google }} />}
            {!methodTotal && <div className="flex-1 rounded-full bg-canvas" />}
          </div>
          <ul>
            {[
              ['Email and password', m.signupMethod.password, 'bg-blue'],
              ['Google', m.signupMethod.google, 'bg-ink'],
            ].map(([label, v, swatch]) => (
              <li key={label} className="flex items-center justify-between gap-3 border-t border-line pt-3 pb-1 text-[15px] first:border-t-0">
                <span className="flex items-center gap-2 font-medium text-ink"><span className={`size-2.5 rounded-[3px] ${swatch}`} />{label}</span>
                <span className="flex gap-2.5 tabular-nums">
                  <span className="font-semibold text-ink">{n(v as number)}</span>
                  <span className="text-muted">{pct(v as number, methodTotal)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <div className="grid items-start gap-12 lg:grid-cols-2 lg:gap-16">
        <ChartCard size="md" title="Expenses created" subtitle="Added by hand or from a CSV import" figure={`${n(created)} in range`}
          table={{ head: ['Day', 'Manual', 'CSV import'], rows: m.expensesBySource.map((d) => ({ key: d.day, cells: [shortDate(d.day), d.manual, d.import] })) }}>
          <Legend items={[{ label: 'Manual', color: VIZ.series1 }, { label: 'CSV import', color: VIZ.ink }]} />
          <ColumnChart data={m.expensesBySource} x="day" xFormat={shortDate} format={n} height={200} minTickGap={24} series={[
            { key: 'manual', label: 'Manual', color: VIZ.series1 },
            { key: 'import', label: 'CSV import', color: VIZ.ink },
          ]} />
        </ChartCard>
        <ChartCard size="md" title="Digest emails" subtitle="Daily digests sent and failed" figure={`${n(failed)} failed of ${n(sent + failed)}`} empty={!sent && !failed}
          table={{ head: ['Day', 'Sent', 'Failed'], rows: m.digests.map((d) => ({ key: d.day, cells: [shortDate(d.day), d.sent, d.failed] })) }}>
          <Legend items={[{ label: 'Sent', color: VIZ.good }, { label: 'Failed', color: VIZ.critical }]} />
          <ColumnChart data={m.digests} x="day" xFormat={shortDate} format={n} height={150} xAxis={false} series={[{ key: 'sent', label: 'Sent', color: VIZ.good }]} />
          <div className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="font-semibold text-danger-text">Failed per day</span>
            {peak.failed > 0 && <span className="text-muted">Peak of {n(peak.failed)} on {shortDate(peak.day)}</span>}
          </div>
          <ColumnChart data={m.digests} x="day" xFormat={shortDate} format={n} height={72} minTickGap={24} series={[{ key: 'failed', label: 'Failed', color: VIZ.critical }]} />
        </ChartCard>
      </div>

      <Section title="Security events" sub={`Last ${m.days} days`}>
        <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
          {[
            ['Bot checks rejected', m.security.turnstileReject, 'Turnstile turned these signups away'],
            ['Bot check fail-opens', m.security.turnstileFailOpen, 'Cloudflare was unreachable, so we let them through'],
            ['Disposable emails blocked', m.security.disposableReject, 'Signups from throwaway inboxes'],
          ].map(([label, v, sub]) => (
            <div key={label} className="rounded-[20px] bg-canvas p-5">
              <div className="text-sm font-semibold text-muted">{label}</div>
              <div className="display mt-1.5 text-[36px] tabular-nums">{n(v as number)}</div>
              <div className="mt-1.5 text-sm text-text">{sub}</div>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
