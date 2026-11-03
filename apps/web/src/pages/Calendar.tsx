import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import listPlugin from '@fullcalendar/react/list';
import classicThemePlugin from '@fullcalendar/react/themes/classic';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';
import '@fullcalendar/react/themes/classic/palette.css';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { todayIn, type CalendarEvent } from 'shared';
import { api } from '../api';
import { useAuth } from '../auth';
import { PayActions } from '../components/expense-bits';
import { SelectField } from '../components/ui';
import { longDate, money } from '../format';
import { useExpense } from '../queries';

const VIEW_KEY = 'calendarView';
const VIEWS = ['dayGridMonth', 'dayGridWeek', 'listMonth'] as const;
const initialView = () => {
  const saved = localStorage.getItem(VIEW_KEY);
  if (saved && (VIEWS as readonly string[]).includes(saved)) return saved;
  return window.innerWidth < 640 ? 'listMonth' : 'dayGridMonth';
};

const PREFIX = { overdue: '⚠ Overdue: ', due: '', paid: '✓ ' } as const;
// FullCalendar v7 takes per-event `color` (fill) + `contrastColor` (text); the theme ignores utility classes.
const COLORS = {
  overdue: { color: '#b91c1c', contrastColor: '#ffffff' },
  due: { color: '#0f766e', contrastColor: '#ffffff' },
  paid: { color: '#e7e5e4', contrastColor: '#57534e' },
} as const;

export function CalendarPage() {
  const { user } = useAuth();
  const today = todayIn(user!.timezone);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [category, setCategory] = useState('');
  const [currency, setCurrency] = useState('');
  const [showPaid, setShowPaid] = useState(true);
  const [selected, setSelected] = useState<CalendarEvent | null>(null);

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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold">Calendar</h1>
        <div className="flex flex-wrap items-end gap-3">
          <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All</option>
            {categories.map((c) => <option key={c}>{c}</option>)}
          </SelectField>
          {currencies.length > 1 && (
            <SelectField label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="">All</option>
              {currencies.map((c) => <option key={c}>{c}</option>)}
            </SelectField>
          )}
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" className="size-4 accent-brand-700" checked={showPaid} onChange={(e) => setShowPaid(e.target.checked)} />
            Show paid
          </label>
        </div>
      </div>

      <div className="rounded-lg border border-stone-200 bg-white p-3 [&_.fc-toolbar-title]:text-lg">
        <FullCalendar
          plugins={[dayGridPlugin, listPlugin, classicThemePlugin]}
          initialView={initialView()}
          timeZone="UTC" // events are calendar dates; UTC keeps them from shifting
          headerToolbar={{ start: 'prev,next today', center: 'title', end: 'dayGridMonth,dayGridWeek,listMonth' }}
          buttons={{ today: { text: 'Today' }, dayGridMonth: { text: 'Month' }, dayGridWeek: { text: 'Week' }, listMonth: { text: 'Agenda' } }}
          height="auto"
          datesSet={(info) => {
            localStorage.setItem(VIEW_KEY, info.view.type);
            const to = new Date(info.end.getTime() - 86_400_000).toISOString().slice(0, 10); // end is exclusive
            setRange({ from: info.startStr.slice(0, 10), to });
          }}
          now={today} // the user's local date, not UTC's
          events={visible.map((e) => ({ id: e.id, title: e.name, start: e.date, allDay: true, extendedProps: e, ...COLORS[e.type] }))}
          eventClass="cursor-pointer"
          eventContent={(info) => {
            const e = info.event.extendedProps as CalendarEvent;
            return (
              <span className="block truncate text-xs">
                {PREFIX[e.type]}
                <span className="font-medium">{e.name}</span> · {money(e.amountMinor, e.currency)}
              </span>
            );
          }}
          eventClick={(info) => setSelected(info.event.extendedProps as CalendarEvent)}
          dayCellTopContent={(info) => {
            const totals = dayTotals.get(info.date.toISOString().slice(0, 10));
            return (
              <div className="flex w-full items-start justify-between gap-1">
                <span>{info.dayNumberText}</span>
                {totals && (
                  <span className="text-right text-[10px] leading-tight text-stone-500">
                    {[...totals].map(([c, t]) => <span key={c} className="block">{money(t, c)}</span>)}
                  </span>
                )}
              </div>
            );
          }}
        />
      </div>
      <p className="text-xs text-stone-500">⚠ Red = overdue · teal = due · ✓ grey = paid. Click an event for details.</p>

      {selected && <EventDialog event={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function EventDialog({ event, onClose }: { event: CalendarEvent; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const expense = useExpense(event.expenseId);
  useEffect(() => ref.current?.showModal(), []);
  const label = { overdue: 'Overdue', due: 'Due', paid: 'Paid' }[event.type];

  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-full max-w-sm rounded-lg p-0 shadow-xl backdrop:bg-stone-900/40">
      <div className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold">{event.name}</h2>
          <button onClick={() => ref.current?.close()} aria-label="Close" className="text-stone-500 hover:text-stone-900">✕</button>
        </div>
        <p className="text-sm">
          <span className={event.type === 'overdue' ? 'font-medium text-red-700' : 'text-stone-600'}>{label} {longDate(event.date)}</span>
          {' · '}
          {money(event.amountMinor, event.currency)}
        </p>
        {expense.data && (
          <p className="text-sm text-stone-600">
            {[expense.data.provider, expense.data.category?.name].filter(Boolean).join(' · ')}
          </p>
        )}
        {event.actionable && expense.data ? (
          <div onClick={(e) => (e.target as HTMLElement).closest('button') && setTimeout(() => ref.current?.close(), 0)}>
            <PayActions e={expense.data} compact />
          </div>
        ) : event.type !== 'paid' ? (
          <p className="text-sm text-stone-600">This is a projected date. Pay the earlier occurrence first.</p>
        ) : null}
        <Link to={`/expenses/${event.expenseId}`} className="inline-block text-sm text-brand-700 underline">
          {event.type === 'paid' ? 'View or edit payment history' : 'Open expense'}
        </Link>
      </div>
    </dialog>
  );
}
