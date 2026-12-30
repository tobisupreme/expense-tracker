import type { ReactNode, SelectHTMLAttributes } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { Expense } from 'shared';
import { DueText, plural, scheduleLabel, StatusPill, subtitle, sumByCurrency, useToday } from '../components/expense-bits';
import { Icon } from '../components/Icon';
import { buttonClass, Chevron, SelectField } from '../components/ui';
import { money } from '../format';
import { useExpenses, useTaxonomy } from '../queries';

const SORTS = [
  ['nextDueDate:asc', 'Due date (soonest)', 'Due soonest'],
  ['amount:desc', 'Amount (highest)', 'Highest amount'],
  ['amount:asc', 'Amount (lowest)', 'Lowest amount'],
  ['name:asc', 'Name (A–Z)', 'Name A–Z'],
] as const;

export function Expenses() {
  const [params, setParams] = useSearchParams();
  const today = useToday();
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
  const sortValue = `${filters.sort ?? 'nextDueDate'}:${filters.order ?? 'asc'}`;
  const setSort = (v: string) => {
    const [sort, order] = v.split(':');
    const next = new URLSearchParams(params);
    next.set('sort', sort);
    next.set('order', order);
    setParams(next, { replace: true });
  };

  const list = expenses.data ?? [];
  const monthly = list
    .filter((e) => e.status === 'active' && e.monthlyEquivalentMinor !== null)
    .map((e) => ({ amountMinor: e.monthlyEquivalentMinor!, currency: e.currency }));
  const committed = monthly.length ? `. ${sumByCurrency(monthly)} committed every month.` : '.';
  const summary = expenses.data ? plural(list.length, 'expense') + committed : null;

  const statusOptions = (
    <>
      <option value="active">Active</option>
      <option value="paused">Paused</option>
      <option value="cancelled">Cancelled</option>
    </>
  );
  const kindOptions = (
    <>
      <option value="recurring">Recurring</option>
      <option value="one_off">One-off</option>
    </>
  );
  const categoryOptions = categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>);

  return (
    <>
      <header className="flex items-center justify-between gap-4 md:items-end">
        <div className="min-w-0">
          <h1 className="display text-[34px] tracking-[-0.03em] sm:text-[40px] lg:text-[48px]">Expenses</h1>
          {summary && <p className="mt-2 hidden text-[17px] text-text md:block">{summary}</p>}
        </div>
        <Link to="/expenses/new" className={buttonClass('primary', '', 'sm')}>
          <Icon name="plus" size={16} />
          <span className="md:hidden">Add</span>
          <span className="hidden md:inline">Add expense</span>
        </Link>
      </header>

      <div className="-mt-4 flex flex-col gap-3 md:mt-0 md:gap-4 lg:flex-row lg:items-end">
        <div className="lg:w-[480px] lg:shrink-0">
          <label htmlFor="expense-search" className="sr-only text-sm font-semibold text-ink md:not-sr-only md:mb-1.5 md:block">
            Search
          </label>
          <div className="relative">
            <Icon name="search" size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
            <input
              id="expense-search"
              type="search"
              placeholder="Name or provider"
              value={filters.q ?? ''}
              onChange={(e) => set('q', e.target.value)}
              className="block h-11 w-full rounded-xl border border-line bg-raised pr-3.5 pl-10 text-[15px] text-ink placeholder:text-muted"
            />
          </div>
        </div>

        {/* Tablet and desktop: labelled selects */}
        <div className="hidden gap-4 md:grid md:grid-cols-4 lg:flex-1">
          <SelectField label="Status" value={filters.status ?? ''} onChange={(e) => set('status', e.target.value)}>
            <option value="">Any</option>
            {statusOptions}
          </SelectField>
          <SelectField label="Kind" value={filters.kind ?? ''} onChange={(e) => set('kind', e.target.value)}>
            <option value="">Any</option>
            {kindOptions}
          </SelectField>
          <SelectField label="Category" value={filters.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value)}>
            <option value="">Any</option>
            {categoryOptions}
          </SelectField>
          <SelectField label="Sort" value={sortValue} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </SelectField>
        </div>

        {/* Phones: one row of select chips that scrolls sideways */}
        <div className="scroll-fade -mx-5 -my-1 flex gap-2 overflow-x-auto px-5 py-1 md:hidden">
          <ChipSelect aria-label="Status" value={filters.status ?? ''} onChange={(e) => set('status', e.target.value)}>
            <option value="">Any status</option>
            {statusOptions}
          </ChipSelect>
          <ChipSelect aria-label="Kind" value={filters.kind ?? ''} onChange={(e) => set('kind', e.target.value)}>
            <option value="">Any kind</option>
            {kindOptions}
          </ChipSelect>
          <ChipSelect aria-label="Category" value={filters.categoryId ?? ''} onChange={(e) => set('categoryId', e.target.value)}>
            <option value="">All categories</option>
            {categoryOptions}
          </ChipSelect>
          <ChipSelect aria-label="Sort" value={sortValue} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map(([v, , short]) => <option key={v} value={v}>{short}</option>)}
          </ChipSelect>
        </div>
        {summary && <p className="text-[13px] text-muted md:hidden">{summary}</p>}
      </div>

      {expenses.isPending && (
        <p className="text-muted">Loading…</p>
      )}
      {!expenses.isPending && !list.length && (
        <p className="border-t border-line pt-5 text-[15px] text-text">
          No expenses {Object.values(filters).some(Boolean) ? 'match these filters' : 'yet'}.{' '}
          <Link to="/expenses/new" className="font-semibold text-blue-text underline-offset-4 hover:underline">Add one</Link>
        </p>
      )}
      {!expenses.isPending && list.length > 0 && (
        <div>
          <div aria-hidden="true" className={`hidden pb-3 text-[13px] font-semibold text-muted md:grid ${cols}`}>
            <span>Name</span>
            <span className="hidden lg:block">Category</span>
            <span className="hidden lg:block">Repeats</span>
            <span>Status</span>
            <span className="hidden lg:block">Next due</span>
            <span className="hidden lg:block">A month</span>
            <span className="text-right">Amount</span>
          </div>
          <ul>
            {list.map((e) => <Row key={e.id} e={e} today={today} />)}
          </ul>
        </div>
      )}
    </>
  );
}

const cols = 'gap-6 md:grid-cols-[minmax(0,1fr)_150px_170px] lg:grid-cols-[minmax(0,1fr)_110px_120px_100px_140px_110px_170px]';

function Row({ e, today }: Readonly<{ e: Expense; today: string }>) {
  const perMonth = e.monthlyEquivalentMinor !== null ? money(e.monthlyEquivalentMinor, e.currency) : null;
  return (
    <li className="border-t border-line">
      <Link to={`/expenses/${e.id}`} className={`block py-3.5 transition hover:bg-canvas/60 md:grid md:items-center md:py-[18px] ${cols}`}>
        {/* Phones */}
        <div className="md:hidden">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-base font-semibold text-ink">{e.name}</div>
              <div className="truncate text-[13px] text-muted">{subtitle(e, e.provider ? 'provider' : 'category')}</div>
            </div>
            <div className="display text-[19px] whitespace-nowrap">{money(e.amountMinor, e.currency)}</div>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3 text-[13px]">
            <div className="flex min-w-0 items-center gap-2">
              <StatusPill e={e} today={today} />
              <span className="truncate"><DueText e={e} today={today} /></span>
            </div>
            <span className="shrink-0 text-muted">{perMonth ? `${perMonth} a month` : 'One-off'}</span>
          </div>
        </div>

        {/* Tablet and desktop */}
        <div className="hidden min-w-0 md:block">
          <div className="truncate text-[17px] font-semibold text-ink">{e.name}</div>
          <div className="truncate text-sm text-muted">
            <span className="lg:hidden">{subtitle(e, e.provider ? 'provider' : 'category')}</span>
            <span className="hidden lg:inline">{e.provider ?? 'No provider'}</span>
          </div>
        </div>
        <div className="hidden truncate text-[15px] text-text lg:block">{e.category?.name ?? 'Uncategorised'}</div>
        <div className="hidden text-[15px] text-text lg:block">{scheduleLabel(e)}</div>
        <div className="hidden flex-col items-start gap-1 md:flex">
          <StatusPill e={e} today={today} />
          <span className="text-[13px] lg:hidden"><DueText e={e} today={today} /></span>
        </div>
        <div className="hidden text-[15px] lg:block"><DueText e={e} today={today} /></div>
        <div className={`hidden text-[15px] lg:block ${perMonth ? 'text-text' : 'text-muted'}`}>{perMonth ?? 'One-off'}</div>
        <div className="hidden text-right md:block">
          <div className="display text-[22px] whitespace-nowrap">{money(e.amountMinor, e.currency)}</div>
          <div className="text-[13px] whitespace-nowrap text-muted lg:hidden">{perMonth ? `${perMonth} a month` : 'One-off'}</div>
        </div>
      </Link>
    </li>
  );
}

/** A select that looks like a filter chip (phones). */
function ChipSelect({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  return (
    <div className="relative shrink-0">
      <select
        {...props}
        className="h-[34px] appearance-none rounded-full border border-line bg-raised pr-8 pl-3.5 text-sm font-semibold text-ink"
      >
        {children}
      </select>
      <Chevron className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted" />
    </div>
  );
}
