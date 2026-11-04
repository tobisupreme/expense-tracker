import { Link, useSearchParams } from 'react-router';
import { DueText, scheduleLabel, StatusBadge } from '../components/expense-bits';
import { buttonClass, Card, Field, SelectField } from '../components/ui';
import { money } from '../format';
import { useExpenses, useTaxonomy } from '../queries';

export function Expenses() {
  const [params, setParams] = useSearchParams();
  const filters = {
    status: params.get('status') ?? undefined,
    kind: params.get('kind') ?? undefined,
    categoryId: params.get('categoryId') ?? undefined,
    q: params.get('q') ?? undefined,
    sort: params.get('sort') ?? undefined,
    order: params.get('order') ?? undefined,
  };
  const expenses = useExpenses(filters);
  const categories = useTaxonomy('categories');
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Expenses</h1>
        <Link to="/expenses/new" className={buttonClass()}>Add expense</Link>
      </div>

      <Card>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Search" placeholder="Name or provider" value={filters.q ?? ''} onChange={(e) => set('q', e.target.value)} />
          <SelectField label="Status" value={filters.status ?? ''} onChange={(e) => set('status', e.target.value)}>
            <option value="">Any</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="cancelled">Cancelled</option>
          </SelectField>
          <SelectField label="Kind" value={filters.kind ?? ''} onChange={(e) => set('kind', e.target.value)}>
            <option value="">Any</option>
            <option value="recurring">Recurring</option>
            <option value="one_off">One-off</option>
          </SelectField>
          <SelectField label="Category" value={filters.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value)}>
            <option value="">Any</option>
            {categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </SelectField>
          <SelectField
            label="Sort"
            value={`${filters.sort ?? 'nextDueDate'}:${filters.order ?? 'asc'}`}
            onChange={(e) => {
              const [sort, order] = e.target.value.split(':');
              const next = new URLSearchParams(params);
              next.set('sort', sort);
              next.set('order', order);
              setParams(next, { replace: true });
            }}
          >
            <option value="nextDueDate:asc">Due date (soonest)</option>
            <option value="amount:desc">Amount (highest)</option>
            <option value="amount:asc">Amount (lowest)</option>
            <option value="name:asc">Name (A–Z)</option>
          </SelectField>
        </div>
      </Card>

      {expenses.isPending ? (
        <p className="text-stone-500">Loading…</p>
      ) : !expenses.data?.length ? (
        <Card>
          <p className="text-sm text-stone-600">
            No expenses {Object.values(filters).some(Boolean) ? 'match these filters' : 'yet'}.{' '}
            <Link to="/expenses/new" className="text-brand-700 underline">Add one</Link>
          </p>
        </Card>
      ) : (
        <ul className="divide-y divide-stone-100 overflow-hidden rounded-lg border border-stone-200 bg-white">
          {expenses.data.map((e) => (
            <li key={e.id}>
              <Link to={`/expenses/${e.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 hover:bg-stone-50">
                <div className="min-w-48 flex-1">
                  <div className="flex items-center gap-2 font-medium">{e.name} <StatusBadge status={e.status} /></div>
                  <div className="text-sm text-stone-500">
                    {[e.provider, e.category?.name, scheduleLabel(e)].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <div className="text-sm"><DueText e={e} /></div>
                <div className="w-36 text-right font-medium tabular-nums">{money(e.amountMinor, e.currency)}</div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
