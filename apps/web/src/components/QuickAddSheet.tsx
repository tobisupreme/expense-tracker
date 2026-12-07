import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react';
import { useNavigate } from 'react-router';
import { isCurrency, parseAmount, PRESETS, type Expense, type IntervalUnit } from 'shared';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { lastCurrency, rememberCurrency } from '../format';
import type { Draft } from '../pages/ExpenseForm';
import { useInvalidateMoney } from '../queries';
import { AmountInput } from './AmountInput';
import { dayDate, summarySentence, useToday } from './expense-bits';
import { Icon } from './Icon';
import { Alert, Button, Chevron, Segmented } from './ui';

const OFTEN = {
  weekly: { label: 'Weekly', draft: { kind: 'recurring', preset: 'weekly' } },
  monthly: { label: 'Monthly', draft: { kind: 'recurring', preset: 'monthly' } },
  every2: { label: 'Every 2 months', draft: { kind: 'recurring', preset: 'custom', customCount: '2', customUnit: 'month' } },
  yearly: { label: 'Yearly', draft: { kind: 'recurring', preset: 'yearly' } },
  custom: { label: 'Custom', draft: { kind: 'recurring', preset: 'custom' } }, // count and unit come from the entry
} satisfies Record<string, { label: string; draft: Draft }>;
type Often = keyof typeof OFTEN;
const UNITS: Record<IntervalUnit, string> = { day: 'days', week: 'weeks', month: 'months', year: 'years' };

/** Where a one-off stands. Most one-offs are logged after the fact, so "Already paid" comes first. */
const ONE_OFF = { paid: 'Already paid', due: 'Due on a date', none: 'Not sure yet' } as const;
type OneOff = keyof typeof ONE_OFF;

// paidOn '' means today.
const blank = () => ({
  name: '',
  amount: '',
  currency: lastCurrency(),
  kind: 'recurring' as 'recurring' | 'one_off',
  often: 'monthly' as Often,
  customCount: '3',
  customUnit: 'month' as IntervalUnit,
  oneOff: 'paid' as OneOff,
  due: '',
  paidOn: '',
});
const pill = 'relative inline-flex h-11 items-center gap-2 rounded-full bg-canvas px-4 text-[15px] font-semibold text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue';

export type QuickAddHandle = { open: () => void };

/** Option D: add an expense from a short sheet (name, amount, how often, due date). "More details" opens the full form with what's typed so far.
 * The draft survives a dismiss, so an accidental tap outside loses nothing; it clears after a save.
 *
 * The sheet sits in a vertical scroller with two snap points, closed (scrolled to the top, sheet below the screen) and
 * open (scrolled to the end). Swiping it down is a native scroll, and every way of closing scrolls it away first and
 * removes the dialog once it's off-screen, so it slides out in every browser. */
export function QuickAddSheet({ ref }: { ref: Ref<QuickAddHandle> }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const today = useToday();
  const invalidate = useInvalidateMoney();
  const [entry, setEntry] = useState(blank);
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const set = <Key extends keyof typeof entry>(key: Key, value: (typeof entry)[Key]) => {
    setEntry((current) => ({ ...current, [key]: value }));
    setError(null); // errors describe the last attempt; editing starts a new one
  };
  const fields = error?.fields ?? {};
  const nameId = useId();
  const amountId = useId();
  const titleId = useId();
  const often: Draft =
    entry.often === 'custom' ? { ...OFTEN.custom.draft, customCount: entry.customCount, customUnit: entry.customUnit } : OFTEN[entry.often].draft;
  const oneOff = entry.kind === 'one_off';
  const paidOn = oneOff && entry.oneOff === 'paid' ? entry.paidOn || today : '';
  const due = oneOff && entry.oneOff !== 'due' ? '' : entry.due;
  const idleLabel = paidOn ? 'Log expense' : 'Add expense';
  const schedule =
    often.preset === 'custom'
      ? { unit: often.customUnit!, count: Math.min(1000, Math.max(1, Number(often.customCount) || 1)) }
      : { unit: PRESETS[often.preset!].unit, count: PRESETS[often.preset!].count };
  const dialog = useRef<HTMLDialogElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLFormElement>(null);
  const fullyOpen = useRef(false); // seen fully open since showModal(), so "off-screen" now means closed

  const slideOpen = () => scroller.current?.scrollTo({ top: scroller.current.scrollHeight }); // smooth unless reduced motion (CSS)
  const slideClosed = () => scroller.current?.scrollTo({ top: 0 });

  useImperativeHandle(ref, () => ({
    open() {
      const sheet = dialog.current!;
      sheet.showModal();
      scroller.current!.scrollTo({ top: 0, behavior: 'instant' }); // start off-screen so it slides in
      sheet.querySelector('input')?.focus({ preventScroll: true }); // in the tap's handler, so phones raise the keyboard
      requestAnimationFrame(() => requestAnimationFrame(slideOpen)); // let the jump commit first
    },
  }));

  // Close the dialog once the sheet has left the screen, however it got there (swipe, ✕, Escape, tap outside, save).
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        const ratio = entries.at(-1)!.intersectionRatio;
        if (ratio > 0.98) fullyOpen.current = true;
        else if (ratio < 0.02 && fullyOpen.current) {
          fullyOpen.current = false;
          dialog.current?.close();
        }
      },
      { root: dialog.current, threshold: [0.02, 0.98] },
    );
    io.observe(panel.current!);
    return () => io.disconnect();
  }, []);

  // Dim the page in step with how far the sheet is open (a scroll-driven animation could do this; one path is simpler).
  const onScroll = () => {
    const panelHeight = panel.current!.offsetHeight;
    if (panelHeight) dialog.current!.style.setProperty('--sheet-open', String(Math.min(1, scroller.current!.scrollTop / panelHeight)));
  };

  // Keep the sheet above the on-screen keyboard. Firefox on Android shrinks only the visual viewport and leaves the
  // bottom-pinned sheet under the keyboard, so measure what's hidden below the visible area and lift the sheet by that.
  // Browsers that already bring the field into view hide nothing there, so they're unaffected.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement.style;
    const update = () => {
      root.setProperty('--keyboard-inset', `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  const submit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const currency = entry.currency.trim().toUpperCase();
    const amountMinor = isCurrency(currency) ? parseAmount(entry.amount, currency) : null;
    if (!entry.name.trim() || !amountMinor) {
      return setError(
        new ApiError(400, '', {
          ...(!entry.name.trim() && { name: 'Name is required' }),
          ...(!amountMinor && (isCurrency(currency) ? { amountMinor: 'Enter a valid amount' } : { currency: 'Unknown currency code' })),
        }),
      );
    }
    setPending(true);
    setError(null);
    try {
      const saved = await api<Expense>('/expenses', {
        method: 'POST',
        body: oneOff
          ? { kind: 'one_off', name: entry.name, amountMinor, currency, ...(paidOn ? { paidOn } : { nextDueDate: due || null }) }
          : { kind: 'recurring', name: entry.name, amountMinor, currency, nextDueDate: due || null, schedule },
      });
      rememberCurrency(currency);
      await invalidate();
      setEntry(blank());
      slideClosed();
      navigate(`/expenses/${saved.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Network error'));
    } finally {
      setPending(false);
    }
  };

  const moreDetails = () => {
    const draft: Draft = {
      name: entry.name,
      amount: entry.amount,
      currency: entry.currency,
      ...(oneOff ? { kind: 'one_off', oneOffMode: entry.oneOff, ...(paidOn && { paidOn }) } : often),
      nextDueDate: due,
    };
    slideClosed();
    setEntry(blank());
    setError(null);
    navigate('/expenses/new', { state: { draft } });
  };

  const message = (key: string) => fields[key] && <p className="mt-1.5 text-sm text-danger-text">{fields[key]}</p>;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="sheet"
      onClick={(event) => !panel.current!.contains(event.target as Node) && slideClosed()} // tap on the dimmed page
      onCancel={(event) => {
        // Escape: slide out instead of vanishing. (Repeated presses can arrive uncancelable; then it just closes.)
        if (event.cancelable) {
          event.preventDefault();
          slideClosed();
        }
      }}
    >
      <div ref={scroller} onScroll={onScroll} className="sheet-scroller">
      <form ref={panel} onSubmit={submit} noValidate className="sheet-panel flex flex-col gap-5 px-5 pt-2 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
        <div aria-hidden="true" className="mx-auto h-1.5 w-10 rounded-full bg-muted/45" />
        <div className="flex items-center justify-between">
          <h2 id={titleId} className="display text-2xl tracking-[-0.02em]">New expense</h2>
          <button type="button" aria-label="Close" onClick={slideClosed} className="-m-2 p-2 text-ink">
            <Icon name="x" size={22} />
          </button>
        </div>

        <Segmented
          label="Does it repeat?"
          className="-mt-1 w-full"
          value={entry.kind}
          onChange={(kind) => set('kind', kind)}
          options={[
            { value: 'recurring', label: 'Repeats' },
            { value: 'one_off', label: 'One-off' },
          ]}
        />

        {error?.message && <Alert>{error.message}</Alert>}

        <div>
          <label htmlFor={nameId} className="mb-2.5 block text-base font-semibold text-ink">What is it?</label>
          <input
            id={nameId}
            value={entry.name}
            onChange={(event) => set('name', event.target.value)}
            placeholder="Rent"
            aria-invalid={!!fields.name}
            className="block h-13 w-full rounded-[14px] border border-line bg-raised px-4 text-[17px] font-medium text-ink placeholder:text-muted aria-invalid:border-danger"
          />
          {message('name')}
        </div>

        <div>
          <label htmlFor={amountId} className="mb-2.5 block text-base font-semibold text-ink">How much?</label>
          <AmountInput
            compact
            id={amountId}
            currency={entry.currency}
            amount={entry.amount}
            onCurrency={(currency) => set('currency', currency)}
            onAmount={(amount) => set('amount', amount)}
            amountError={!!fields.amountMinor}
            currencyError={!!fields.currency}
          />
          {message('amountMinor') || message('currency')}
        </div>

        <div className="flex flex-wrap gap-2">
          {oneOff ? (
            <label className={pill}>
              {ONE_OFF[entry.oneOff]}
              <Chevron className="text-muted" />
              <select aria-label="Has it been paid?" value={entry.oneOff} onChange={(event) => set('oneOff', event.target.value as OneOff)} className="absolute inset-0 cursor-pointer opacity-0">
                {Object.entries(ONE_OFF).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          ) : (
            <label className={pill}>
              <Icon name="repeat" size={17} />
              {OFTEN[entry.often].label}
              <Chevron className="text-muted" />
              <select aria-label="How often?" value={entry.often} onChange={(event) => set('often', event.target.value as Often)} className="absolute inset-0 cursor-pointer opacity-0">
                {Object.entries(OFTEN).map(([key, option]) => <option key={key} value={key}>{option.label}</option>)}
              </select>
            </label>
          )}
          {!oneOff && entry.often === 'custom' && (
            <span className={pill}>
              <span>Every</span>
              <input
                type="number"
                inputMode="numeric"
                aria-label="Every how many"
                min={1}
                max={1000}
                value={entry.customCount}
                onChange={(event) => set('customCount', event.target.value)}
                className="-mx-1 w-9 rounded-lg bg-raised py-1 text-center [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <label className="relative inline-flex items-center gap-2">
                {UNITS[entry.customUnit]}
                <Chevron className="text-muted" />
                <select aria-label="Unit" value={entry.customUnit} onChange={(event) => set('customUnit', event.target.value as IntervalUnit)} className="absolute inset-0 cursor-pointer opacity-0">
                  {Object.entries(UNITS).map(([unit, label]) => <option key={unit} value={unit}>{label}</option>)}
                </select>
              </label>
            </span>
          )}
          {paidOn ? (
            <DatePill label="Paid on" text={paidOn === today ? 'Paid today' : `Paid ${dayDate(paidOn)}`} value={paidOn} max={today} onChange={(value) => set('paidOn', value)} />
          ) : (
            (!oneOff || entry.oneOff === 'due') && (
              <DatePill label="Due date" text={entry.due ? `Due ${dayDate(entry.due)}` : 'Due date'} value={entry.due} onChange={(value) => set('due', value)} />
            )
          )}
        </div>
        <p className="-mt-2 text-sm text-text" aria-live="polite">
          {summarySentence({ kind: entry.kind, schedule, due, paidOn, today, leadDays: user!.leadDays })}
        </p>
        {message('nextDueDate') || message('paidOn') || message('schedule')}

        <div className="flex gap-2.5">
          <Button type="button" variant="secondary" onClick={moreDetails} className="h-12 flex-1 text-base">More details</Button>
          <Button type="submit" disabled={pending} className="h-12 flex-1 text-base">{pending ? 'Saving…' : idleLabel}</Button>
        </div>
      </form>
      </div>
    </dialog>
  );
}

/** A pill that opens the native date picker. */
function DatePill({ label, text, value, max, onChange }: Readonly<{ label: string; text: string; value: string; max?: string; onChange: (value: string) => void }>) {
  return (
    <label className={pill}>
      <Icon name="calendar" size={17} />
      {text}
      <Chevron className="text-muted" />
      <input
        type="date"
        aria-label={label}
        value={value}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        onClick={(event) => {
          try { event.currentTarget.showPicker(); } catch { /* the input still works by keyboard */ }
        }}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  );
}
