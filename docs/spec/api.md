# API Spec (NestJS, REST, JSON)

- Base path: `/v1`.
- Auth: `Authorization: Bearer <access JWT>` on every endpoint except `/v1/auth/*`, `/v1/health` and `/v1/calendar/feed/:token.ics`.
- Every request body and response is validated against the Zod schemas in `packages/shared`.
- Money in payloads: `{ amountMinor: number, currency: "NGN" }`. `amountMinor` is a JSON number; values stay within `Number.MAX_SAFE_INTEGER`.
- Dates use `YYYY-MM-DD` and timestamps use ISO 8601.
- Every response carries `X-Robots-Tag: noindex` (see `marketing-site.md`).
- Errors use the standard Nest error body: `{ statusCode, message, error }`. Validation errors set `message` to an array of `{ path, message }`.
- Resources owned by another user return `404`, never `403`, so their existence isn't revealed.

## Auth flow
- **Access token**: a JWT valid for 15 minutes containing `{ sub: userId }`. It's returned in the response body, and the client keeps it in memory only.
- **Refresh token**: 32 random bytes, stored hashed. It's sent as an `httpOnly; Secure; SameSite=Lax; Path=/v1/auth` cookie and is valid for 30 days.
  - It rotates on every refresh. A rotated token stays usable for 30 seconds, so two tabs refreshing at once don't log each other out.
  - After those 30 seconds, reusing a rotated token revokes all of that user's tokens, because it was probably stolen.
  - Logout and password reset revoke tokens immediately, with no grace window.
- Rate limiting: `@nestjs/throttler` allows 10 requests per minute per IP on `/v1/auth/*`.
- Turnstile: `register`, `login`, `forgot-password` and `resend-verification` need a `turnstileToken` field in the body. See `turnstile.md`.
- Email handling: every incoming email is normalised before lookup. Register also checks disposable domains and returns 422 when one is blocked. See `email-policy.md`.

| Method | Path | Body | Result |
|--------|------|------|--------|
| POST | /auth/register | `{email, password(min 10), name, timezone, turnstileToken}` | 201 `{accessToken, user}` + cookie. Sends a verification email. Returns 422 for a disposable domain. Returns 409 if the normalised email already exists. |
| POST | /auth/login | `{email, password, turnstileToken}` | 200 `{accessToken, user}` + cookie |
| POST | /auth/refresh | — (cookie) | 200 `{accessToken, user}` + rotated cookie |
| POST | /auth/logout | — | 204. Revokes the refresh token and clears the cookie. |
| POST | /auth/verify-email | `{token}` | 204 |
| POST | /auth/resend-verification | `{turnstileToken}` (auth) | 204 |
| POST | /auth/forgot-password | `{email, turnstileToken}` | 204 always, so emails can't be enumerated |
| POST | /auth/reset-password | `{token, password}` | 204. Revokes all refresh tokens. |
| GET | /auth/google?tz= | — | 302 to Google. `tz` (the browser timezone) is stored in the state cookie and used if this creates a new account. |
| GET | /auth/google/callback | — | Sets the cookie, then 302 to `${WEB_ORIGIN}/auth/callback`. The web app then calls `/auth/refresh`. |

## Me
| GET | /me | → user, including `isAdmin` |
| PATCH | /me | `{name?, timezone?, leadDays?, digestEnabled?, dashboardRange?}`. `dashboardRange` (`week\|two_weeks\|month`, default `month`) is the period the dashboard opens on. |
| POST | /me/password | `{currentPassword?, newPassword}` (`currentPassword` is required if one is set) |
| DELETE | /me | `{confirm: "DELETE"}`. Deletes the user and cascades to all their data. |

## Categories / Payment methods
Both resources have the same shape: `GET /categories`, `POST {name}`, `PATCH /:id {name}`, `DELETE /:id`, and the same for `/payment-methods`.
- Deleting a category moves its expenses to the user's "Other" category, creating it if it's missing. Deleting a payment method sets the field to null on its expenses.

## Expenses
`Expense` response:
```json
{
  "id": "…", "kind": "recurring", "name": "Rent",
  "category": {"id":"…","name":"Housing"}, "provider": "Landlord Ltd",
  "amountMinor": 12000000, "currency": "NGN",
  "paymentMethod": {"id":"…","name":"Bank Transfer"},
  "autoRenew": true, "status": "active", "notes": null,
  "schedule": {"unit":"month","count":1,"anchorDay":1,"endsOn":null},
  "nextDueDate": "2026-10-01",
  "missedPeriods": 2,
  "monthlyEquivalentMinor": 12000000,
  "settledAt": null
}
```
`missedPeriods` and `monthlyEquivalentMinor` are computed values; see `recurrence-and-reminders.md`.

| Method | Path | Notes |
|--------|------|-------|
| GET | /expenses | Query: `status`, `kind`, `categoryId`, `q`, `sort=nextDueDate\|amount\|name`, `order`. No pagination in v1. |
| POST | /expenses | `kind`, `name`, `amountMinor`, `currency`, plus optional fields. Recurring needs `schedule{unit,count}`, with an optional `endsOn` (its last due date, not before `nextDueDate`); `nextDueDate` is optional and `anchorDay` is derived from it. One-off takes either `nextDueDate` (its due date), or `paidOn` (logged spend: creates a payment and sets `settledAt`). |
| GET | /expenses/:id | |
| PATCH | /expenses/:id | Any field. Changing `nextDueDate` resets `anchorDay`. `kind` converts the expense:<br>- **to one-off:** the schedule and `anchorDay` are cleared and `autoRenew` turns off. Payments are kept. A `schedule` is rejected.<br>- **to recurring:** `schedule` is required (400 otherwise) and `settledAt` is cleared. A paid one-off without a new `nextDueDate` ends up with none ("Needs a date"). |
| DELETE | /expenses/:id | Hard delete that cascades to payments. The UI suggests "Cancel" instead. |
| POST | /expenses/:id/pay | `{paidOn?=today, amountMinor?=expected, note?}`. Recurring: creates a payment with `forDueDate=nextDueDate` and advances one period. One-off: creates a payment and sets `settledAt`. Returns `{expense, payment}`. Returns 409 if the expense is cancelled, settled, or has no due date. |
| POST | /expenses/:id/skip | Recurring only. Advances one period. Returns the expense. |

- ponytail: no pagination. Add cursor pagination when one user has more than a few hundred expenses.

## Payments
| GET | /payments | Query: `expenseId?`, `from?`, `to?`. Sorted by `paidOn` descending. |
| PATCH | /payments/:id | `{paidOn?, amountMinor?, note?}` |
| DELETE | /payments/:id | Does not rewind the due date. |
| DELETE | /payments/:id?undo=true | The Mark paid "Undo". If nothing has moved since the payment, it restores the covered due date (or un-settles a one-off). The month-end anchor is kept. |

## Dashboard
`GET /dashboard?range=&weekStart=` returns:
```json
{
  "today": "2026-11-03",
  "range": "month",
  "periodStart": "2026-11-01",
  "periodEnd": "2026-11-30",
  "upcomingDays": 27,
  "pastDue":   [Expense],
  "dueToday":  [Expense],
  "upcoming":  [Expense],
  "needsDate": [Expense],
  "totals": [{"currency":"NGN","monthlyMinor":…, "annualMinor":…}],
  "spent":  [{"currency":"NGN","totalMinor":…, "billsMinor":…, "oneOffMinor":…}]
}
```
- `today` is evaluated in the user's timezone. See `recurrence-and-reminders.md` for the bucket rules.
- `range` is `week`, `two_weeks` (this week and next) or `month`. Without it, the user's `dashboardRange` is used.
- `weekStart` is the locale's first day of the week, `1` (Monday) to `7` (Sunday), default `1`. The web app reads it from `Intl.Locale` weekInfo. Months always run from the 1st.
- `upcoming` looks ahead to `periodEnd`, or `leadDays` if that is further, so everything the digest mentions also shows.
- `spent` sums payments with `paidOn` from `periodStart` to today, split by the kind of expense they were paid on. `totals` covers repeating bills only.

## Analytics
See `analytics.md`:
- `GET /analytics/summary`
- `GET /analytics/forecast`
- `GET /analytics/currencies`
- `GET /admin/metrics` (requires `AdminGuard`)

## Calendar
See `calendar.md`:
- `GET /calendar/events`
- `GET`/`POST`/`DELETE` on `/calendar/feed`
- `GET /calendar/feed/:token.ics`: no Bearer auth; the token in the path is the credential.

## Admin settings
See `email-policy.md`:
- `/admin/settings`: the disposable-email toggle
- `/admin/email-domains`: block/allow overrides and the address checker

## Import
| POST | /import/preview | JSON `{csv: string}` (the file's text, max 1 MB). There's no multipart and no upload middleware. Returns `{rows:[{line, data, errors[], warnings[], duplicateOf: expenseId\|null, selected: boolean}], newCategories[], newPaymentMethods[]}`. Writes nothing. |
| POST | /import/commit | `{rows:[ExpenseCreate]}`: the edited rows from the preview. Runs in one transaction, sets `source='import'` on the created expenses, and returns `{created: n}`. |

## Export
- `GET /export/expenses.csv`
- `GET /export/payments.csv`

See `csv-import.md`.

## Health
`GET /health` returns `{status:"ok", db:"ok"}`. No auth is required. Used by Docker and the PaaS health checks.
