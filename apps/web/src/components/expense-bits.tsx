import { useEffect, useRef, useState, type FormEvent } from 'react';
import { addDays, describeSchedule, parseAmount, toDecimalString, todayIn, type Expense, type IntervalUnit } from 'shared';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { longDate, money } from '../format';
import { useOutbox } from '../outbox';
import { usePay, useSkip, useUndoPayment } from '../queries';
import { useToast } from './Toast';
import { Alert, Button, Field, Pill, type PillTone } from './ui';

/** Today in the signed-in user's timezone, as "YYYY-MM-DD". */
export const useToday = () => todayIn(useAuth().user!.timezone);

export { daysBetween } from 'shared';

const utc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** "Wed 25 Nov", with the year added when it isn't this year's. */
export function dayDate(iso: string, today?: string): string {
  const sameYear = !today || today.slice(0, 4) === iso.slice(0, 4);
  return new Date(utc(iso)).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
    timeZone: 'UTC',
  });
}

/** Totals per currency, joined: "₦571,900 and $15.00". */
export function sumByCurrency(items: { amountMinor: number; currency: string }[]): string {
  const totals = new Map<string, number>();
  for (const i of items) totals.set(i.currency, (totals.get(i.currency) ?? 0) + i.amountMinor);
  return [...totals].map(([c, t]) => money(t, c)).join(' and ');
}

export const monthName = (iso: string) => new Date(utc(iso)).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' });

/** "a month", "every 2 weeks" */
export const perText = (schedule: { unit: IntervalUnit; count: number }) =>
  schedule.count === 1 ? `a ${schedule.unit}` : `every ${schedule.count} ${schedule.unit}s`;

/**
 * The one-line summary under the add/edit forms and the quick-add sheet.
 * `due` and `paidOn` are YYYY-MM-DD or empty; a `paidOn` means a one-off logged as already paid.
 */
export function summarySentence({
  kind,
  schedule,
  due,
  endsOn = null,
  paidOn = '',
  status = 'active',
  today,
  leadDays,
}: {
  kind: Expense['kind'];
  schedule: { unit: IntervalUnit; count: number };
  due: string;
  endsOn?: string | null;
  paidOn?: string;
  status?: Expense['status'];
  today: string;
  leadDays: number;
}): string {
  const remind = (date: string) => {
    if (status !== 'active') return `It’s ${status}, so no reminders.`;
    if (date < today) return 'That date has passed, so it will show as overdue until you mark it paid.';
    const reminder = addDays(date, -leadDays);
    return reminder <= today ? 'We’ll remind you today.' : `We’ll remind you on ${dayDate(reminder)}.`;
  };
  if (kind === 'recurring') {
    const every = schedule.count === 1 ? `every ${schedule.unit}` : perText(schedule);
    const until = endsOn ? ` until ${dayDate(endsOn)}` : '';
    return due ? `Repeats ${every} from ${dayDate(due)}${until}. ${remind(due)}` : `Repeats ${every}. No reminders until it has a due date.`;
  }
  if (paidOn) {
    const when = paidOn === today ? 'today' : `on ${dayDate(paidOn)}`;
    return `Paid once, ${when}. It counts towards ${monthName(paidOn)}’s spending and won’t send any reminders.`;
  }
  return due ? `Due once, on ${dayDate(due)}. ${remind(due)}` : 'Once, with no due date yet, so no reminders until it has one.';
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function StatusBadge({ status }: Readonly<{ status: Expense['status'] }>) {
  if (status === 'active') return null;
  return <Pill tone="muted">{status === 'paused' ? 'Paused' : 'Cancelled'}</Pill>;
}

/** The one pill that sums up where an expense stands. */
export function statusOf(e: Expense, today: string): { tone: PillTone; label: string } {
  if (e.status === 'cancelled') return { tone: 'muted', label: 'Cancelled' };
  if (e.status === 'paused') return { tone: 'muted', label: 'Paused' };
  if (e.settledAt) return { tone: 'paid', label: e.schedule ? 'Finished' : 'Paid' };
  if (!e.nextDueDate) return { tone: 'muted', label: 'No date' };
  if (e.nextDueDate < today) return { tone: 'overdue', label: 'Overdue' };
  if (e.nextDueDate === today) return { tone: 'today', label: 'Due today' };
  return { tone: 'upcoming', label: 'Upcoming' };
}

export function StatusPill({ e, today }: { e: Expense; today: string }) {
  const s = statusOf(e, today);
  // Added on this device and not confirmed by the API yet (outbox.ts).
  const queued = useOutbox(useAuth().user?.id).find((entry) => entry.id === e.id);
  if (!queued) return <Pill tone={s.tone}>{s.label}</Pill>;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      <Pill tone={queued.error ? 'overdue' : 'info'}>{queued.error ? 'Not saved' : 'Not synced'}</Pill>
      <Pill tone={s.tone}>{s.label}</Pill>
    </span>
  );
}

export const scheduleLabel = (e: Expense) => (e.schedule ? describeSchedule(e.schedule.unit, e.schedule.count) : 'One-off');
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
/** "Utilities, every 2 months" (or the provider first when `provider` is set). */
export const subtitle = (e: Expense, first: 'category' | 'provider' = 'category') =>
  [first === 'provider' ? e.provider : e.category?.name, lower(scheduleLabel(e))].filter(Boolean).join(', ');

/** "Since Thu 15 Oct", "Today", "Wed 25 Nov", "Paid", "Needs a date" */
export function DueText({ e, today: todayProp }: Readonly<{ e: Expense; today?: string }>) {
  const userToday = useToday();
  const today = todayProp ?? userToday;
  if (e.settledAt) return <span className="text-muted">Paid {dayDate(e.settledAt.slice(0, 10), today)}</span>;
  if (!e.nextDueDate) return <span className="text-muted">Needs a date</span>;
  if (e.nextDueDate < today && e.status === 'active') {
    return (
      <span className="font-semibold text-danger-text">
        Since {dayDate(e.nextDueDate, today)}
        {e.missedPeriods > 1 && <span className="font-normal">, {e.missedPeriods} periods missed</span>}
      </span>
    );
  }
  if (e.nextDueDate === today) return <span className="font-semibold text-text">Today</span>;
  return <span className="text-text">{dayDate(e.nextDueDate, today)}</span>;
}

export const canPay = (e: Expense) => e.status !== 'cancelled' && !e.settledAt && !!e.nextDueDate;

const onBlueSkip =
  'inline-flex items-center justify-center rounded-full border border-on-blue-line font-semibold whitespace-nowrap text-on-blue transition hover:bg-on-blue-line disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Mark paid (one click, with Undo toast) + Skip + "Pay with details".
 * `tone="blue"` styles the buttons for the blue pay band; `size="sm"` for list rows.
 */
export function PayActions({
  e,
  compact = false,
  tone = 'page',
  size = 'md',
  onAction,
}: Readonly<{
  e: Expense;
  compact?: boolean;
  /** Called when Mark paid or Skip is pressed (e.g. to close the dialog it sits in). */
  onAction?: () => void;
  tone?: 'page' | 'blue';
  size?: 'md' | 'sm';
}>) {
  const pay = usePay();
  const skip = useSkip();
  const undo = useUndoPayment();
  const toast = useToast();
  const [details, setDetails] = useState(false);
  if (!canPay(e)) return null;

  const markPaid = () => {
    onAction?.();
    pay.mutate(
      { id: e.id },
      {
        onSuccess: ({ payment }) =>
          toast({ message: `${e.name} marked paid`, action: { label: 'Undo', run: () => undo.mutate(payment.id) } }),
        onError: (err) => toast({ message: (err as ApiError).message }),
      },
    );
  };
  const doSkip = () => {
    onAction?.();
    skip.mutate(e.id, { onSuccess: () => toast({ message: `${e.name} skipped to the next period` }) });
  };
  const pad = size === 'sm' ? 'px-3.5 py-1.5 text-sm' : 'px-[18px] py-2.5 text-[15px]';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="dark" size={size} onClick={markPaid} disabled={pay.isPending}>
        Mark paid
      </Button>
      {e.kind === 'recurring' &&
        (tone === 'blue' ? (
          <button className={`${onBlueSkip} ${pad}`} disabled={skip.isPending} onClick={doSkip}>
            Skip
          </button>
        ) : (
          <Button variant="secondary" size={size} disabled={skip.isPending} onClick={doSkip}>
            Skip
          </Button>
        ))}
      {!compact && (
        <button
          className={`rounded-full px-3 py-2.5 text-[15px] font-semibold underline-offset-4 hover:underline ${tone === 'blue' ? 'text-on-blue' : 'text-blue-text'}`}
          onClick={() => setDetails(true)}
        >
          Pay with details
        </button>
      )}
      {details && <PayDialog e={e} onClose={() => setDetails(false)} />}
    </div>
  );
}

function PayDialog({ e, onClose }: Readonly<{ e: Expense; onClose: () => void }>) {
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
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[calc(100%-2.5rem)] max-w-md rounded-[24px] border border-line bg-surface p-0 text-text backdrop:bg-spotlight/60"
    >
      <form onSubmit={submit} className="space-y-5 p-6">
        <div>
          <h2 className="display text-2xl">Pay {e.name}</h2>
          <p className="mt-1.5 text-[15px] text-text">
            For the bill due {longDate(e.nextDueDate!)}. Expected {money(e.amountMinor, e.currency)}.
          </p>
        </div>
        {error && <Alert>{error}</Alert>}
        <Field label="Paid on" type="date" value={paidOn} onChange={(ev) => setPaidOn(ev.target.value)} required />
        <Field label={`Amount paid (${e.currency})`} inputMode="decimal" value={amount} onChange={(ev) => setAmount(ev.target.value)} required />
        <Field label="Note (optional)" value={note} onChange={(ev) => setNote(ev.target.value)} />
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="dark" disabled={pay.isPending}>Record payment</Button>
        </div>
      </form>
    </dialog>
  );
}
