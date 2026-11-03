import { useState } from 'react';
import { parseAmount, toDecimalString, type Payment } from 'shared';
import { api, ApiError } from '../api';
import { longDate, money } from '../format';
import { useInvalidateMoney } from '../queries';
import { Button } from './ui';

/** Payment history table with inline edit / delete. `showExpense` adds the expense name column. */
export function PaymentRows({ payments, showExpense = false }: { payments: Payment[]; showExpense?: boolean }) {
  if (!payments.length) return <p className="text-sm text-stone-500">No payments recorded yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-stone-500">
          <tr>
            <th className="py-2 pr-4 font-medium">Paid on</th>
            {showExpense && <th className="pr-4 font-medium">Expense</th>}
            <th className="pr-4 font-medium">For due date</th>
            <th className="pr-4 text-right font-medium">Amount</th>
            <th className="pr-4 font-medium">Note</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {payments.map((p) => <Row key={p.id} p={p} showExpense={showExpense} />)}
        </tbody>
      </table>
    </div>
  );
}

function Row({ p, showExpense }: { p: Payment; showExpense: boolean }) {
  const invalidate = useInvalidateMoney();
  const [editing, setEditing] = useState(false);
  const [paidOn, setPaidOn] = useState(p.paidOn);
  const [amount, setAmount] = useState(toDecimalString(p.amountMinor, p.currency));
  const [note, setNote] = useState(p.note ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const amountMinor = parseAmount(amount, p.currency);
    if (!amountMinor) return setError('Invalid amount');
    try {
      await api(`/payments/${p.id}`, { method: 'PATCH', body: { paidOn, amountMinor, note: note || null } });
      await invalidate();
      setEditing(false);
      setError(null);
    } catch (err) {
      setError((err as ApiError).message);
    }
  };
  const remove = async () => {
    if (!window.confirm('Delete this payment? The due date stays where it is.')) return;
    await api(`/payments/${p.id}`, { method: 'DELETE' });
    await invalidate();
  };

  const input = 'rounded border border-stone-300 px-2 py-1';
  return (
    <tr className="border-t border-stone-100 align-top">
      <td className="py-2 pr-4">{editing ? <input aria-label="Paid on" type="date" className={input} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /> : longDate(p.paidOn)}</td>
      {showExpense && <td className="pr-4 py-2">{p.expenseName}</td>}
      <td className="py-2 pr-4 text-stone-500">{p.forDueDate ? longDate(p.forDueDate) : '—'}</td>
      <td className="py-2 pr-4 text-right tabular-nums">
        {editing ? <input aria-label="Amount" inputMode="decimal" className={`${input} w-28 text-right`} value={amount} onChange={(e) => setAmount(e.target.value)} /> : money(p.amountMinor, p.currency)}
      </td>
      <td className="py-2 pr-4 text-stone-600">
        {editing ? <input aria-label="Note" className={input} value={note} onChange={(e) => setNote(e.target.value)} /> : p.note}
        {error && <div className="text-red-700">{error}</div>}
      </td>
      <td className="whitespace-nowrap py-1 text-right">
        {editing ? (
          <>
            <Button variant="ghost" onClick={save}>Save</Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
            <Button variant="ghost" onClick={remove}>Delete</Button>
          </>
        )}
      </td>
    </tr>
  );
}
