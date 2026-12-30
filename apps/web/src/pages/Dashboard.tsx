import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { addDays, type Dashboard as DashboardT, type DashboardRange, type Expense } from 'shared';
import { api } from '../api';
import { dayDate, daysBetween, PayActions, plural, StatusPill, subtitle, sumByCurrency } from '../components/expense-bits';
import { Icon } from '../components/Icon';
import { Button, buttonClass, Segmented } from '../components/ui';
import { money } from '../format';
import { useCalendarEvents, useDashboard, useInvalidateMoney } from '../queries';

const BAND_DAYS = 10;

// The locale's first day of the week (1 = Monday … 7 = Sunday). Older browsers expose a getter instead; Monday otherwise.
type WeekInfoLocale = Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
const locale = new Intl.Locale(navigator.language) as WeekInfoLocale;
const WEEK_START = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;

const RANGES: { value: DashboardRange; label: string }[] = [
  { value: 'week', label: 'This week' },
  { value: 'two_weeks', label: 'Two weeks' },
  { value: 'month', label: 'This month' },
];
/** "To pay ___", "Spent ___" */
const THIS: Record<DashboardRange, string> = { week: 'this week', two_weeks: 'these two weeks', month: 'this month' };
/** "3 bills due ___" */
const WITHIN: Record<DashboardRange, string> = { week: 'this week', two_weeks: 'in the next two weeks', month: 'this month' };

export function Dashboard() {
  // No range until the toggle is used: the Settings default applies. The toggle lasts for this visit only.
  const [range, setRange] = useState<DashboardRange>();
  const dash = useDashboard(range, WEEK_START);
  if (dash.isPending) return <p className="text-muted">Loading…</p>;
  if (!dash.data) return <p className="text-danger-text">Couldn’t load the dashboard.</p>;
  const d = dash.data;
  const toPay = [...d.pastDue, ...d.dueToday, ...d.upcoming];
  const empty = !toPay.length && !d.needsDate.length && !d.totals.length && !d.spent.length;

  return (
    <>
      <Headline d={d} />

      {empty ? (
        <section className="rounded-[28px] bg-canvas px-6 py-12 text-center">
          <h2 className="display text-2xl">Nothing due. Add your first expense.</h2>
          <p className="mx-auto mt-2 max-w-md text-[15px] text-text">
            Track rent, subscriptions and one-off bills. You’ll see what’s due and what you missed here.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to="/expenses/new" className={buttonClass()}>Add an expense</Link>
            <Link to="/import" className={buttonClass('secondary')}>Import CSV</Link>
          </div>
        </section>
      ) : (
        <>
          <BillRun d={d} />
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-16">
            <ToPay d={d} items={toPay} onRange={setRange} />
            <div className="grid content-start gap-10 md:grid-cols-2 md:gap-8 lg:grid-cols-1">
              <Spent d={d} />
              {d.totals.length > 0 && <Committed totals={d.totals} />}
              {d.needsDate.length > 0 && <NeedsDate items={d.needsDate} />}
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** "3 bills are overdue" + a line that says what that means. */
function Headline({ d }: Readonly<{ d: DashboardT }>) {
  const date = new Date(`${d.today}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const todayLine = dueTodayLine(d.dueToday);
  let title: string;
  let sub: string;
  if (d.pastDue.length) {
    title = d.pastDue.length === 1 ? '1 bill is overdue' : `${d.pastDue.length} bills are overdue`;
    sub = `${sumByCurrency(d.pastDue)} to catch up on. ${todayLine}`;
  } else if (d.dueToday.length) {
    title = d.dueToday.length === 1 ? '1 bill is due today' : `${d.dueToday.length} bills are due today`;
    sub = `${sumByCurrency(d.dueToday)} to pay today. Nothing is overdue.`;
  } else if (d.upcoming.length) {
    title = 'Nothing is overdue';
    sub = `${plural(d.upcoming.length, 'bill')} due ${WITHIN[d.range]}, ${sumByCurrency(d.upcoming)} in total.`;
  } else {
    title = 'You’re all caught up';
    sub = `Nothing is due ${WITHIN[d.range]}.`;
  }
  return (
    <header>
      <p className="text-sm font-medium text-muted sm:text-base">{date}</p>
      <h1 className="display mt-2 text-[42px] leading-[1.05] tracking-[-0.03em] sm:text-[52px] lg:text-[64px]">{title}</h1>
      <p className="mt-2.5 text-base text-text sm:text-[19px]">{sub}</p>
    </header>
  );
}

/** The blue band: overdue bills pulled to the front, then the next ten days. */
function BillRun({ d }: Readonly<{ d: DashboardT }>) {
  const navigate = useNavigate();
  const to = addDays(d.today, BAND_DAYS - 1);
  // Projected occurrences (a weekly bill shows on every day it falls), from the calendar feed.
  const events = useCalendarEvents({ from: d.today, to });
  const days = Array.from({ length: BAND_DAYS }, (_, i) => addDays(d.today, i));
  const due = (date: string) => (events.data ?? []).filter((ev) => ev.type === 'due' && ev.date === date);

  return (
    <section // NOSONAR(S6847,S1082): a mouse shortcut; keyboards use the "Open calendar" link and each bill's own link
      aria-label={`Bills in the next ${BAND_DAYS} days`}
      // The whole band opens the calendar, on the day clicked if any; the bill chips inside are their own links to each expense.
      onClick={(e) => {
        const t = e.target as Element;
        if (t.closest('a')) return;
        const date = t.closest<HTMLElement>('[data-date]')?.dataset.date;
        navigate(date ? `/calendar?date=${date}` : '/calendar');
      }}
      className="relative -mx-2 flex cursor-pointer flex-col gap-4 rounded-[24px] bg-blue p-4 sm:mx-0 lg:flex-row lg:gap-6 lg:rounded-[28px] lg:p-6"
    >
      <Link to="/calendar" className="sr-only rounded-full bg-on-blue-panel px-3 py-1.5 text-sm font-semibold text-ink focus:not-sr-only focus:absolute focus:top-3 focus:right-3 focus:z-10">
        Open calendar
      </Link>
      {d.pastDue.length > 0 && <Overdue items={d.pastDue} today={d.today} />}
      <ol className="scroll-fade -mx-4 flex min-w-0 flex-1 gap-2 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0">
        {days.map((date, i) => {
          const today = i === 0;
          const day = Number(date.slice(8));
          const weekday = new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });
          const month = new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' });
          return (
            <li key={date} data-date={date} className="flex w-[92px] shrink-0 flex-col gap-2 lg:w-auto lg:min-w-0 lg:flex-1">
              <div className={`rounded-xl px-2 py-1.5 lg:p-2 ${today ? 'bg-sun text-on-sun' : 'text-on-blue'}`}>
                <div className={`text-xs font-semibold ${today ? '' : 'text-on-blue-muted'}`}>
                  {dayLabel(today, day, weekday, month)}
                </div>
                <div className="display text-[22px] leading-tight lg:text-2xl">{day}</div>
              </div>
              {due(date).map((ev) => (
                <Link
                  key={ev.id}
                  to={`/expenses/${ev.expenseId}`}
                  className="block rounded-[10px] bg-on-blue-panel p-2 transition hover:opacity-90"
                >
                  <div className="line-clamp-2 text-xs font-semibold hyphens-auto text-ink lg:text-[13px]">{ev.name}</div>
                  <div className="truncate text-xs text-text lg:text-[13px]">{money(ev.amountMinor, ev.currency)}</div>
                </Link>
              ))}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Overdue({ items, today }: Readonly<{ items: Expense[]; today: string }>) {
  const total = sumByCurrency(items);
  return (
    <>
      {/* Phones and tablets: one strip */}
      <div className="flex items-center justify-between gap-4 rounded-[14px] bg-on-blue-panel px-3.5 py-3 lg:hidden">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-ink">{items.length} overdue</div>
          <div className="truncate text-[13px] text-muted">{items.map((e) => e.name).join(', ')}</div>
        </div>
        <div className="display shrink-0 text-[22px] text-danger-text">{total}</div>
      </div>
      {/* Desktop: a column in front of the days */}
      <div className="hidden w-58 shrink-0 flex-col gap-2 self-start rounded-[18px] bg-on-blue-panel p-4 lg:flex">
        <div className="flex items-baseline justify-between gap-3 pb-1.5 text-[15px] font-semibold">
          <span className="text-ink">Overdue</span>
          <span className="text-danger-text">{total}</span>
        </div>
        {items.map((e) => (
          <Link key={e.id} to={`/expenses/${e.id}`} className="block rounded-[10px] bg-danger-soft px-2.5 py-2 transition hover:brightness-95">
            <div className="truncate text-[13px] font-semibold text-danger-text">{e.name}</div>
            <div className="text-[13px] text-danger-text">{money(e.amountMinor, e.currency)}</div>
            <div className="mt-0.5 text-xs font-medium text-muted">{late(e, today)}</div>
          </Link>
        ))}
      </div>
    </>
  );
}

const late = (e: Expense, today: string) => {
  const n = daysBetween(e.nextDueDate!, today);
  const missed = e.missedPeriods > 1 ? `, ${e.missedPeriods} periods missed` : '';
  return `${plural(n, 'day')} late${missed}`;
};

function ToPay({ d, items, onRange }: Readonly<{ d: DashboardT; items: Expense[]; onRange: (range: DashboardRange) => void }>) {
  const until = d.range === 'two_weeks' ? ` · to ${dayDate(d.periodEnd, d.today)}` : '';
  return (
    <section aria-labelledby="to-pay">
      <div className="flex flex-col gap-3 pb-3 md:flex-row md:items-end md:justify-between md:gap-6 md:pb-4">
        <div className="min-w-0">
          <h2 id="to-pay" className="display text-2xl md:text-[30px]">To pay {THIS[d.range]}</h2>
          <p className="mt-1 text-sm text-muted md:text-[15px]">
            {items.length > 0 ? `${sumByCurrency(items)} across ${plural(items.length, 'bill')}` : 'Nothing to pay'}
            {until}
          </p>
        </div>
        <Segmented label="Show" options={RANGES} value={d.range} onChange={onRange} className="w-full shrink-0 md:w-auto" />
      </div>
      {items.length ? (
        <ul>
          {items.map((e) => {
            const meta = e.nextDueDate! < d.today ? late(e, d.today) : dayDate(e.nextDueDate!, d.today);
            return (
              <li key={e.id} className="border-t border-line py-4 md:flex md:items-center md:gap-5 md:py-[18px]">
                {/* Status: left column from tablet up, under the name on phones */}
                <div className="hidden w-[120px] shrink-0 flex-col items-start gap-1 md:flex">
                  <StatusPill e={e} today={d.today} />
                  <span className="text-[13px] text-muted">{meta}</span>
                </div>
                <div className="flex items-start justify-between gap-3 md:min-w-0 md:flex-1">
                  <div className="min-w-0">
                    <Link to={`/expenses/${e.id}`} className="text-base font-semibold text-ink hover:underline md:text-[17px]">{e.name}</Link>
                    <div className="hidden truncate text-sm text-muted md:block">{subtitle(e)}</div>
                  </div>
                  <div className="display text-[19px] whitespace-nowrap md:hidden">{money(e.amountMinor, e.currency)}</div>
                </div>
                <div className="display hidden text-[22px] whitespace-nowrap md:block">{money(e.amountMinor, e.currency)}</div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 md:mt-0 md:w-[176px] md:shrink-0">
                  <div className="flex items-center gap-2 md:hidden">
                    <StatusPill e={e} today={d.today} />
                    <span className="text-[13px] text-muted">{meta}</span>
                  </div>
                  <PayActions e={e} compact size="sm" />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="border-t border-line py-4 text-[15px] text-muted">Nothing due {WITHIN[d.range]}.</p>
      )}
    </section>
  );
}

/** What's been paid since the period started, bills and one-offs alike. */
function Spent({ d }: Readonly<{ d: DashboardT }>) {
  return (
    <section aria-labelledby="spent">
      <h2 id="spent" className="display text-xl lg:text-[22px]">Spent {THIS[d.range]}</h2>
      <p className="mt-1 text-sm text-muted">{dayDate(d.periodStart, d.today)} – today</p>
      {d.spent.length ? (
        <div className="mt-3 grid gap-5 md:mt-5">
          {d.spent.map((total) => (
            <div key={total.currency} className="min-w-0 border-t border-line pt-4">
              <div className="text-xs font-semibold text-blue-text md:text-sm">{total.currency}</div>
              <div className="display mt-0.5 truncate text-2xl md:text-[44px] md:leading-tight">{money(total.totalMinor, total.currency)}</div>
              <div aria-hidden="true" className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-canvas">
                <div className="bg-blue" style={{ width: `${(total.billsMinor / total.totalMinor) * 100}%` }} />
                <div className="bg-mint" style={{ width: `${(total.oneOffMinor / total.totalMinor) * 100}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text md:text-sm">
                <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-blue" />{money(total.billsMinor, total.currency)} on bills</span>
                <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-mint" />{money(total.oneOffMinor, total.currency)} one-off</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 border-t border-line pt-4 text-[15px] text-muted">Nothing paid yet.</p>
      )}
    </section>
  );
}

function Committed({ totals }: Readonly<{ totals: DashboardT['totals'] }>) {
  return (
    <section aria-labelledby="committed">
      <h2 id="committed" className="display text-xl lg:text-[22px]">Committed every month</h2>
      <p className="mt-1 text-sm text-muted">Repeating bills only</p>
      <div className="mt-3 grid grid-cols-2 gap-3 md:mt-5 md:grid-cols-1 md:gap-5">
        {totals.map((t) => (
          <div key={t.currency} className="min-w-0 rounded-2xl bg-canvas p-3.5 md:rounded-none md:border-t md:border-line md:bg-transparent md:px-0 md:pt-4 md:pb-0">
            <div className="text-xs font-semibold text-blue-text md:text-sm">{t.currency}</div>
            <div className="display mt-0.5 truncate text-2xl md:text-[44px] md:leading-tight">{money(t.monthlyMinor, t.currency)}</div>
            <div className="text-xs text-text md:text-[15px]">{money(t.annualMinor, t.currency)} a year</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function NeedsDate({ items }: Readonly<{ items: Expense[] }>) {
  return (
    <section aria-labelledby="needs-date" className="self-start rounded-[20px] bg-canvas p-5">
      <h2 id="needs-date" className="text-base font-semibold text-ink">Needs a date</h2>
      <p className="mt-1 text-sm text-text">No reminders until these have a due date.</p>
      <ul className="mt-3.5 space-y-2">
        {items.map((e) => <NeedsDateRow key={e.id} e={e} />)}
      </ul>
    </section>
  );
}

function NeedsDateRow({ e }: Readonly<{ e: Expense }>) {
  const invalidate = useInvalidateMoney();
  const [date, setDate] = useState('');
  return (
    <li className="rounded-[14px] bg-surface p-3 pl-4">
      <div className="flex items-baseline justify-between gap-3">
        <Link to={`/expenses/${e.id}`} className="truncate text-[15px] font-semibold text-ink hover:underline">{e.name}</Link>
        <span className="shrink-0 text-sm text-muted">{money(e.amountMinor, e.currency)}</span>
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <input
          type="date"
          aria-label={`Next due date for ${e.name}`}
          value={date}
          onChange={(ev) => setDate(ev.target.value)}
          className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-raised px-3 text-sm text-ink"
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={!date}
          onClick={async () => {
            await api(`/expenses/${e.id}`, { method: 'PATCH', body: { nextDueDate: date } });
            await invalidate();
          }}
        >
          <Icon name="calendar" size={15} />
          Set date
        </Button>
      </div>
    </li>
  );
}

function dueTodayLine(dueToday: Expense[]) {
  if (dueToday.length === 1) return `${dueToday[0].name} is due today.`;
  return dueToday.length ? `${dueToday.length} bills are due today.` : '';
}

/** A bill-run day's heading: "Today", the month on its 1st ("Mon, Feb"), else the weekday. */
function dayLabel(today: boolean, day: number, weekday: string, month: string) {
  if (today) return 'Today';
  return day === 1 ? `${weekday}, ${month}` : weekday;
}

