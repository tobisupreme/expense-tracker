import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import {
  addDays,
  advance,
  annualEquivalent,
  describeSchedule,
  isCurrency,
  lastOfPayments,
  occurrences,
  parseAmount,
  presetOf,
  PRESETS,
  toDecimalString,
  todayIn,
  type Expense,
  type ExpenseCreate,
  type IntervalUnit,
  type PresetKey,
} from 'shared';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { addExpense, addNamed } from '../outbox';
import { Icon } from '../components/Icon';
import { AmountInput } from '../components/AmountInput';
import { monthName, perText, plural, summarySentence } from '../components/expense-bits';
import { Alert, Button, ChipGroup, Field, Segmented, SelectField } from '../components/ui';
import { dayDate, lastCurrency, money, rememberCurrency, shortDate } from '../format';
import { useExpense, useInvalidateMoney, usePayments, useTaxonomy, type Taxonomy } from '../queries';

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
  /** Recurring: whether it stops, and when: after a number of payments, or on a last due date. */
  ends: 'never' | 'after' | 'on';
  endAfter: string;
  endsOn: string;
  oneOffMode: 'due' | 'paid' | 'none';
  paidOn: string;
  autoRenew: boolean;
  status: Expense['status'];
  notes: string;
};

/** What the quick-add sheet hands over when someone taps "More details". */
export type Draft = Partial<Pick<FormState, 'name' | 'amount' | 'currency' | 'kind' | 'preset' | 'customCount' | 'customUnit' | 'nextDueDate' | 'oneOffMode' | 'paidOn'>>;

/** The "How often?" chips. Quarterly and biannual schedules show as Custom (every 3 / 6 months). */
type Often = 'weekly' | 'monthly' | 'every2' | 'yearly' | 'custom';
const CHIP_PRESETS = new Set<PresetKey>(['weekly', 'monthly', 'yearly']);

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
    preset: preset && CHIP_PRESETS.has(preset) ? preset : 'custom',
    customCount: String(e?.schedule?.count ?? 2),
    customUnit: e?.schedule?.unit ?? 'week',
    nextDueDate: e?.nextDueDate ?? '',
    ends: e?.schedule?.endsOn ? 'on' : 'never',
    endAfter: '3',
    endsOn: e?.schedule?.endsOn ?? '',
    oneOffMode: 'due',
    paidOn: today,
    autoRenew: e?.autoRenew ?? false,
    status: e?.status ?? 'active',
    notes: e?.notes ?? '',
  };
}

function oftenOf(f: FormState): Often {
  if (f.preset !== 'custom') return f.preset as Often;
  return f.customUnit === 'month' && f.customCount === '2' ? 'every2' : 'custom';
}

const DETAIL_FIELDS = new Set(['provider', 'paymentMethodId', 'autoRenew', 'notes']);

function ExpenseForm({ existing }: Readonly<{ existing?: Expense }>) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const invalidate = useInvalidateMoney();
  const today = todayIn(user!.timezone);
  const { state } = useLocation();
  const draft = existing ? undefined : (state as { draft?: Draft } | null)?.draft;
  const [f, setF] = useState(() => ({ ...initial(existing, today), ...draft }));
  const [often, setOften] = useState<Often>(() => oftenOf(f));
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const fields = error?.fields ?? {};
  const categories = useTaxonomy('categories');
  const nameId = useId();
  const amountId = useId();
  // Edit only: the payment history behind the "switching kind" note and a paid one-off's date.
  const history = usePayments({ expenseId: existing?.id }, !!existing);
  const lastPaidOn = history.data?.[0]?.paidOn ?? existing?.settledAt?.slice(0, 10);
  const paidOneOff = existing?.kind === 'one_off' && !!existing.settledAt;

  const schedule = scheduleFrom(f);
  const endsOn = endOf(f, schedule);

  const chooseKind = (kind: FormState['kind']) =>
    // A paid one-off's old due date is spent: turning it into a repeating bill asks for the next one.
    setF((s) => ({ ...s, kind, ...(paidOneOff && kind === 'recurring' && { nextDueDate: '' }) }));

  const chooseOften = (o: Often) => {
    setOften(o);
    setF((s) => ({ ...s, ...OFTEN_FIELDS[o] }));
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const currency = f.currency.trim().toUpperCase();
    const amountMinor = isCurrency(currency) ? parseAmount(f.amount, currency) : null;
    const problems = formProblems(f, currency, amountMinor, endsOn);
    if (problems || !amountMinor) return setError(new ApiError(400, 'Please fix the highlighted fields', problems ?? {}));
    const body = requestBody(f, { amountMinor, currency, schedule: { ...schedule, endsOn }, existing, paidOneOff });

    setPending(true);
    setError(null);
    try {
      let id: string;
      if (existing) {
        id = (await api<Expense>(`/expenses/${existing.id}`, { method: 'PATCH', body })).id;
        await invalidate();
      } else {
        // Queued on the device and shown at once; it syncs in the background, offline or not.
        id = addExpense(user!.id, body as ExpenseCreate);
      }
      rememberCurrency(currency);
      navigate(`/expenses/${id}`);
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(0, 'Network error');
      if (Object.keys(e.fields ?? {}).some((k) => DETAIL_FIELDS.has(k))) setDetailsOpen(true);
      setError(e);
    } finally {
      setPending(false);
    }
  };

  // Live summary
  const currency = f.currency.trim().toUpperCase();
  const amountMinor = isCurrency(currency) ? parseAmount(f.amount, currency) : null;
  const recurring = f.kind === 'recurring';
  const per = recurring ? perText(schedule) : 'once';
  const loggedPaidOn = !existing && !recurring && f.oneOffMode === 'paid' ? f.paidOn : '';
  const { sentence, facts } = summaryOf(f, {
    existing,
    schedule,
    endsOn,
    paidOneOff,
    lastPaidOn,
    loggedPaidOn,
    amountMinor,
    currency,
    categoryName: categories.data?.find((c) => c.id === f.categoryId)?.name,
    today,
    leadDays: user!.leadDays,
  });
  const shownCurrency = isCurrency(currency) ? currency : 'NGN';
  const amountText = money(amountMinor ?? 0, amountMinor ? currency : shownCurrency);
  const text = pageText(existing, !!loggedPaidOn);
  const submitLabel = pending ? 'Saving…' : text.submit;
  const onBlueButton = 'inline-flex w-full items-center justify-center rounded-full bg-on-blue-panel font-bold text-ink transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';


  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-10 [&_fieldset]:min-w-0 [&_fieldset>div]:relative lg:grid-cols-[minmax(0,780px)_minmax(20rem,492px)] lg:justify-between lg:gap-12">
      <div className="flex min-w-0 flex-col gap-9">
        <header>
          <div className="flex items-center justify-between">
            <Link to={text.backTo} className="inline-flex items-center gap-1 text-[15px] font-medium text-ink lg:text-sm lg:text-muted lg:hover:text-ink">
              <Icon name="chevron-left" size={16} />
              {text.back}
            </Link>
            <button type="button" onClick={() => navigate(-1)} aria-label="Cancel" className="-m-2 p-2 text-ink lg:hidden">
              <Icon name="x" size={22} />
            </button>
          </div>
          <h1 className="display mt-5 text-[34px] tracking-[-0.03em] sm:text-[40px] lg:mt-4 lg:text-[48px]">{text.title}</h1>
          <p className="mt-2 text-[15px] text-text sm:text-[17px]">{text.sub}</p>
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
          <AmountInput
            id={amountId}
            currency={f.currency}
            amount={f.amount}
            onCurrency={(v) => set('currency', v)}
            onAmount={(v) => set('amount', v)}
            amountError={!!fields.amountMinor}
            currencyError={!!fields.currency}
          />
        </Question>

        <div>
          <Segmented
            label="Does it repeat?"
            value={f.kind}
            onChange={chooseKind}
            options={[
              { value: 'recurring', label: 'Repeats' },
              { value: 'one_off', label: 'One-off' },
            ]}
          />
          {existing && f.kind !== existing.kind && (
            <KindSwitchNote existing={existing} kind={f.kind} pastPayments={history.data?.length ?? 0} paidOneOff={paidOneOff} />
          )}
        </div>

        {recurring && <HowOften f={f} set={set} fields={fields} often={often} onOften={chooseOften} />}

        <WhenSection f={f} set={set} fields={fields} today={today} existing={existing} paidOneOff={paidOneOff} lastPaidOn={lastPaidOn} scheduleUnit={schedule.unit} />

        {recurring && <EndQuestion f={f} set={set} fields={fields} editing={!!existing} endsOn={endsOn} />}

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
function Question({ label, htmlFor, error, children }: Readonly<{ label: string; htmlFor: string; error?: string; children: ReactNode }>) {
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
}: Readonly<{
  legend: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  presets: { key: string; label: string; date: string }[];
  error?: string;
  hint?: string;
  small?: boolean;
}>) {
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

/** The schedule the "How often?" answer describes. */
function scheduleFrom(f: FormState): { unit: IntervalUnit; count: number } {
  if (f.preset === 'custom') return { unit: f.customUnit, count: Math.max(1, Number(f.customCount) || 1) };
  return { unit: PRESETS[f.preset].unit, count: PRESETS[f.preset].count };
}

type SummaryParts = {
  existing?: Expense;
  schedule: { unit: IntervalUnit; count: number };
  endsOn: string | null;
  paidOneOff: boolean;
  lastPaidOn?: string;
  loggedPaidOn: string;
  amountMinor: number | null;
  currency: string;
  categoryName?: string;
  today: string;
  leadDays: number;
};

/** What the form, and the page around it, say for a new expense or an edit. */
function pageText(existing: Expense | undefined, loggingPaid: boolean) {
  if (existing) {
    return {
      back: existing.name,
      backTo: `/expenses/${existing.id}`,
      title: `Edit ${existing.name}`,
      sub: 'Change what you need. Everything else stays as it is.',
      submit: 'Save changes',
    };
  }
  return {
    back: 'Expenses',
    backTo: '/expenses',
    title: 'Add an expense',
    sub: 'Four quick answers. Everything else is optional.',
    submit: loggingPaid ? 'Log expense' : 'Add expense',
  };
}

/** The summary's sentence: how often it repeats and when, or when it was paid. */
function sentenceFor(f: FormState, { existing, schedule, endsOn, paidOneOff, lastPaidOn, loggedPaidOn, today, leadDays }: SummaryParts) {
  const recurring = f.kind === 'recurring';
  if (paidOneOff && !recurring) return `Paid once, on ${dayDate(lastPaidOn!)}. It won’t send any reminders.`;
  return summarySentence({
    kind: f.kind,
    schedule,
    due: !existing && !recurring && f.oneOffMode !== 'due' ? '' : f.nextDueDate,
    endsOn: recurring ? endsOn : null,
    paidOn: loggedPaidOn,
    status: f.status,
    today,
    leadDays,
  });
}

/** The live summary beside the form: one sentence, and a few facts (yearly cost, payments left, next dates). */
function summaryOf(f: FormState, parts: SummaryParts) {
  const { schedule, endsOn, loggedPaidOn, amountMinor, currency, categoryName } = parts;
  const recurring = f.kind === 'recurring';
  const sentence = sentenceFor(f, parts);
  const preview = recurring && f.nextDueDate ? nextDates(f.nextDueDate, schedule).filter((date) => !endsOn || date <= endsOn) : [];
  const facts = [
    recurring && amountMinor ? ['A year', money(annualEquivalent(amountMinor, schedule.unit, schedule.count), currency)] : null,
    loggedPaidOn ? ['Counts towards', monthName(loggedPaidOn)] : null,
    categoryName ? ['Category', categoryName] : null,
    recurring && endsOn && f.nextDueDate ? ['Payments', paymentsLeft(f.nextDueDate, schedule, endsOn)] : null,
    preview.length ? ['After that', preview.map(shortDate).join(', ')] : null,
  ].filter((fact): fact is string[] => !!fact);
  return { sentence, facts };
}

const paymentsLeft = (next: string, schedule: { unit: IntervalUnit; count: number }, endsOn: string) =>
  `${occurrences(next, { ...anchoredTo(next, schedule), endsOn }, endsOn).length}, the last on ${shortDate(endsOn)}`;

type SetField = <K extends keyof FormState>(key: K, value: FormState[K]) => void;
type FormPart = { f: FormState; set: SetField; fields: Record<string, string> };

/** "When is it due?", or for a new one-off "Has it been paid?", or a paid one-off's date. */
function WhenSection({
  f,
  set,
  fields,
  today,
  existing,
  paidOneOff,
  lastPaidOn,
  scheduleUnit,
}: Readonly<FormPart & { today: string; existing?: Expense; paidOneOff: boolean; lastPaidOn?: string; scheduleUnit: IntervalUnit }>) {
  const recurring = f.kind === 'recurring';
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
      hint={recurring && scheduleUnit === 'month' && f.nextDueDate ? 'Monthly bills repeat on the same day each month. On short months we use the last day.' : undefined}
    />
  );

  if (recurring) return dueQuestion('When is it next due?');
  if (paidOneOff) {
    return (
      <div>
        <p className="text-base font-semibold text-ink sm:text-[17px]">Paid on</p>
        <p className="mt-2 text-[17px] text-ink">{lastPaidOn && dayDate(lastPaidOn)}</p>
        <p className="mt-1 text-sm text-muted">Undo the payment in its history to change this.</p>
      </div>
    );
  }
  if (existing) return dueQuestion('When is it due?');
  return (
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
  );
}

/** Shown when an edit switches between repeating and one-off: what happens to the schedule and history. */
function KindSwitchNote({
  existing,
  kind,
  pastPayments,
  paidOneOff,
}: Readonly<{ existing: Expense; kind: FormState['kind']; pastPayments: number; paidOneOff: boolean }>) {
  return (
    <output className="mt-3 block rounded-2xl bg-blue-soft px-4 py-3 text-[15px] text-blue-text">
      {existing.kind === 'recurring'
        ? `Was ${describeSchedule(existing.schedule!.unit, existing.schedule!.count).toLowerCase()}. Saving as one-off drops the schedule.`
        : 'Saving as repeating turns it back into a bill with a schedule.'}
      {pastPayments ? ` Your ${plural(pastPayments, 'past payment')} stay in its history.` : ''}
      {paidOneOff && kind === 'recurring' ? ' It will be unpaid again: pick when it’s next due.' : ''}
    </output>
  );
}

function HowOften({ f, set, fields, often, onOften }: Readonly<FormPart & { often: Often; onOften: (often: Often) => void }>) {
  return (
    <div>
      <ChipGroup
        legend="How often?"
        value={often}
        onChange={onOften}
        options={[
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly' },
          { value: 'every2', label: 'Every 2 months' },
          { value: 'yearly', label: 'Yearly' },
          { value: 'custom', label: 'Custom', icon: <Icon name="sliders-horizontal" size={16} /> },
        ]}
        error={f.ends === 'never' ? fields.schedule : undefined}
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
  );
}

/** "Does it end?": never, after a number of payments, or on a last due date. */
function EndQuestion({ f, set, fields, editing, endsOn }: Readonly<FormPart & { editing: boolean; endsOn: string | null }>) {
  return (
    <div>
      <ChipGroup
        legend="Does it end?"
        value={f.ends}
        onChange={(v) => set('ends', v)}
        options={[
          { value: 'never', label: 'No, it keeps going' },
          { value: 'after', label: 'After a number of payments' },
          { value: 'on', label: 'On a date' },
        ]}
        error={f.ends === 'never' ? undefined : (fields.endsOn ?? fields.schedule)}
      />
      {f.ends === 'after' && (
        <div className="mt-4 max-w-xs">
          <Field
            label={editing ? 'Payments left, counting the next one' : 'Payments'}
            type="number"
            min={1}
            max={1000}
            value={f.endAfter}
            onChange={(e) => set('endAfter', e.target.value)}
            hint={endsOn ? `The last one is due ${dayDate(endsOn)}.` : 'Counted from when it’s next due.'}
          />
        </div>
      )}
      {f.ends === 'on' && (
        <div className="mt-4 max-w-xs">
          <Field label="Last due date" type="date" min={f.nextDueDate || undefined} value={f.endsOn} onChange={(e) => set('endsOn', e.target.value)} />
        </div>
      )}
    </div>
  );
}

/** The form fields each "How often?" chip sets. */
const OFTEN_FIELDS: Record<Often, Partial<FormState>> = {
  weekly: { preset: 'weekly' },
  monthly: { preset: 'monthly' },
  yearly: { preset: 'yearly' },
  every2: { preset: 'custom', customCount: '2', customUnit: 'month' },
  custom: { preset: 'custom' },
};

/** Field errors the API would give for what's on the form, checked before sending; null when it's fine. */
function formProblems(f: FormState, currency: string, amountMinor: number | null, endsOn: string | null): Record<string, string> | null {
  if (!amountMinor) return isCurrency(currency) ? { amountMinor: 'Enter a valid amount' } : { currency: 'Unknown currency code' };
  if (f.kind === 'recurring' && f.ends !== 'never' && !endsOn) {
    return { endsOn: f.ends === 'after' ? 'Pick when it’s next due first: payments count from then' : 'Pick the last date it’s due' };
  }
  return null;
}

type BodyParts = {
  amountMinor: number;
  currency: string;
  schedule: { unit: IntervalUnit; count: number; endsOn: string | null };
  existing?: Expense;
  /** A one-off that's already been paid: its due date is spent, so an edit doesn't send one. */
  paidOneOff: boolean;
};

/** What the form sends: a PATCH of the changed shape for an edit, or a full create. */
function requestBody(f: FormState, { amountMinor, currency, schedule, existing, paidOneOff }: BodyParts) {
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
  if (existing) {
    return {
      ...common,
      ...(f.kind !== existing.kind && { kind: f.kind }),
      ...(f.kind === 'recurring' && { schedule }),
      ...(!(paidOneOff && f.kind === 'one_off') && { nextDueDate: f.nextDueDate || null }),
    };
  }
  if (f.kind === 'recurring') return { ...common, kind: 'recurring', schedule, nextDueDate: f.nextDueDate || null };
  const when = f.oneOffMode === 'paid' ? { paidOn: f.paidOn } : { nextDueDate: (f.oneOffMode === 'due' && f.nextDueDate) || null };
  return { ...common, kind: 'one_off', ...when };
}

/** Month and year steps keep to the first date's day (31 Jan → 28 Feb → 31 Mar), as the API anchors them. */
const anchoredTo = (start: string, s: { unit: IntervalUnit; count: number }) => ({ ...s, anchorDay: Number(start.slice(8, 10)) });

/** The last date it can fall due, as the form's "Does it end?" answer sets it; null: no end (or not enough to work it out). */
function endOf(f: FormState, s: { unit: IntervalUnit; count: number }): string | null {
  if (f.kind !== 'recurring') return null;
  if (f.ends === 'on') return f.endsOn || null;
  if (f.ends === 'after' && f.nextDueDate) return lastOfPayments(f.nextDueDate, anchoredTo(f.nextDueDate, s), Math.max(1, Math.round(Number(f.endAfter)) || 1));
  return null;
}

function nextDates(start: string, s: { unit: IntervalUnit; count: number }) {
  const anchor = { ...s, anchorDay: Number(start.slice(8, 10)) };
  const dates: string[] = [];
  let date = start;
  for (let step = 0; step < 3; step++) {
    date = advance(date, anchor);
    dates.push(date);
  }
  return dates;
}

const utc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const firstOfNextMonth = (iso: string) => {
  const [y, m] = iso.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
};

/** Single-choice chips over a taxonomy, with "None" and "New …" that creates an item inline.
 * ponytail: window.prompt for the name; swap for an inline input if it feels too bare. */
function TaxonomyChips({ kind, legend, value, onChange, error, small = false }: Readonly<{ kind: Taxonomy; legend: string; value: string; onChange: (v: string) => void; error?: string; small?: boolean }>) {
  const items = useTaxonomy(kind);
  const { user } = useAuth();
  // Queued on the device (outbox.ts) and picked at once, offline or not.
  const create = () => {
    const name = window.prompt(`New ${legend.toLowerCase()}`)?.trim();
    if (!name) return;
    try {
      onChange(addNamed(user!.id, kind, name, items.data).id);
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
