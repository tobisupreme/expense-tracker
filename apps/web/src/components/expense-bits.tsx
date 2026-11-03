import { useEffect, useRef, useState, type FormEvent } from 'react';
import { describeSchedule, parseAmount, toDecimalString, todayIn, type Expense } from 'shared';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { longDate, money } from '../format';
import { usePay, useSkip, useUndoPayment } from '../queries';
import { useToast } from './Toast';
import { Alert, Button, Field } from './ui';

export function StatusBadge({ status }: { status: Expense['status'] }) {
  if (status === 'active') return null;
  const cls = status === 'paused' ? 'bg-amber-100 text-amber-900' : 'bg-stone-200 text-stone-700';
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${cls}`}>{status === 'paused' ? 'Paused' : 'Cancelled'}</span>;
}

export const scheduleLabel = (e: Expense) => (e.schedule ? describeSchedule(e.schedule.unit, e.schedule.count) : 'One-off');

/** "Due 1 Oct 2026 · 2 periods missed", "Paid", "Needs a date" */
export function DueText({ e }: { e: Expense }) {
  if (e.settledAt) return <span className="text-stone-500">Paid</span>;
  if (!e.nextDueDate) return <span className="text-amber-800">Needs a date</span>;
  if (e.missedPeriods > 0) {
    return (
      <span className="font-medium text-red-700">
        ⚠ Past due since {longDate(e.nextDueDate)}
        {e.missedPeriods > 1 && ` · ${e.missedPeriods} periods missed`}
      </span>
    );
  }
  return <span className="text-stone-600">Due {longDate(e.nextDueDate)}</span>;
}

export const canPay = (e: Expense) => e.status !== 'cancelled' && !e.settledAt && !!e.nextDueDate;

/** Mark paid (one click, with Undo toast) + Skip + "Pay with details…". */
export function PayActions({ e, compact = false }: { e: Expense; compact?: boolean }) {
  const pay = usePay();
  const skip = useSkip();
  const undo = useUndoPayment();
  const toast = useToast();
  const [details, setDetails] = useState(false);
  if (!canPay(e)) return null;

  const markPaid = () =>
    pay.mutate(
      { id: e.id },
      {
        onSuccess: ({ payment }) =>
          toast({ message: `${e.name} marked paid`, action: { label: 'Undo', run: () => undo.mutate(payment.id) } }),
        onError: (err) => toast({ message: (err as ApiError).message }),
      },
    );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button onClick={markPaid} disabled={pay.isPending}>Mark paid</Button>
      {e.kind === 'recurring' && (
        <Button
          variant="secondary"
          disabled={skip.isPending}
          onClick={() => skip.mutate(e.id, { onSuccess: () => toast({ message: `${e.name} skipped to the next period` }) })}
        >
          Skip
        </Button>
      )}
      {!compact && (
        <button className="text-sm text-brand-700 underline" onClick={() => setDetails(true)}>
          Pay with details…
        </button>
      )}
      {details && <PayDialog e={e} onClose={() => setDetails(false)} />}
    </div>
  );
}

function PayDialog({ e, onClose }: { e: Expense; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { user } = useAuth();
  const pay = usePay();
  const toast = useToast();
  const [paidOn, setPaidOn] = useState(todayIn(user!.timezone));
  const [amount, setAmount] = useState(toDecimalString(e.amountMinor, e.currency));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => ref.current?.showModal(), []); // native <dialog>: focus trap + Esc for free

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const amountMinor = parseAmount(amount, e.currency);
    if (!amountMinor) return setError('Enter a valid amount');
    pay.mutate(
      { id: e.id, body: { paidOn, amountMinor, note: note || undefined } },
      {
        onSuccess: () => {
          toast({ message: `${e.name} marked paid` });
          onClose();
        },
        onError: (err) => setError((err as ApiError).message),
      },
    );
  };

  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-full max-w-sm rounded-lg p-0 shadow-xl backdrop:bg-stone-900/40">
      <form onSubmit={submit} className="space-y-4 p-5">
        <h2 className="text-lg font-semibold">Pay {e.name}</h2>
        <p className="text-sm text-stone-600">
          For the occurrence due {longDate(e.nextDueDate!)} · expected {money(e.amountMinor, e.currency)}
        </p>
        {error && <Alert>{error}</Alert>}
        <Field label="Paid on" type="date" value={paidOn} onChange={(ev) => setPaidOn(ev.target.value)} required />
        <Field label={`Amount paid (${e.currency})`} inputMode="decimal" value={amount} onChange={(ev) => setAmount(ev.target.value)} required />
        <Field label="Note (optional)" value={note} onChange={(ev) => setNote(ev.target.value)} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={pay.isPending}>Record payment</Button>
        </div>
      </form>
    </dialog>
  );
}
