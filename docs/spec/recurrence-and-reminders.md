# Recurrence & Reminders

All of these functions live in `packages/shared/recurrence.ts`. They are pure and work on calendar dates (`YYYY-MM-DD`) with no time or timezone. Unit tests here are mandatory, since the date math is the riskiest code in the app.

## Advancing a due date
`advance(date, unit, count, anchorDay) → date`
- `day`: add `count` days.
- `week`: add `7 × count` days.
- `month`: add `count` months, then set the day to `min(anchorDay, daysInMonth)`.
- `year`: add `count` years, with the same clamping. 29 Feb anchors give 28 Feb in non-leap years.

`anchorDay` is set from `nextDueDate.day` whenever the user sets a due date. That keeps clamping from drifting: 31 Jan → 28 Feb → **31** Mar, not 28 Mar.

## Ending a schedule
A recurring expense can have an end: `schedule.endsOn`, the last date it can fall due (inclusive). Without one it repeats until it's paused or cancelled.
- The form asks "Does it end?": never, after N payments, or on a date. "After N payments" is stored as a date: `lastOfPayments(nextDueDate, schedule, N)`, the Nth due date counting the next one as the 1st. Example: monthly from 31 Jan, 3 payments → ends 31 Mar.
- `nextDue(date, schedule)` is `advance` that returns null past the end. Paying or skipping the last due date settles the expense (`settledAt` set, `nextDueDate` stays on that last date) instead of moving it. It then drops out of buckets, reminders, the calendar and committed totals, and shows as "Finished".
- `occurrences` stops at the end, so projections and missed periods never count dates past it.
- Undoing the last payment unsettles it. Giving a finished expense a later end (or none) reopens it at the next date.
- The end can't come before the next due date (400), and a new due date can't come after the end.

## Missed periods
`missedPeriods(nextDueDate, today, schedule)` counts the due dates `d` in the sequence starting at `nextDueDate` where `d < today`. It's 0 if `nextDueDate >= today`.

Example: Rent, monthly, due 2026-10-01, today 2026-11-03. The due dates 10-01 and 11-01 are both before today, so the result is **2**. The dashboard shows "Rent — past due since 1 Oct · 2 periods".

- ponytail: a loop over periods, bounded at 1000 iterations (a daily schedule left alone for ~3 years). Switch to a closed-form calculation if that bound is ever hit.

## Monthly equivalent (for totals)
`monthlyEquivalent(amountMinor, unit, count)` returns `amount × periodsPerYear / 12`, rounded to an integer.
- `periodsPerYear` is 365/count for days, 52/count for weeks, 12/count for months and 1/count for years.
- Annual cost is `amount × periodsPerYear`, rounded to an integer. Computing it directly avoids compounding the monthly rounding. This replaces the CSV's "Annual Cost" column.

## Dashboard buckets
Computed with `today = now in user.timezone`. Only `status = active`, unsettled expenses are included.
| Bucket | Rule | Sort |
|--------|------|------|
| pastDue | `nextDueDate < today` | oldest first |
| dueToday | `nextDueDate = today` | name |
| upcoming | `today < nextDueDate ≤ today + leadDays` | soonest first |
| needsDate | `nextDueDate is null` and (recurring, or one-off not settled) | name |

Paused and cancelled expenses never appear. Auto-renew items are bucketed the same as any other expense.

The dashboard's Upcoming list uses `max(leadDays, 7)`, so the screen always shows at least a week ahead. The email uses `leadDays` exactly.

## Daily digest job
- Uses `@Cron('0 * * * *')`, which fires hourly at minute 0.
- On each run:
  1. Select users where `digest_enabled` is true, `email_verified_at` is not null, and the local hour in `timezone` is 8.
     - ponytail: this hour filter runs in SQL via `extract(hour from now() at time zone timezone) = 8`. Users in half-hour timezones get the email at 08:30, which is acceptable.
  2. For each user, compute the buckets (excluding needsDate). If all of them are empty, skip the user.
  3. `INSERT INTO reminder_log (user_id, digest_date=local today, status='sent') ON CONFLICT DO NOTHING`. If no row was inserted, another instance or a retry already handled this user, so skip them.
  4. Send the email. If sending fails, set the row's status to `failed` and log the error. The row stays, so admin analytics count the failure and nothing retries.
     - ponytail: a failed digest is dropped for that day. Add retries via a queue if delivery reliability becomes an issue.
- Email content:
  - Subject: `"2 past due, 1 due today, 3 upcoming"`.
  - Body: sections with each expense's name, amount, due date and missed-period count, plus a "Open dashboard" link to `WEB_ORIGIN`.
  - Format: plain HTML with no template engine; a text alternative is included.
  - Footer: `Expense Tracker · <SITE_URL>` and a link to manage reminders (app settings).
- The job is exposed as a service method. `POST /v1/dev/digest` sends **the calling user's** digest immediately, ignoring the 08:00 rule and the once-a-day dedupe. It returns 404 in production and is meant for testing with Mailpit.
- The same hourly run deletes refresh and email tokens that expired more than a day ago.
