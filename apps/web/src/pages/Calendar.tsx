import FullCalendar, { type CalendarRef } from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import listPlugin from '@fullcalendar/react/list';
import classicThemePlugin from '@fullcalendar/react/themes/classic';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';
import './calendar.css';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { todayIn, type CalendarEvent } from 'shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { PayActions } from '../components/expense-bits';
import { Icon } from '../components/Icon';
import { PageHeader, Pill, SelectField } from '../components/ui';
import { longDate, money } from '../format';
import { useExpense } from '../queries';

const VIEW_KEY = 'calendarView';
const VIEWS = [
  ['dayGridMonth', 'Month'],
  ['dayGridWeek', 'Week'],
  ['listMonth', 'Agenda'],
] as const;
const initialView = () => {
  const saved = localStorage.getItem(VIEW_KEY);
  if (saved && VIEWS.some(([v]) => v === saved)) return saved;
  return window.innerWidth < 640 ? 'listMonth' : 'dayGridMonth';
};

// FullCalendar v7 takes per-event `color` (fill) + `contrastColor` (text); CSS variables keep both theme-aware.
const COLORS = {
  overdue: { color: 'var(--color-danger-soft)', contrastColor: 'var(--color-danger-text)' },
  due: { color: 'var(--color-blue-soft)', contrastColor: 'var(--color-blue-text)' },
  paid: { color: 'var(--color-canvas)', contrastColor: 'var(--color-muted)' },
} as const;
const LABEL = { overdue: 'Overdue', due: 'Due', paid: 'Paid' } as const;
const TONE = { overdue: 'overdue', due: 'info', paid: 'muted' } as const;

/** Lucide circle-alert (not in Icon.tsx yet). */
function AlertIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" x2="12" y1="8" y2="12" />
      <line x1="12" x2="12.01" y1="16" y2="16" />
    </svg>
  );
}

function StateIcon({ type, size = 12 }: { type: CalendarEvent['type']; size?: number }) {
  if (type === 'overdue') return <AlertIcon size={size} />;
  if (type === 'paid') return <Icon name="check" size={size} />;
  return null;
}

const roundBtn = 'inline-flex size-9 sm:size-10 items-center justify-center rounded-full border border-line bg-raised text-ink transition hover:bg-canvas';

export function CalendarPage() {
  const { user } = useAuth();
  const today = todayIn(user!.timezone);
  const cal = useRef<CalendarRef>(null);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [view, setView] = useState<string>(initialView);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [currency, setCurrency] = useState('');
  const [showPaid, setShowPaid] = useState(true);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  // ?date=YYYY-MM-DD (from the dashboard's band) opens on that day and marks it.
  const picked = useSearchParams()[0].get('date')?.match(/^\d{4}-\d{2}-\d{2}$/)?.[0];

  const events = useQuery({
    queryKey: ['calendar', range],
    queryFn: () => api<CalendarEvent[]>(`/calendar/events?from=${range!.from}&to=${range!.to}`),
    enabled: !!range,
    placeholderData: (prev) => prev, // keep the old month visible while the next loads
  });

  const all = events.data ?? [];
  const currencies = [...new Set(all.map((e) => e.currency))];
  const categories = [...new Set(all.map((e) => e.categoryName).filter((c): c is string => !!c))].sort();
  const visible = all.filter(
    (e) => (showPaid || e.type !== 'paid') && (!category || e.categoryName === category) && (!currency || e.currency === currency),
  );

  // ponytail: day totals summed client-side from loaded events; no extra endpoint.
  const dayTotals = useMemo(() => {
    const m = new Map<string, Map<string, number>>();
    for (const e of visible) {
      if (e.type === 'paid') continue;
      const day = m.get(e.date) ?? new Map<string, number>();
      day.set(e.currency, (day.get(e.currency) ?? 0) + e.amountMinor);
      m.set(e.date, day);
    }
    return m;
  }, [visible]);

  // One-line summary of what's shown: overdue count, and the unpaid total when it's a single currency.
  const overdue = visible.filter((e) => e.type === 'overdue').length;
  const unpaid = visible.filter((e) => e.type !== 'paid');
  const unpaidCurrencies = new Set(unpaid.map((e) => e.currency));
  const summary = [
    overdue ? `${overdue} overdue in this view.` : unpaid.length ? 'Nothing overdue in this view.' : '',
    unpaidCurrencies.size === 1 ? `${money(unpaid.reduce((s, e) => s + e.amountMinor, 0), unpaid[0].currency)} is still to pay in this view.` : '',
  ].filter(Boolean).join(' ');

  const api_ = () => cal.current?.getApi();

  return (
    <>
      <PageHeader
        title="Calendar"
        sub={summary || undefined}
        actions={
          <div className="grid w-full grid-cols-2 items-end gap-3 sm:flex sm:w-auto sm:flex-wrap sm:gap-4">
            <div className="sm:w-48">
              <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">All categories</option>
                {categories.map((c) => <option key={c}>{c}</option>)}
              </SelectField>
            </div>
            {currencies.length > 1 && (
              <div className="sm:w-44">
                <SelectField label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  <option value="">All currencies</option>
                  {currencies.map((c) => <option key={c}>{c}</option>)}
                </SelectField>
              </div>
            )}
            <label className="col-span-2 flex items-center gap-2.5 text-[15px] font-semibold text-ink sm:h-11">
              <input
                type="checkbox"
                role="switch"
                {...({ switch: '' } as Record<string, string>)}
                checked={showPaid}
                onChange={(e) => setShowPaid(e.target.checked)}
              />
              Show paid
            </label>
          </div>
        }
      />

      <section aria-label="Calendar" className="space-y-5">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-3 sm:contents">
            <div className="flex items-center gap-1.5 sm:order-1 sm:flex-1 sm:gap-2">
              <button type="button" className={roundBtn} aria-label="Previous" onClick={() => api_()?.prev()}>
                <Icon name="chevron-left" size={18} />
              </button>
              <button type="button" className={roundBtn} aria-label="Next" onClick={() => api_()?.next()}>
                <Icon name="chevron-right" size={18} />
              </button>
              <button type="button" className="inline-flex h-9 items-center rounded-full border border-line bg-raised px-3.5 sm:ml-1 sm:h-10 sm:px-4 text-sm font-semibold text-ink transition hover:bg-canvas" onClick={() => api_()?.today()}>
                Today
              </button>
            </div>
            <h2 aria-live="polite" className="display order-first text-[22px] whitespace-nowrap sm:order-2 sm:text-[30px]">{title}</h2>
          </div>
          <div className="sm:order-3 sm:flex sm:flex-1 sm:justify-end">
            <div role="group" aria-label="View" className="grid grid-cols-3 gap-1 rounded-full bg-canvas p-1 sm:inline-flex">
              {VIEWS.map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => api_()?.changeView(v)}
                  className={`rounded-full px-4 py-2 text-sm transition ${view === v ? 'bg-raised font-semibold text-ink shadow-sm' : 'font-medium text-text hover:text-ink'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="cal">
          <FullCalendar
            ref={cal}
            plugins={[dayGridPlugin, listPlugin, classicThemePlugin]}
            initialView={view}
            initialDate={picked}
            timeZone="UTC" // events are calendar dates; UTC keeps them from shifting
            headerToolbar={false}
            height="auto"
            datesSet={(info) => {
              localStorage.setItem(VIEW_KEY, info.view.type);
              setView(info.view.type);
              setTitle(info.view.title);
              const to = new Date(info.end.getTime() - 86_400_000).toISOString().slice(0, 10); // end is exclusive
              setRange({ from: info.startStr.slice(0, 10), to });
            }}
            now={today} // the user's local date, not UTC's
            events={visible.map((e) => ({ id: e.id, title: e.name, start: e.date, allDay: true, extendedProps: e, ...COLORS[e.type] }))}
            eventClass="cal-event"
            dayHeaderClass="cal-dow"
            dayHeaderAlign="start"
            dayHeaderFormat={{ weekday: 'short' }}
            dayCellClass={(info) => (picked && info.date.toISOString().startsWith(picked) ? 'cal-day cal-picked' : 'cal-day')}
            dayCellTopClass="cal-top"
            dayCellTopInnerClass="cal-top-inner"
            listDayHeaderClass="cal-list-day"
            listItemEventClass="cal-list-item"
            views={{ listMonth: { borderless: true, listItemEventBeforeClass: 'cal-hide' } }}
            viewClass={(info) => (info.view.type.startsWith('list') ? 'cal-listview' : '')}
            noEventsContent="Nothing due in this range."
            listDayHeaderContent={(info) => info.level > 0 ? null : (
              <span className={`flex items-center gap-2 text-sm font-semibold ${info.isToday ? 'text-ink' : 'text-muted'}`}>
                {info.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}
                {info.isToday && <span className="rounded-full bg-sun px-2 py-0.5 text-xs font-semibold text-on-sun">Today</span>}
              </span>
            )}
            eventContent={(info) => {
              const e = info.event.extendedProps as CalendarEvent;
              if (info.view.type.startsWith('list')) {
                const dim = e.type === 'paid';
                return (
                  <span className="flex w-full items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className={`block truncate text-base font-semibold ${dim ? 'text-text' : 'text-ink'}`}>{e.name}</span>
                      <span className="mt-1.5 flex items-center gap-2">
                        <Pill tone={TONE[e.type]}>
                          <span className="flex items-center gap-1"><StateIcon type={e.type} />{LABEL[e.type]}</span>
                        </Pill>
                        {e.categoryName && <span className="truncate text-[13px] text-muted">{e.categoryName}</span>}
                      </span>
                    </span>
                    <span className={`shrink-0 text-[19px] font-bold tabular-nums ${dim ? 'text-muted' : 'text-ink'}`}>{money(e.amountMinor, e.currency)}</span>
                  </span>
                );
              }
              return (
                <span className="block min-w-0 px-2 py-1.5 text-xs leading-tight" title={`${LABEL[e.type]}: ${e.name}`}>
                  <span className="flex items-center gap-1 font-semibold">
                    <StateIcon type={e.type} />
                    <span className="truncate">{e.name}</span>
                  </span>
                  <span className="mt-0.5 hidden truncate tabular-nums sm:block">{money(e.amountMinor, e.currency)}</span>
                </span>
              );
            }}
            eventClick={(info) => setSelected(info.event.extendedProps as CalendarEvent)}
            dayCellTopContent={(info) => {
              const totals = dayTotals.get(info.date.toISOString().slice(0, 10));
              const first = info.date.getUTCDate() === 1;
              const label = first && info.isOther ? `${info.dayNumberText} ${info.date.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' })}` : info.dayNumberText;
              return (
                <div className="flex w-full items-center justify-between gap-1">
                  {info.isToday ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-sun px-2.5 py-0.5 text-on-sun">
                      <span className="text-[15px] font-extrabold">{info.dayNumberText}</span>
                      <span className="hidden text-xs font-semibold lg:inline">Today</span>
                    </span>
                  ) : (
                    <span className={`text-[15px] ${info.isOther ? 'font-semibold text-muted' : 'font-bold text-ink'}`}>{label}</span>
                  )}
                  {totals && (
                    <span className="hidden text-right text-[11px] leading-tight text-muted tabular-nums lg:block">
                      {[...totals].map(([c, t]) => <span key={c} className="block">{money(t, c)}</span>)}
                    </span>
                  )}
                </div>
              );
            }}
          />
        </div>

        <div className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-text" aria-label="Key">
            <li className="flex items-center gap-2"><span className="size-3.5 rounded bg-danger-soft" />Overdue</li>
            <li className="flex items-center gap-2"><span className="size-3.5 rounded bg-blue-soft" />Due</li>
            <li className="flex items-center gap-2"><span className="size-3.5 rounded border border-line bg-canvas" />Paid</li>
            <li className="flex items-center gap-2"><span className="size-3.5 rounded bg-sun" />Today</li>
          </ul>
          <p className="text-muted">Select a bill to see its details, mark it paid or open the expense.</p>
        </div>
      </section>

      {selected && <EventDialog event={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

function EventDialog({ event, onClose }: { event: CalendarEvent; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const expense = useExpense(event.expenseId);
  useEffect(() => ref.current?.showModal(), []);
  const meta = expense.data ? [expense.data.provider, expense.data.category?.name].filter(Boolean) : [];

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="cal-event-title"
      className="m-auto w-[calc(100%-2.5rem)] max-w-md rounded-3xl border border-line bg-raised p-0 text-ink shadow-xl backdrop:bg-inverse/40"
    >
      <div className="space-y-5 p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <Pill tone={TONE[event.type]}>
              <span className="flex items-center gap-1"><StateIcon type={event.type} />{LABEL[event.type]}</span>
            </Pill>
            <h2 id="cal-event-title" className="display text-[26px]">{event.name}</h2>
          </div>
          <button onClick={() => ref.current?.close()} aria-label="Close" className="-mt-1 -mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-canvas hover:text-ink">
            <Icon name="x" size={18} />
          </button>
        </div>
        <dl className="grid grid-cols-2 gap-4 border-t border-line pt-4 text-sm">
          <div>
            <dt className="text-muted">{event.type === 'paid' ? 'Paid on' : 'Due'}</dt>
            <dd className={`mt-0.5 text-[15px] font-semibold ${event.type === 'overdue' ? 'text-danger-text' : 'text-ink'}`}>{longDate(event.date)}</dd>
          </div>
          <div>
            <dt className="text-muted">Amount</dt>
            <dd className="mt-0.5 text-[15px] font-semibold tabular-nums">{money(event.amountMinor, event.currency)}</dd>
          </div>
          {meta.length > 0 && (
            <div className="col-span-2">
              <dt className="text-muted">{expense.data?.provider ? 'Provider and category' : 'Category'}</dt>
              <dd className="mt-0.5 text-[15px] text-text">{meta.join(', ')}</dd>
            </div>
          )}
        </dl>
        {event.actionable && expense.data ? (
          <div onClick={(e) => (e.target as HTMLElement).closest('button') && setTimeout(() => ref.current?.close(), 0)}>
            <PayActions e={expense.data} compact />
          </div>
        ) : event.type !== 'paid' ? (
          <p className="rounded-2xl bg-canvas px-4 py-3 text-sm text-text">This is a projected date. Pay the earlier occurrence first.</p>
        ) : null}
        <Link to={`/expenses/${event.expenseId}`} className="inline-block text-sm font-semibold text-blue-text hover:underline">
          {event.type === 'paid' ? 'View or edit payment history' : 'Open expense'}
        </Link>
      </div>
    </dialog>
  );
}
