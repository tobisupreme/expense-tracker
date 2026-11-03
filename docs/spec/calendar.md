# Calendar

There are two ways to view expenses on a calendar. Both use the same event projection.
1. **In-app calendar** at `/calendar`, with month, week and agenda views.
2. **ICS subscription feed**: a private URL the user adds to Google Calendar, Apple Calendar or Outlook.

## Event projection
`projectEvents(userId, from, to) → CalendarEvent[]` is a single service in the API. Both the in-app endpoint and the ICS feed use it.

```ts
type CalendarEvent = {
  id: string;            // stable: `due:${expenseId}:${date}` | `pay:${paymentId}`
  type: 'overdue' | 'due' | 'paid';
  date: string;          // YYYY-MM-DD (all-day)
  expenseId: string;
  name: string;
  amountMinor: number;
  currency: string;
  actionable: boolean;   // true only for the expense's current next_due_date
}
```

| Source | Events |
|--------|--------|
| Active recurring expense with `next_due_date` | Start at `next_due_date` and repeatedly apply `advance()` until past `to`.<br>- Occurrences before today → `overdue` (one per missed period, matching `missedPeriods`).<br>- Today or later → `due`. |
| Active one-off, unsettled, with a due date | A single event: `due`, or `overdue` if the date is before today. |
| Payments (any expense status, including cancelled) | A `paid` event on `paid_on`. |
| Paused or cancelled expenses | No `due`/`overdue` events; their payment history still shows. |
| Expenses with no due date | Not shown (they're in the dashboard's "Needs a date" list). |

Only the **earliest** unpaid occurrence is `actionable`, because Mark paid and Skip always advance from `next_due_date`. Later occurrences are projections.

"Today" is evaluated in the user's timezone, the same as on the dashboard.

## 1. In-app calendar (`/calendar`)

### Library
FullCalendar v7 (`@fullcalendar/react` plus `temporal-polyfill`, MIT licensed). In v7 the views are subpath imports (`@fullcalendar/react/daygrid`, `/list`). The separate v6 plugin packages must not be installed. The calendar route is lazy-loaded to keep the main bundle small.
- **Month** view: `dayGridMonth`.
- **Week** view: `dayGridWeek`. Expenses are all-day, so the hourly time grid isn't used.
- **Agenda** view: `listMonth`.

Desktop defaults to Month and screens under 640px default to Agenda. The user's last chosen view is kept in `localStorage`.

### Display
- **Overdue** events are red, with a "⚠" prefix and the word "Overdue" in the title.
- **Due** events use the neutral accent colour.
- **Paid** events are muted, with a "✓" prefix.

Every state carries text or an icon as well as colour, so it doesn't rely on colour alone. The visual conventions come from the `dataviz` skill, so light and dark modes match the analytics page.

- **Event title**: `Rent · ₦120,000`, formatted with `Intl.NumberFormat`.
- **Filters**: by category, a currency selector (only shown with multiple currencies), and "Show paid" (on by default).
- **Day totals**: for each day with events, the month cell footer shows the sum per currency.
  - ponytail: day totals are summed client-side from the loaded events. No extra endpoint is needed.

### Interaction
Clicking an event opens a popover showing name, provider, amount, schedule and status.
- **Actionable** event: **Mark paid**, **Skip**, and "Pay with details…" (the same flows as the dashboard, including Undo).
- **Non-actionable due** event: "This is a projected date. Pay the earlier occurrence first," with a link to the expense.
- **Paid** event: the payment amount and date, with a link to edit the payment.

There's no drag-to-reschedule. Due dates change from the expense form.
- ponytail: add drag-and-drop if users ask for it. It maps to `PATCH /expenses/:id {nextDueDate}`.

### Data loading
- FullCalendar's `events` callback calls `GET /v1/calendar/events?from&to` for the visible range, through a TanStack Query cache keyed by range.
- Pay, skip and edit mutations invalidate `['calendar']`, along with the dashboard and expenses queries.

## 2. ICS subscription feed

### Enabling it
In **Settings → Calendar feed**:
1. **"Enable calendar feed"** generates a token and shows the URL `${API_URL}/v1/calendar/feed/${token}.ics`.
2. The user then has:
   - a **Copy** button
   - "Add to Google Calendar", which links to `https://calendar.google.com/calendar/r?cid=` + the `webcal://` URL
   - "Add to Apple/Outlook", which is the `webcal://` link itself
3. **Regenerate link** invalidates the old URL. **Disable** removes the token.

The settings section includes this note: "Calendar apps refresh subscribed calendars on their own schedule. Google can take up to 24 hours, so changes may not appear immediately."

### Security
- The token is 32 random bytes, base64url-encoded, and is the only credential for the feed (calendar apps can't send auth headers).
- Only its **SHA-256 hash** is stored, in `users.calendar_token_hash`, and lookup is by that hash.
- The feed is read-only and contains only what the calendar shows.
- Responses include `Cache-Control: private, max-age=900` and `X-Robots-Tag: noindex`.
- The feed endpoint has its own throttle of 60 requests per hour per token. An unknown token returns 404.

### Feed contents
- Window: **payments from the last 90 days** plus **projected occurrences for the next 12 months**.
- Every event is all-day and **expanded into individual VEVENTs**. The feed has **no RRULEs**: RFC 5545 `BYMONTHDAY=31` *skips* short months, while our rule clamps to the month's last day (D1). Expanding keeps every calendar showing exactly the dates the app uses.
- `UID` is `${event.id}@<api host>`. It's stable, so calendar apps update events in place.
- `SUMMARY`:
  - due: `Rent · ₦120,000`
  - overdue: `⚠ Overdue: Rent · ₦120,000`
  - paid: `✓ Paid: Rent · ₦120,000`
- `DESCRIPTION`: provider, category, and a link to `${WEB_ORIGIN}/expenses/:id`. The last line is `Expense Tracker — ${SITE_URL}`.
- There's no `VALARM`. Google ignores alarms in subscribed calendars, and the daily email digest is the reminder channel.
- The calendar has `X-WR-CALNAME:Expenses` and `REFRESH-INTERVAL;VALUE=DURATION:PT6H`. That refresh interval is a hint some clients respect.

### Generation
`toICS(events, calName)` is a hand-written serializer of about 40 lines in `apps/api/src/calendar/ics.ts`. The format only needs:
- `VCALENDAR`/`VEVENT` blocks with `DTSTART;VALUE=DATE` and `DTEND;VALUE=DATE` (end date = start + 1 day)
- `DTSTAMP`
- text escaping of `\ ; , \n`
- line folding at 75 octets
- CRLF line endings

`ics.spec.ts` asserts escaping, folding (including a multi-byte `₦` at the fold boundary) and the all-day DTEND. It also round-trips the output through `node-ical` as a dev dependency.
- ponytail: no `ics` library. Switch to one if timed events or time zones are ever needed.

## API
| Method | Path | Auth | Result |
|--------|------|------|--------|
| GET | `/v1/calendar/events?from=YYYY-MM-DD&to=YYYY-MM-DD` | Bearer | `CalendarEvent[]`. The range can be at most 400 days, otherwise 400. |
| GET | `/v1/calendar/feed` | Bearer | `{enabled: boolean}`. The URL can't be shown again because only the hash is stored; the user regenerates it to see it. |
| POST | `/v1/calendar/feed` | Bearer | Creates a new token, or replaces the existing one. Returns `{url}` (shown once). |
| DELETE | `/v1/calendar/feed` | Bearer | 204. Disables the feed. |
| GET | `/v1/calendar/feed/:token.ics` | token in path | `text/calendar; charset=utf-8` |

## Data-model addition
- **`users.calendar_token_hash`**: `text unique null`. A null value means the feed is disabled.
