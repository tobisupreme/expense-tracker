import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  addDays,
  advance,
  annualEquivalent,
  isCurrency,
  parseAmount,
  presetOf,
  PRESETS,
  toDecimalString,
  todayIn,
  type Expense,
  type IntervalUnit,
  type PresetKey,
} from 'shared';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { Icon } from '../components/Icon';
import { Alert, Button, ChipGroup, Chevron, Field, SelectField } from '../components/ui';
import { COMMON_CURRENCIES, lastCurrency, money, rememberCurrency, shortDate } from '../format';
import { useExpense, useInvalidateMoney, useTaxonomy, type Taxonomy } from '../queries';

export function ExpenseFormPage() {
  const { id } = useParams();
  const existing = useExpense(id);
  if (id && existing.isPending) return <p className="text-muted">Loading…</p>;
  return <ExpenseForm existing={existing.data} />;
}

type FormState = {
  kind: 'recurring' | 'one_off';
  name: string;
  provider: string;
  amount: string;
  currency: string;
  categoryId: string;
  paymentMethodId: string;
  preset: PresetKey | 'custom';
  customCount: string;
  customUnit: IntervalUnit;
  nextDueDate: string;
  oneOffMode: 'due' | 'paid' | 'none';
  paidOn: string;
  autoRenew: boolean;
  status: Expense['status'];
  notes: string;
};

/** The "How often?" chips. Quarterly and biannual schedules show as Custom (every 3 / 6 months). */
type Often = 'one_off' | 'weekly' | 'monthly' | 'every2' | 'yearly' | 'custom';
const CHIP_PRESETS: PresetKey[] = ['weekly', 'monthly', 'yearly'];

function initial(e: Expense | undefined, today: string): FormState {
  const preset = e?.schedule ? presetOf(e.schedule.unit, e.schedule.count) : 'monthly';
  return {
    kind: e?.kind ?? 'recurring',
    name: e?.name ?? '',
    provider: e?.provider ?? '',
    amount: e ? toDecimalString(e.amountMinor, e.currency) : '',
    currency: e?.currency ?? lastCurrency(),
    categoryId: e?.category?.id ?? '',
    paymentMethodId: e?.paymentMethod?.id ?? '',
    preset: preset && CHIP_PRESETS.includes(preset) ? preset : 'custom',
    customCount: String(e?.schedule?.count ?? 2),
    customUnit: e?.schedule?.unit ?? 'week',
    nextDueDate: e?.nextDueDate ?? '',
    oneOffMode: 'due',
    paidOn: today,
    autoRenew: e?.autoRenew ?? false,
    status: e?.status ?? 'active',
    notes: e?.notes ?? '',
  };
}

function oftenOf(f: FormState): Often {
  if (f.kind === 'one_off') return 'one_off';
  if (f.preset !== 'custom') return f.preset as Often;
  return f.customUnit === 'month' && f.customCount === '2' ? 'every2' : 'custom';
}

const DETAIL_FIELDS = ['provider', 'paymentMethodId', 'autoRenew', 'notes'];

function ExpenseForm({ existing }: { existing?: Expense }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const invalidate = useInvalidateMoney();
  const today = todayIn(user!.timezone);
  const [f, setF] = useState(() => initial(existing, today));
  const [often, setOften] = useState<Often>(() => oftenOf(f));
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const fields = error?.fields ?? {};
  const categories = useTaxonomy('categories');
  const nameId = useId();
  const amountId = useId();

  const schedule =
    f.preset === 'custom'
      ? { unit: f.customUnit, count: Math.max(1, Number(f.customCount) || 1) }
      : { unit: PRESETS[f.preset].unit, count: PRESETS[f.preset].count };
  const preview = f.kind === 'recurring' && f.nextDueDate ? nextDates(f.nextDueDate, schedule) : [];

  const chooseOften = (o: Often) => {
    setOften(o);
    if (o === 'one_off') return set('kind', 'one_off');
    setF((s) => ({
      ...s,
      kind: 'recurring',
      ...(o === 'every2' ? { preset: 'custom', customCount: '2', customUnit: 'month' } : o === 'custom' ? { preset: 'custom' } : { preset: o }),
    }));
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const currency = f.currency.trim().toUpperCase();
    const amountMinor = isCurrency(currency) ? parseAmount(f.amount, currency) : null;
    if (!amountMinor) {
      return setError(new ApiError(400, 'Please fix the highlighted fields', isCurrency(currency) ? { amountMinor: 'Enter a valid amount' } : { currency: 'Unknown currency code' }));
    }
    const common = {
      name: f.name,
      provider: f.provider || null,
      amountMinor,
      currency,
      categoryId: f.categoryId || null,
      paymentMethodId: f.paymentMethodId || null,
      autoRenew: f.autoRenew,
      status: f.status,
      notes: f.notes || null,
    };
    const body = existing
      ? { ...common, nextDueDate: f.nextDueDate || null, ...(existing.kind === 'recurring' && { schedule }) }
      : f.kind === 'recurring'
        ? { ...common, kind: 'recurring', schedule, nextDueDate: f.nextDueDate || null }
        : {
            ...common,
            kind: 'one_off',
            ...(f.oneOffMode === 'paid' ? { paidOn: f.paidOn } : { nextDueDate: (f.oneOffMode === 'due' && f.nextDueDate) || null }),
          };

    setPending(true);
    setError(null);
    try {
      const saved = await api<Expense>(existing ? `/expenses/${existing.id}` : '/expenses', {
        method: existing ? 'PATCH' : 'POST',
        body,
      });
      rememberCurrency(currency);
      await invalidate();
      navigate(`/expenses/${saved.id}`);
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(0, 'Network error');
      if (Object.keys(e.fields ?? {}).some((k) => DETAIL_FIELDS.includes(k))) setDetailsOpen(true);
      setError(e);
    } finally {
      setPending(false);
    }
  };

  // Live summary
  const currency = f.currency.trim().toUpperCase();
  const amountMinor = isCurrency(currency) ? parseAmount(f.amount, currency) : null;
  const recurring = f.kind === 'recurring';
  const per = recurring ? (schedule.count === 1 ? `a ${schedule.unit}` : `every ${schedule.count} ${schedule.unit}s`) : null;
  const remind = (due: string) => {
    if (f.status !== 'active') return `It’s ${f.status}, so no reminders.`;
    if (due < today) return 'That date has passed, so it will show as overdue until you mark it paid.';
    const r = addDays(due, -user!.leadDays);
    return r <= today ? 'We’ll remind you today.' : `We’ll remind you on ${dayDate(r)}.`;
  };
  const sentence = recurring
    ? f.nextDueDate
      ? `Repeats ${schedule.count === 1 ? `every ${schedule.unit}` : per} from ${dayDate(f.nextDueDate)}. ${remind(f.nextDueDate)}`
      : `Repeats ${schedule.count === 1 ? `every ${schedule.unit}` : per}. No reminders until it has a due date.`
    : !existing && f.oneOffMode === 'paid'
      ? `Logged as paid ${f.paidOn === today ? 'today' : `on ${dayDate(f.paidOn)}`}. It counts towards ${monthName(f.paidOn)}’s spending and won’t send any reminders.`
      : (existing || f.oneOffMode === 'due') && f.nextDueDate
        ? `Due on ${dayDate(f.nextDueDate)}. ${remind(f.nextDueDate)}`
        : 'No due date yet, so no reminders until it has one.';
  const amountText = amountMinor ? money(amountMinor, currency) : money(0, isCurrency(currency) ? currency : 'NGN');
  const categoryName = categories.data?.find((c) => c.id === f.categoryId)?.name;
  const facts = [
    recurring && amountMinor ? ['A year', money(annualEquivalent(amountMinor, schedule.unit, schedule.count), currency)] : null,
    categoryName ? ['Category', categoryName] : null,
    preview.length ? ['After that', preview.map(shortDate).join(', ')] : null,
  ].filter((x): x is string[] => !!x);
  const submitLabel = pending ? 'Saving…' : existing ? 'Save changes' : 'Add expense';
  const onBlueButton = 'inline-flex w-full items-center justify-center rounded-full bg-on-blue-panel font-bold text-ink transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';
  const backTo = existing ? `/expenses/${existing.id}` : '/expenses';

  const dueQuestion = (legend: string, small = false) => (
    <DateQuestion
      small={small}
      legend={legend}
      label="Due date"
      value={f.nextDueDate}
      onChange={(v) => set('nextDueDate', v)}
      error={fields.nextDueDate}
      presets={[
        { key: 'today', label: 'Today', date: today },
        { key: 'tomorrow', label: 'Tomorrow', date: addDays(today, 1) },
        { key: 'first', label: '1st of next month', date: firstOfNextMonth(today) },
        ...(recurring || existing ? [{ key: 'none', label: 'Not sure yet', date: '' }] : []),
      ]}
      hint={recurring && schedule.unit === 'month' && f.nextDueDate ? 'Monthly bills repeat on the same day each month. On short months we use the last day.' : undefined}
    />
  );

  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-10 [&_fieldset]:min-w-0 [&_fieldset>div]:relative lg:grid-cols-[minmax(0,780px)_minmax(20rem,492px)] lg:justify-between lg:gap-12">
      <div className="flex min-w-0 flex-col gap-9">
        <header>
          <div className="flex items-center justify-between">
            <Link to={backTo} className="inline-flex items-center gap-1 text-[15px] font-medium text-ink lg:text-sm lg:text-muted lg:hover:text-ink">
              <Icon name="chevron-left" size={16} />
              {existing ? existing.name : 'Expenses'}
            </Link>
            <button type="button" onClick={() => navigate(-1)} aria-label="Cancel" className="-m-2 p-2 text-ink lg:hidden">
              <Icon name="x" size={22} />
            </button>
          </div>
          <h1 className="display mt-5 text-[34px] tracking-[-0.03em] sm:text-[40px] lg:mt-4 lg:text-[48px]">{existing ? `Edit ${existing.name}` : 'Add an expense'}</h1>
          <p className="mt-2 text-[15px] text-text sm:text-[17px]">{existing ? 'Change what you need. Everything else stays as it is.' : 'Four quick answers. Everything else is optional.'}</p>
        </header>

        {error && <Alert>{error.message}</Alert>}

        <Question label="What is it?" htmlFor={nameId} error={fields.name}>
          <input
            id={nameId}
            required
            value={f.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="Rent"
            aria-invalid={!!fields.name}
            aria-describedby={`${nameId}-msg`}
            className="block h-13 w-full rounded-[14px] border border-line bg-raised px-4 text-[17px] font-medium text-ink placeholder:text-muted aria-invalid:border-danger sm:h-15 sm:text-[20px]"
          />
        </Question>

        <Question label="How much?" htmlFor={amountId} error={fields.amountMinor ?? fields.currency}>
          <div className={`flex h-16 items-center gap-3 rounded-[14px] border bg-raised px-3 sm:h-[76px] sm:px-4 ${fields.amountMinor || fields.currency ? 'border-danger' : 'border-line'}`}>
            <label className="relative flex h-9 shrink-0 items-center gap-1 rounded-[10px] bg-canvas pr-2 pl-2.5 text-[14px] font-semibold text-ink sm:h-[38px] sm:text-[15px]">
              {currencySymbol(currency) && <span aria-hidden="true">{currencySymbol(currency)}</span>}
              <input
                aria-label="Currency"
                list="currencies"
                value={f.currency}
                onChange={(e) => set('currency', e.target.value.toUpperCase())}
                maxLength={3}
                aria-invalid={!!fields.currency}
                className="w-[3.9em] bg-transparent uppercase"
              />
              <Chevron className="pointer-events-none text-muted" />
            </label>
            <datalist id="currencies">{COMMON_CURRENCIES.map((c) => <option key={c} value={c} />)}</datalist>
            <input
              id={amountId}
              inputMode="decimal"
              required
              value={f.amount}
              onChange={(e) => set('amount', e.target.value)}
              placeholder="0.00"
              aria-invalid={!!fields.amountMinor}
              aria-describedby={`${amountId}-msg`}
              className="display h-full min-w-0 flex-1 bg-transparent text-[32px] tracking-[-0.02em] text-ink placeholder:text-muted sm:text-[40px]"
            />
          </div>
        </Question>

        {(!existing || existing.kind === 'recurring') && (
          <div>
            <ChipGroup
              legend="How often?"
              value={often}
              onChange={chooseOften}
              options={[
                ...(existing ? [] : [{ value: 'one_off' as Often, label: 'One-off' }]),
                { value: 'weekly', label: 'Weekly' },
                { value: 'monthly', label: 'Monthly' },
                { value: 'every2', label: 'Every 2 months' },
                { value: 'yearly', label: 'Yearly' },
                { value: 'custom', label: 'Custom', icon: <Icon name="sliders-horizontal" size={16} /> },
              ]}
              error={fields.schedule}
            />
            {often === 'custom' && (
              <div className="mt-4 flex max-w-sm items-end gap-2">
                <Field label="Every" type="number" min={1} max={1000} value={f.customCount} onChange={(e) => set('customCount', e.target.value)} />
                <SelectField label="Unit" value={f.customUnit} onChange={(e) => set('customUnit', e.target.value as IntervalUnit)}>
                  <option value="day">days</option>
                  <option value="week">weeks</option>
                  <option value="month">months</option>
                  <option value="year">years</option>
                </SelectField>
              </div>
            )}
          </div>
        )}

        {recurring ? (
          dueQuestion('When is it next due?')
        ) : existing ? (
          dueQuestion('When is it due?')
        ) : (
          <div>
            <ChipGroup
              legend="Has it been paid?"
              value={f.oneOffMode}
              onChange={(v) => set('oneOffMode', v)}
              options={[
                { value: 'due', label: 'Not yet, it’s due on a date' },
                { value: 'paid', label: 'Already paid' },
                { value: 'none', label: 'Not sure when yet' },
              ]}
            />
            <div className="mt-4">
              {f.oneOffMode === 'due' && dueQuestion('Due on', true)}
              {f.oneOffMode === 'paid' && (
                <DateQuestion
                  small
                  legend="Paid on"
                  label="Paid on"
                  value={f.paidOn}
                  onChange={(v) => set('paidOn', v)}
                  error={fields.paidOn}
                  presets={[
                    { key: 'today', label: 'Today', date: today },
                    { key: 'yesterday', label: 'Yesterday', date: addDays(today, -1) },
                  ]}
                />
              )}
            </div>
          </div>
        )}

        <TaxonomyChips kind="categories" legend="Category" value={f.categoryId} onChange={(v) => set('categoryId', v)} error={fields.categoryId} />

        {existing && (
          <ChipGroup
            legend="Status"
            hint="Paused: no reminders, schedule kept. Cancelled: archived."
            value={f.status}
            onChange={(v) => set('status', v)}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'paused', label: 'Paused' },
              { value: 'cancelled', label: 'Cancelled' },
            ]}
            error={fields.status}
          />
        )}

        <details open={detailsOpen} onToggle={(e) => setDetailsOpen(e.currentTarget.open)} className="group border-t border-line">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block text-base font-semibold text-ink sm:text-[17px]">Add details</span>
              <span className="mt-1 block text-[13px] text-muted group-open:hidden sm:text-sm">
                {recurring ? 'Provider, payment method, auto-renew and notes' : 'Provider, payment method and notes'}
              </span>
            </span>
            <Icon name="chevron-down" className="shrink-0 text-ink transition group-open:rotate-180" />
          </summary>
          <div className="flex flex-col gap-7 pt-2 pb-2">
            <Field label="Provider" value={f.provider} onChange={(e) => set('provider', e.target.value)} error={fields.provider} placeholder="Landlord, Netflix, …" />
            <TaxonomyChips kind="payment-methods" legend="Payment method" value={f.paymentMethodId} onChange={(v) => set('paymentMethodId', v)} error={fields.paymentMethodId} small />
            {recurring && (
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  role="switch"
                  {...({ switch: '' } as Record<string, string>)}
                  className="mt-1 size-4"
                  checked={f.autoRenew}
                  onChange={(e) => set('autoRenew', e.target.checked)}
                />
                <span>
                  <span className="block text-[15px] font-semibold text-ink">Auto-renews</span>
                  <span className="mt-0.5 block text-[13px] text-muted">For your records only. You’ll still mark each payment as paid.</span>
                </span>
              </label>
            )}
            <Field label="Notes" value={f.notes} onChange={(e) => set('notes', e.target.value)} error={fields.notes} />
          </div>
        </details>

        {/* Room for the fixed summary bar on small screens. */}
        <div aria-hidden="true" className="h-36 lg:hidden" />
      </div>

      {/* Desktop: sticky summary column */}
      <aside className="hidden self-start lg:sticky lg:top-8 lg:block">
        <div className="rounded-[28px] bg-blue p-8 text-on-blue">
          <p className="truncate font-semibold text-on-blue-muted">{f.name || 'New expense'}</p>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2.5">
            <span className="display text-[44px] tracking-[-0.03em] break-all xl:text-[56px]">{amountText}</span>
            {per && <span className="text-[17px] text-on-blue-muted">{per}</span>}
          </p>
          <p className="mt-6 text-lg" aria-live="polite">{sentence}</p>
          {facts.length > 0 && (
            <dl className="mt-6">
              {facts.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-t border-on-blue-line py-2.5 text-[15px]">
                  <dt className="text-on-blue-muted">{k}</dt>
                  <dd className="text-right font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="mt-8 grid gap-1.5">
            <button type="submit" disabled={pending} className={`${onBlueButton} h-13 text-[17px]`}>{submitLabel}</button>
            <button type="button" onClick={() => navigate(-1)} className="h-11 rounded-full font-semibold hover:bg-on-blue-line/30">Cancel</button>
          </div>
        </div>
      </aside>

      {/* Tablet and mobile: summary bar fixed to the bottom */}
      <div className="fixed inset-x-0 bottom-0 z-30 rounded-t-3xl bg-blue px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-on-blue sm:px-8 lg:hidden">
        <div className="mx-auto max-w-3xl sm:flex sm:items-center sm:gap-6">
          <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate text-[15px] font-semibold text-on-blue-muted">{f.name || 'New expense'}</p>
            <p className="shrink-0">
              <span className="display text-[26px] tracking-[-0.02em]">{amountText}</span>
              {per && <span className="ml-1.5 text-sm text-on-blue-muted">{per}</span>}
            </p>
          </div>
          <p className="mt-1.5 text-[15px] leading-snug">{sentence}</p>
          </div>
          <button type="submit" disabled={pending} className={`${onBlueButton} mt-4 h-12 shrink-0 text-base sm:mt-0 sm:w-auto sm:px-7`}>{submitLabel}</button>
        </div>
      </div>
    </form>
  );
}

/** A question with a visible label for one input and its error under it. */
function Question({ label, htmlFor, error, children }: { label: string; htmlFor: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-2.5 block text-base font-semibold text-ink sm:text-[17px]">{label}</label>
      {children}
      {error && <p id={`${htmlFor}-msg`} className="mt-1.5 text-sm text-danger-text">{error}</p>}
    </div>
  );
}

/** Date chips (Today, Tomorrow…) plus "Pick a date", which reveals a date input. */
function DateQuestion({
  legend,
  label,
  value,
  onChange,
  presets,
  error,
  hint,
  small = false,
}: {
  legend: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  presets: { key: string; label: string; date: string }[];
  error?: string;
  hint?: string;
  small?: boolean;
}) {
  const matched = presets.find((p) => p.date === value);
  const [picking, setPicking] = useState(!matched);
  const chip = picking || !matched ? 'pick' : matched.key;
  return (
    <div className={small ? '[&_legend]:text-sm [&_legend]:text-text' : ''}>
      <ChipGroup
        legend={legend}
        value={chip}
        onChange={(k) => {
          if (k === 'pick') return setPicking(true);
          setPicking(false);
          onChange(presets.find((p) => p.key === k)!.date);
        }}
        options={[
          ...presets.map((p) => ({ value: p.key, label: p.label })),
          { value: 'pick', label: chip === 'pick' && value ? dayDate(value) : 'Pick a date', icon: <Icon name="calendar" size={16} /> },
        ]}
        error={chip === 'pick' ? undefined : error}
      />
      {chip === 'pick' && (
        <div className="mt-3 max-w-xs">
          <Field label={label} type="date" value={value} onChange={(e) => onChange(e.target.value)} error={error} />
        </div>
      )}
      {hint && <p className="mt-2.5 text-sm text-muted">{hint}</p>}
    </div>
  );
}

function nextDates(start: string, s: { unit: IntervalUnit; count: number }) {
  const anchor = { ...s, anchorDay: Number(start.slice(8, 10)) };
  const out: string[] = [];
  let d = start;
  for (let i = 0; i < 3; i++) out.push((d = advance(d, anchor)));
  return out;
}

const utc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
/** "2026-12-03" → "Thu 3 Dec" */
const dayDate = (iso: string) => utc(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthName = (iso: string) => utc(iso).toLocaleDateString(undefined, { month: 'long', timeZone: 'UTC' });
const firstOfNextMonth = (iso: string) => {
  const [y, m] = iso.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
};
function currencySymbol(code: string) {
  if (!isCurrency(code)) return '';
  const sym = new Intl.NumberFormat(undefined, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value;
  return sym && sym !== code ? sym : '';
}

/** Single-choice chips over a taxonomy, with "None" and "New …" that creates an item inline.
 * ponytail: window.prompt for the name; swap for an inline input if it feels too bare. */
function TaxonomyChips({ kind, legend, value, onChange, error, small = false }: { kind: Taxonomy; legend: string; value: string; onChange: (v: string) => void; error?: string; small?: boolean }) {
  const items = useTaxonomy(kind);
  const invalidate = useInvalidateMoney();
  const create = async () => {
    const name = window.prompt(`New ${legend.toLowerCase()}`)?.trim();
    if (!name) return;
    try {
      const created = await api<{ id: string }>(`/${kind}`, { body: { name } });
      await items.refetch();
      await invalidate();
      onChange(created.id);
    } catch (err) {
      window.alert((err as ApiError).fields.name ?? (err as ApiError).message);
    }
  };
  return (
    <div className={small ? '[&_legend]:text-sm' : ''}>
      <ChipGroup
        legend={legend}
        hint={small ? undefined : 'Optional'}
        scroll
        value={value}
        onChange={onChange}
        options={[{ value: '', label: 'None' }, ...(items.data ?? []).map((c) => ({ value: c.id, label: c.name }))]}
        error={error}
      />
      <Button type="button" variant="ghost" size="sm" onClick={create} className="mt-2 -ml-3.5">
        <Icon name="plus" size={16} />
        New {legend.toLowerCase()}
      </Button>
    </div>
  );
}
