import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  advance,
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
import { Alert, Button, Card, Field, SelectField } from '../components/ui';
import { COMMON_CURRENCIES, lastCurrency, rememberCurrency, shortDate } from '../format';
import { useExpense, useInvalidateMoney, useTaxonomy, type Taxonomy } from '../queries';

export function ExpenseFormPage() {
  const { id } = useParams();
  const existing = useExpense(id);
  if (id && existing.isPending) return <p className="text-stone-500">Loading…</p>;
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
  oneOffMode: 'due' | 'paid';
  paidOn: string;
  autoRenew: boolean;
  status: Expense['status'];
  notes: string;
};

function initial(e: Expense | undefined, today: string): FormState {
  const preset = e?.schedule ? (presetOf(e.schedule.unit, e.schedule.count) ?? 'custom') : 'monthly';
  return {
    kind: e?.kind ?? 'recurring',
    name: e?.name ?? '',
    provider: e?.provider ?? '',
    amount: e ? toDecimalString(e.amountMinor, e.currency) : '',
    currency: e?.currency ?? lastCurrency(),
    categoryId: e?.category?.id ?? '',
    paymentMethodId: e?.paymentMethod?.id ?? '',
    preset,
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

function ExpenseForm({ existing }: { existing?: Expense }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const invalidate = useInvalidateMoney();
  const [f, setF] = useState(() => initial(existing, todayIn(user!.timezone)));
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const fields = error?.fields ?? {};

  const schedule =
    f.preset === 'custom'
      ? { unit: f.customUnit, count: Math.max(1, Number(f.customCount) || 1) }
      : { unit: PRESETS[f.preset].unit, count: PRESETS[f.preset].count };
  const preview = f.kind === 'recurring' && f.nextDueDate ? nextDates(f.nextDueDate, schedule) : [];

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
        : { ...common, kind: 'one_off', ...(f.oneOffMode === 'paid' ? { paidOn: f.paidOn } : { nextDueDate: f.nextDueDate || null }) };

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
      setError(err instanceof ApiError ? err : new ApiError(0, 'Network error'));
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <h1 className="text-2xl font-semibold">{existing ? `Edit ${existing.name}` : 'Add expense'}</h1>
      {error && <Alert>{error.message}</Alert>}

      {!existing && (
        <fieldset className="inline-flex rounded-md border border-stone-300 bg-white p-0.5" aria-label="Kind">
          {(['recurring', 'one_off'] as const).map((k) => (
            <label key={k} className={`cursor-pointer rounded px-4 py-1.5 text-sm ${f.kind === k ? 'bg-brand-700 text-white' : 'text-stone-700'}`}>
              <input type="radio" name="kind" value={k} checked={f.kind === k} onChange={() => set('kind', k)} className="sr-only" />
              {k === 'recurring' ? 'Recurring' : 'One-off'}
            </label>
          ))}
        </fieldset>
      )}

      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required value={f.name} onChange={(e) => set('name', e.target.value)} error={fields.name} placeholder="Rent" />
          <Field label="Provider (optional)" value={f.provider} onChange={(e) => set('provider', e.target.value)} placeholder="Landlord, Netflix, …" />
          <Field label="Amount" inputMode="decimal" required value={f.amount} onChange={(e) => set('amount', e.target.value)} error={fields.amountMinor} placeholder="120,000.00" />
          <div>
            <Field label="Currency" list="currencies" value={f.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} error={fields.currency} maxLength={3} />
            <datalist id="currencies">{COMMON_CURRENCIES.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
          <TaxonomySelect kind="categories" label="Category" value={f.categoryId} onChange={(v) => set('categoryId', v)} error={fields.categoryId} />
          <TaxonomySelect kind="payment-methods" label="Payment method" value={f.paymentMethodId} onChange={(v) => set('paymentMethodId', v)} error={fields.paymentMethodId} />
        </div>
      </Card>

      <Card title="When">
        {(existing?.kind ?? f.kind) === 'recurring' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Repeats" value={f.preset} onChange={(e) => set('preset', e.target.value as FormState['preset'])}>
              {Object.entries(PRESETS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
              <option value="custom">Custom…</option>
            </SelectField>
            {f.preset === 'custom' ? (
              <div className="flex items-end gap-2">
                <Field label="Every" type="number" min={1} max={1000} value={f.customCount} onChange={(e) => set('customCount', e.target.value)} />
                <SelectField label="Unit" value={f.customUnit} onChange={(e) => set('customUnit', e.target.value as IntervalUnit)}>
                  <option value="day">days</option>
                  <option value="week">weeks</option>
                  <option value="month">months</option>
                  <option value="year">years</option>
                </SelectField>
              </div>
            ) : <div />}
            <Field
              label="Next due date"
              type="date"
              value={f.nextDueDate}
              onChange={(e) => set('nextDueDate', e.target.value)}
              error={fields.nextDueDate}
              hint={preview.length ? `Then: ${preview.map(shortDate).join(', ')}` : 'Leave empty if you don’t know yet ("Needs a date")'}
            />
            <label className="flex items-center gap-2 self-center text-sm">
              <input type="checkbox" className="size-4 accent-brand-700" checked={f.autoRenew} onChange={(e) => set('autoRenew', e.target.checked)} />
              Auto-renews (informational; you still mark it paid)
            </label>
          </div>
        ) : existing ? (
          <Field label="Due date" type="date" value={f.nextDueDate} onChange={(e) => set('nextDueDate', e.target.value)} />
        ) : (
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="oneOffMode" checked={f.oneOffMode === 'due'} onChange={() => set('oneOffMode', 'due')} className="accent-brand-700" />
              It’s a bill due on…
            </label>
            {f.oneOffMode === 'due' && <div className="ml-6 max-w-xs"><Field label="Due date" type="date" value={f.nextDueDate} onChange={(e) => set('nextDueDate', e.target.value)} /></div>}
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="oneOffMode" checked={f.oneOffMode === 'paid'} onChange={() => set('oneOffMode', 'paid')} className="accent-brand-700" />
              I already paid it on…
            </label>
            {f.oneOffMode === 'paid' && <div className="ml-6 max-w-xs"><Field label="Paid on" type="date" value={f.paidOn} onChange={(e) => set('paidOn', e.target.value)} error={fields.paidOn} /></div>}
          </div>
        )}
      </Card>

      <Card>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Status" value={f.status} onChange={(e) => set('status', e.target.value as Expense['status'])} hint="Paused: no reminders, schedule kept. Cancelled: archived.">
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="cancelled">Cancelled</option>
          </SelectField>
          <Field label="Notes (optional)" value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </div>
      </Card>

      <div className="flex gap-3">
        <Button type="submit" disabled={pending}>{pending ? 'Saving…' : existing ? 'Save changes' : 'Add expense'}</Button>
        <Button type="button" variant="secondary" onClick={() => navigate(-1)}>Cancel</Button>
      </div>
    </form>
  );
}

function nextDates(start: string, s: { unit: IntervalUnit; count: number }) {
  const anchor = { ...s, anchorDay: Number(start.slice(8, 10)) };
  const out: string[] = [];
  let d = start;
  for (let i = 0; i < 3; i++) out.push((d = advance(d, anchor)));
  return out;
}

/** Select plus "+ Add new…" that creates the item inline.
 * ponytail: window.prompt for the name; swap for an inline input if it feels too bare. */
function TaxonomySelect({ kind, label, value, onChange, error }: { kind: Taxonomy; label: string; value: string; onChange: (v: string) => void; error?: string }) {
  const items = useTaxonomy(kind);
  const invalidate = useInvalidateMoney();
  return (
    <SelectField
      label={label}
      value={value}
      error={error}
      onChange={async (e) => {
        if (e.target.value !== '__new') return onChange(e.target.value);
        const name = window.prompt(`New ${label.toLowerCase()}`)?.trim();
        if (!name) return;
        try {
          const created = await api<{ id: string }>(`/${kind}`, { body: { name } });
          await items.refetch();
          await invalidate();
          onChange(created.id);
        } catch (err) {
          window.alert((err as ApiError).fields.name ?? (err as ApiError).message);
        }
      }}
    >
      <option value="">None</option>
      {items.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      <option value="__new">+ Add new…</option>
    </SelectField>
  );
}
