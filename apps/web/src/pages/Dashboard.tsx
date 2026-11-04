import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Dashboard as DashboardT, Expense } from 'shared';
import { api } from '../api';
import { DueText, PayActions } from '../components/expense-bits';
import { Button, buttonClass, Card } from '../components/ui';
import { money } from '../format';
import { useInvalidateMoney } from '../queries';

export function Dashboard() {
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api<DashboardT>('/dashboard') });
  if (dash.isPending) return <p className="text-stone-500">Loading…</p>;
  if (!dash.data) return <p className="text-red-700">Couldn’t load the dashboard.</p>;
  const d = dash.data;
  const empty = !d.pastDue.length && !d.dueToday.length && !d.upcoming.length && !d.needsDate.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <Link to="/expenses/new" className={buttonClass()}>Add expense</Link>
      </div>

      {d.totals.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {d.totals.map((t) => (
            <div key={t.currency} className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="text-xs uppercase tracking-wide text-stone-500">Committed recurring · {t.currency}</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{money(t.monthlyMinor, t.currency)}<span className="text-sm font-normal text-stone-500"> / month</span></div>
              <div className="text-sm text-stone-600 tabular-nums">{money(t.annualMinor, t.currency)} / year</div>
            </div>
          ))}
        </div>
      )}

      {empty ? (
        <Card>
          <div className="py-6 text-center">
            <p className="text-lg font-medium">Nothing due. Add your first expense.</p>
            <p className="mt-1 text-sm text-stone-600">Track rent, subscriptions and one-off bills. You’ll see what’s due and what you missed here.</p>
            <div className="mt-4 flex justify-center gap-3">
              <Link to="/expenses/new" className={buttonClass()}>Add an expense</Link>
              <Link to="/import" className={buttonClass('secondary')}>Import CSV</Link>
            </div>
          </div>
        </Card>
      ) : (
        <>
          <Section title="Past due" tone="danger" items={d.pastDue} empty="Nothing overdue." />
          <Section title="Due today" items={d.dueToday} empty="Nothing due today." />
          <Section title={`Upcoming · next ${d.upcomingDays} days`} items={d.upcoming} empty="Nothing in the next few days." />
          {d.needsDate.length > 0 && <NeedsDate items={d.needsDate} />}
        </>
      )}
    </div>
  );
}

function Section({ title, items, empty, tone }: { title: string; items: Expense[]; empty: string; tone?: 'danger' }) {
  return (
    <section aria-labelledby={title} className={`rounded-lg border bg-white ${tone === 'danger' && items.length ? 'border-red-200' : 'border-stone-200'}`}>
      <h2 id={title} className={`flex items-center gap-2 border-b px-4 py-3 font-semibold ${tone === 'danger' && items.length ? 'border-red-100 bg-red-50 text-red-800' : 'border-stone-100'}`}>
        {title} <span className="rounded-full bg-stone-100 px-2 text-xs font-medium text-stone-700">{items.length}</span>
      </h2>
      {items.length ? (
        <ul className="divide-y divide-stone-100">
          {items.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
              <div className="min-w-48 flex-1">
                <Link to={`/expenses/${e.id}`} className="font-medium hover:underline">{e.name}</Link>
                <div className="text-sm"><DueText e={e} /></div>
              </div>
              <div className="font-medium tabular-nums">{money(e.amountMinor, e.currency)}</div>
              <PayActions e={e} compact />
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-stone-500">{empty}</p>
      )}
    </section>
  );
}

function NeedsDate({ items }: { items: Expense[] }) {
  return (
    <section className="rounded-lg border border-amber-200 bg-white">
      <h2 className="border-b border-amber-100 bg-amber-50 px-4 py-3 font-semibold text-amber-900">Needs a date <span className="text-sm font-normal">· no reminders until set</span></h2>
      <ul className="divide-y divide-stone-100">
        {items.map((e) => <NeedsDateRow key={e.id} e={e} />)}
      </ul>
    </section>
  );
}

function NeedsDateRow({ e }: { e: Expense }) {
  const invalidate = useInvalidateMoney();
  const [date, setDate] = useState('');
  return (
    <li className="flex flex-wrap items-center gap-4 px-4 py-3">
      <Link to={`/expenses/${e.id}`} className="min-w-48 flex-1 font-medium hover:underline">{e.name}</Link>
      <span className="tabular-nums">{money(e.amountMinor, e.currency)}</span>
      <input type="date" aria-label={`Next due date for ${e.name}`} value={date} onChange={(ev) => setDate(ev.target.value)} className="rounded-md border border-stone-300 px-2 py-1.5 text-sm" />
      <Button variant="secondary" disabled={!date} onClick={async () => {
        await api(`/expenses/${e.id}`, { method: 'PATCH', body: { nextDueDate: date } });
        await invalidate();
      }}>Set date</Button>
    </li>
  );
}
