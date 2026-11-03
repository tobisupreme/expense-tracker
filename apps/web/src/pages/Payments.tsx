import { useState } from 'react';
import { PaymentRows } from '../components/PaymentRows';
import { Card, Field } from '../components/ui';
import { money } from '../format';
import { usePayments } from '../queries';

const lastDay = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

export function Payments() {
  const [month, setMonth] = useState(''); // "" = all time
  const payments = usePayments(month ? { from: `${month}-01`, to: lastDay(month) } : {});
  const totals = new Map<string, number>();
  for (const p of payments.data ?? []) totals.set(p.currency, (totals.get(p.currency) ?? 0) + p.amountMinor);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Payments</h1>
      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="w-48">
            <Field label="Month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} hint={month ? undefined : 'Showing all payments'} />
          </div>
          <div className="text-right text-sm">
            <div className="text-stone-500">Total{month ? ' this month' : ''}</div>
            {[...totals].map(([c, t]) => <div key={c} className="text-lg font-semibold tabular-nums">{money(t, c)}</div>)}
          </div>
        </div>
      </Card>
      <Card>{payments.isPending ? <p className="text-stone-500">Loading…</p> : <PaymentRows payments={payments.data ?? []} showExpense />}</Card>
    </div>
  );
}
