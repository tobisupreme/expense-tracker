import { useState } from 'react';
import { Link } from 'react-router';
import { parseAmount, toDecimalString, type Payment } from 'shared';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { longDate, money } from '../format';
import { deletePayment, editPayment } from '../outbox';
import { dayDate } from './expense-bits';
import { Button } from './ui';

type Draft = { id: string; paidOn: string; amount: string; note: string; error: string | null };

/**
 * Payment history with inline edit / delete: a ruled table from tablet up, stacked rows on phones.
 * `showExpense` adds the expense and category columns (the all-payments page); `today` switches dates to "Tue 17 Nov".
 */
export function PaymentRows({ payments, showExpense = false, today }: { payments: Payment[]; showExpense?: boolean; today?: string }) {
  const { user } = useAuth();
  const [draft, setDraft] = useState<Draft | null>(null);
  if (!payments.length) return <p className="border-t border-line py-4 text-[15px] text-muted">No payments recorded yet.</p>;

  const date = (iso: string) => (today ? dayDate(iso, today) : longDate(iso));
  const dueNote = (forDueDate: string | null) => (forDueDate ? `For the bill due ${date(forDueDate)}` : 'No due date');
  const edit = (p: Payment) =>
    setDraft({ id: p.id, paidOn: p.paidOn, amount: toDecimalString(p.amountMinor, p.currency), note: p.note ?? '', error: null });
  const change = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch });

  // Queued on the device and shown at once; they sync in the background, offline or not.
  const save = (p: Payment) => {
    if (!draft) return;
    const amountMinor = parseAmount(draft.amount, p.currency);
    if (!amountMinor) return change({ error: 'Invalid amount' });
    try {
      editPayment(user!.id, p, { paidOn: draft.paidOn, amountMinor, note: draft.note || null });
      setDraft(null);
    } catch (err) {
      const error = err as ApiError;
      change({ error: Object.values(error.fields ?? {})[0] ?? error.message });
    }
  };
  const remove = (p: Payment) => {
    if (!window.confirm('Delete this payment? The due date stays where it is.')) return;
    deletePayment(user!.id, p);
  };

  const input = 'h-9 w-full min-w-0 rounded-[10px] border border-line bg-raised px-3 text-sm text-ink';
  const fields = (p: Payment) =>
    draft && {
      paidOn: <input aria-label="Paid on" type="date" className={input} value={draft.paidOn} onChange={(e) => change({ paidOn: e.target.value })} />,
      amount: (
        <input aria-label="Amount" inputMode="decimal" className={`${input} text-right`} value={draft.amount} onChange={(e) => change({ amount: e.target.value })} />
      ),
      note: <input aria-label="Note" className={input} value={draft.note} onChange={(e) => change({ note: e.target.value })} />,
      error: draft.error && <p role="alert" className="mt-1 text-sm text-danger-text">{draft.error}</p>,
      actions: (
        <>
          <Button variant="dark" size="sm" onClick={() => save(p)}>Save</Button>
          <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>Cancel</Button>
        </>
      ),
    };
  // A paid one-off's payment is made by the API when the expense syncs: it can't be changed before then.
  const actions = (p: Payment) => {
    if (p.id.startsWith('pending-')) return <span className="px-3 text-sm text-muted">Syncing…</span>;
    return (
      <>
        <Button variant="ghost" size="sm" onClick={() => edit(p)} aria-label={`Edit payment of ${money(p.amountMinor, p.currency)} on ${longDate(p.paidOn)}`}>
          Edit
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-danger-text! hover:bg-danger-soft!"
          onClick={() => remove(p)}
          aria-label={`Delete payment of ${money(p.amountMinor, p.currency)} on ${longDate(p.paidOn)}`}
        >
          Delete
        </Button>
      </>
    );
  };
  const expenseLink = (p: Payment, cls: string) => (
    <Link to={`/expenses/${p.expenseId}`} className={`font-semibold text-ink hover:underline ${cls}`}>{p.expenseName}</Link>
  );

  return (
    <>
      {/* Tablet and desktop */}
      <table className="hidden w-full table-fixed text-left md:table">
        <thead className="text-[13px] text-muted">
          <tr>
            <th className="w-[130px] pr-5 pb-2.5 font-semibold">Paid on</th>
            {showExpense && <th className="pr-5 pb-2.5 font-semibold">Expense</th>}
            {showExpense && <th className="hidden w-[150px] pr-5 pb-2.5 font-semibold lg:table-cell">Category</th>}
            <th className={`pr-5 pb-2.5 font-semibold ${showExpense ? 'hidden w-[120px] lg:table-cell' : 'w-[150px]'}`}>For due date</th>
            <th className="w-[170px] pr-5 pb-2.5 text-right font-semibold">Amount</th>
            <th className={`pr-5 pb-2.5 font-semibold ${showExpense ? 'hidden w-[260px] lg:table-cell' : ''}`}>Note</th>
            <th className="w-[160px] pb-2.5"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {payments.map((p) => {
            const f = draft?.id === p.id ? fields(p) : null;
            return (
              <tr key={p.id} className={`border-t border-line align-middle ${f ? 'bg-canvas' : ''}`}>
                <td className="py-4 pr-5 text-[15px] font-semibold text-ink first:pl-0">{f ? f.paidOn : date(p.paidOn)}</td>
                {showExpense && <td className="truncate py-4 pr-5 text-base">{expenseLink(p, '')}</td>}
                {showExpense && <td className="hidden truncate py-4 pr-5 text-[15px] text-text lg:table-cell">{p.categoryName ?? 'Uncategorised'}</td>}
                <td className={`py-4 pr-5 text-[15px] text-muted ${showExpense ? 'hidden lg:table-cell' : ''}`}>
                  {p.forDueDate ? date(p.forDueDate) : 'No due date'}
                </td>
                <td className="display py-4 pr-5 text-right text-xl whitespace-nowrap">{f ? f.amount : money(p.amountMinor, p.currency)}</td>
                <td className={`py-4 pr-5 text-[15px] ${p.note ? 'text-text' : 'text-muted'} ${showExpense ? 'hidden lg:table-cell' : ''}`}>
                  {f ? f.note : (p.note ?? 'No note')}
                  {f?.error}
                </td>
                <td className="py-3 text-right whitespace-nowrap">
                  {f ? f.actions : actions(p)}
                  {f && showExpense && <div className="lg:hidden">{f.error}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Phones */}
      <ul className="md:hidden">
        {payments.map((p) => {
          const f = draft?.id === p.id ? fields(p) : null;
          return (
            <li key={p.id} className="border-t border-line py-3.5">
              <div className="flex items-baseline justify-between gap-3">
                {showExpense ? expenseLink(p, 'truncate text-base') : <span className="text-[15px] font-semibold text-ink">Paid {date(p.paidOn)}</span>}
                <span className="display text-lg whitespace-nowrap">{money(p.amountMinor, p.currency)}</span>
              </div>
              {f ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {f.paidOn}
                  {f.amount}
                  <div className="col-span-2">{f.note}{f.error}</div>
                  <div className="col-span-2 flex gap-2">{f.actions}</div>
                </div>
              ) : (
                <>
                  <div className="mt-1 flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-[13px] text-muted">
                      {showExpense ? [date(p.paidOn), p.categoryName].filter(Boolean).join(', ') : dueNote(p.forDueDate)}
                    </span>
                    <span className="-my-1.5 -mr-3 flex shrink-0">{actions(p)}</span>
                  </div>
                  {p.note && <p className="mt-1 text-[13px] text-text">{p.note}</p>}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
