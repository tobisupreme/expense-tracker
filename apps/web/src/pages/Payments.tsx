import { useState } from 'react';
import type { Payment } from 'shared';
import { plural, useToday } from '../components/expense-bits';
import { PaymentRows } from '../components/PaymentRows';
import { Field } from '../components/ui';
import { monthLabel, money } from '../format';
import { usePayments } from '../queries';

const lastDay = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
const longMonth = (ym: string) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });

const totalsOf = (payments: Payment[]) => {
  const totals = new Map<string, number>();
  for (const p of payments) totals.set(p.currency, (totals.get(p.currency) ?? 0) + p.amountMinor);
  return [...totals].map(([c, t]) => money(t, c));
};

export function Payments() {
  const [month, setMonth] = useState(''); // "" = all time
  const today = useToday();
  const payments = usePayments(month ? { from: `${month}-01`, to: lastDay(month) } : {});
  const all = payments.data ?? [];
  const totals = totalsOf(all);

  // Newest first, grouped by the month they were paid in.
  const groups = new Map<string, Payment[]>();
  for (const p of [...all].sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.createdAt.localeCompare(a.createdAt))) {
    const key = p.paidOn.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  return (
    <>
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
        <div className="min-w-0">
          <h1 className="display text-[34px] tracking-[-0.03em] sm:text-[40px] lg:text-[48px]">Payments</h1>
          <p className="mt-2 text-[15px] text-text sm:text-[17px]">
            Every payment you’ve recorded, newest first.{' '}
            <span className="hidden sm:inline">Edit a payment to fix its date, amount or note.</span>
          </p>
        </div>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between lg:gap-10">
          <div className="sm:w-56">
            <Field label="Month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} hint={month ? undefined : 'Showing all payments'} />
          </div>
          <div aria-live="polite" className="flex items-center justify-between gap-4 rounded-2xl bg-canvas p-4 sm:block sm:bg-transparent sm:p-0 sm:text-right">
            <div className="text-sm text-text sm:text-muted">Total paid, {month ? `in ${monthLabel(month)}` : 'all time'}</div>
            <div className="text-right">
              {totals.length ? (
                totals.map((t, i) => (
                  <div key={t} className={i === 0 ? 'display text-2xl sm:text-[34px] sm:leading-tight' : 'display text-base text-text sm:text-xl'}>{t}</div>
                ))
              ) : (
                <div className="display text-2xl sm:text-[34px]">None</div>
              )}
            </div>
          </div>
        </div>
      </header>

      {payments.isPending && (
        <p className="text-muted">Loading…</p>
      )}
      {!payments.isPending && !all.length && (
        <PaymentRows payments={[]} />
      )}
      {!payments.isPending && all.length > 0 && (
        <div className="space-y-2">
          {[...groups].map(([ym, list]) => (
            <section key={ym} aria-labelledby={`m-${ym}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pt-5 pb-3 md:pt-8 md:pb-4">
                <h2 id={`m-${ym}`} className="display text-2xl md:text-[30px]">{longMonth(ym)}</h2>
                <p className="text-[13px] text-muted md:text-[15px]">
                  {totalsOf(list).join(' and ')} across {plural(list.length, 'payment')}
                </p>
              </div>
              <PaymentRows payments={list} showExpense today={today} />
            </section>
          ))}
        </div>
      )}
    </>
  );
}
