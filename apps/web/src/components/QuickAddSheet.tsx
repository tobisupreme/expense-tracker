import { useEffect, useId, useState, type FormEvent, type MouseEvent, type Ref } from 'react';
import { useNavigate } from 'react-router';
import { isCurrency, parseAmount, PRESETS, type Expense } from 'shared';
import { api, ApiError } from '../api';
import { dayDate, lastCurrency, rememberCurrency } from '../format';
import type { Draft } from '../pages/ExpenseForm';
import { useInvalidateMoney } from '../queries';
import { AmountInput } from './AmountInput';
import { Icon } from './Icon';
import { Alert, Button, Chevron } from './ui';

const OFTEN = {
  one_off: { label: 'One-off', draft: { kind: 'one_off' } },
  weekly: { label: 'Weekly', draft: { kind: 'recurring', preset: 'weekly' } },
  monthly: { label: 'Monthly', draft: { kind: 'recurring', preset: 'monthly' } },
  every2: { label: 'Every 2 months', draft: { kind: 'recurring', preset: 'custom', customCount: '2', customUnit: 'month' } },
  yearly: { label: 'Yearly', draft: { kind: 'recurring', preset: 'yearly' } },
} satisfies Record<string, { label: string; draft: Draft }>;
type Often = keyof typeof OFTEN;

const blank = () => ({ name: '', amount: '', currency: lastCurrency(), often: 'monthly' as Often, due: '' });
const pill = 'relative inline-flex h-11 items-center gap-2 rounded-full bg-canvas px-4 text-[15px] font-semibold text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue';
const closeSheet = (el: Element) => el.closest('dialog')?.close();

/** Option D: add an expense from a short sheet (name, amount, how often, due date). "More details" opens the full form with what's typed so far.
 * The draft survives a dismiss, so an accidental tap outside loses nothing; it clears after a save. */
export function QuickAddSheet({ ref }: { ref: Ref<HTMLDialogElement> }) {
  const navigate = useNavigate();
  const invalidate = useInvalidateMoney();
  const [d, setD] = useState(blank);
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => {
    setD((s) => ({ ...s, [k]: v }));
    setError(null); // errors describe the last attempt; editing starts a new one
  };
  const fields = error?.fields ?? {};
  const nameId = useId();
  const amountId = useId();
  const titleId = useId();
  const often = OFTEN[d.often].draft as Draft;

  // Keep the sheet above the on-screen keyboard. Firefox on Android shrinks only the visual viewport and leaves the
  // bottom-pinned sheet under the keyboard, so measure what's hidden below the visible area and lift the sheet by that.
  // Browsers that already bring the field into view hide nothing there, so they're unaffected.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement.style;
    const update = () => {
      root.setProperty('--keyboard-inset', `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`);
      root.setProperty('--visible-height', `${Math.round(vv.height)}px`);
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
    const form = ev.currentTarget;
    const currency = d.currency.trim().toUpperCase();
    const amountMinor = isCurrency(currency) ? parseAmount(d.amount, currency) : null;
    if (!d.name.trim() || !amountMinor) {
      return setError(
        new ApiError(400, '', {
          ...(!d.name.trim() && { name: 'Name is required' }),
          ...(!amountMinor && (isCurrency(currency) ? { amountMinor: 'Enter a valid amount' } : { currency: 'Unknown currency code' })),
        }),
      );
    }
    const schedule = often.preset === 'custom' ? { unit: 'month', count: 2 } : often.preset && { unit: PRESETS[often.preset].unit, count: PRESETS[often.preset].count };
    setPending(true);
    setError(null);
    try {
      const saved = await api<Expense>('/expenses', {
        method: 'POST',
        body: { kind: often.kind, name: d.name, amountMinor, currency, nextDueDate: d.due || null, ...(schedule && { schedule }) },
      });
      rememberCurrency(currency);
      await invalidate();
      setD(blank());
      closeSheet(form);
      navigate(`/expenses/${saved.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'Network error'));
    } finally {
      setPending(false);
    }
  };

  const moreDetails = (ev: MouseEvent<HTMLButtonElement>) => {
    const draft: Draft = { name: d.name, amount: d.amount, currency: d.currency, ...often, nextDueDate: d.due, oneOffMode: d.due ? 'due' : 'none' };
    closeSheet(ev.currentTarget);
    setD(blank());
    setError(null);
    navigate('/expenses/new', { state: { draft } });
  };

  // closedby="any" gives tap-outside-to-close; Safari doesn't support it yet, so check the click position there.
  const lightDismiss = (ev: MouseEvent<HTMLDialogElement>) => {
    if ('closedBy' in HTMLDialogElement.prototype || ev.target !== ev.currentTarget) return;
    const r = ev.currentTarget.getBoundingClientRect();
    if (ev.clientY < r.top || ev.clientY > r.bottom || ev.clientX < r.left || ev.clientX > r.right) ev.currentTarget.close();
  };

  const message = (key: string) => fields[key] && <p className="mt-1.5 text-sm text-danger-text">{fields[key]}</p>;

  return (
    <dialog ref={ref} aria-labelledby={titleId} onClick={lightDismiss} {...({ closedby: 'any' } as Record<string, string>)} className="sheet">
      <form onSubmit={submit} noValidate className="flex flex-col gap-5 px-5 pt-2 pb-[max(1.75rem,env(safe-area-inset-bottom))]">
        <div aria-hidden="true" className="mx-auto h-1.5 w-10 rounded-full bg-muted/45" />
        <div className="flex items-center justify-between">
          <h2 id={titleId} className="display text-2xl tracking-[-0.02em]">New expense</h2>
          <button type="button" aria-label="Close" onClick={(e) => closeSheet(e.currentTarget)} className="-m-2 p-2 text-ink">
            <Icon name="x" size={22} />
          </button>
        </div>

        {error?.message && <Alert>{error.message}</Alert>}

        <div>
          <label htmlFor={nameId} className="mb-2.5 block text-base font-semibold text-ink">What is it?</label>
          <input
            id={nameId}
            value={d.name}
            onChange={(e) => set('name', e.target.value)}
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
            currency={d.currency}
            amount={d.amount}
            onCurrency={(v) => set('currency', v)}
            onAmount={(v) => set('amount', v)}
            amountError={!!fields.amountMinor}
            currencyError={!!fields.currency}
          />
          {message('amountMinor') || message('currency')}
        </div>

        <div className="flex flex-wrap gap-2">
          <label className={pill}>
            <Icon name="repeat" size={17} />
            {OFTEN[d.often].label}
            <Chevron className="text-muted" />
            <select aria-label="How often?" value={d.often} onChange={(e) => set('often', e.target.value as Often)} className="absolute inset-0 cursor-pointer opacity-0">
              {Object.entries(OFTEN).map(([k, o]) => <option key={k} value={k}>{o.label}</option>)}
            </select>
          </label>
          <label className={pill}>
            <Icon name="calendar" size={17} />
            {d.due ? `Due ${dayDate(d.due)}` : 'Due date'}
            <Chevron className="text-muted" />
            <input
              type="date"
              aria-label="Due date"
              value={d.due}
              onChange={(e) => set('due', e.target.value)}
              onClick={(e) => {
                try { e.currentTarget.showPicker(); } catch { /* the input still works by keyboard */ }
              }}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        </div>
        {message('nextDueDate') || message('schedule')}

        <div className="flex gap-2.5">
          <Button type="button" variant="secondary" onClick={moreDetails} className="h-12 flex-1 text-base">More details</Button>
          <Button type="submit" disabled={pending} className="h-12 flex-1 text-base">{pending ? 'Saving…' : 'Add expense'}</Button>
        </div>
      </form>
    </dialog>
  );
}
