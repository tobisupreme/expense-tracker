# Analytics

There are two separate dashboards:
- **User analytics**: each user's own money.
- **Admin analytics**: product health, made of aggregates only.

Admins never see another user's expenses, names or amounts.

## 1. User analytics (`/analytics`)
This replaces the v1 "Insights" section.

### Currency
There's no FX conversion, so every chart shows **one currency at a time**.
- A currency switcher appears only when the user has more than one currency.
- It defaults to the currency with the most active expenses.

### Range
- Presets: 3 months, 6 months, 12 months (the default), and year-to-date. There's also a custom from/to month range.
- Ranges are always whole months, evaluated in the user's timezone.

### Panels
| # | Panel | Chart | Source |
|---|-------|-------|--------|
| 1 | KPI row | Stat tiles | Covers the range:<br>- total spent<br>- average spent per month<br>- monthly committed recurring cost (now)<br>- on-time payment rate (`paidOn <= forDueDate`) |
| 2 | Spend per month | Stacked bars: recurring vs one-off | payments |
| 3 | Spend by category | Horizontal bars, sorted descending | payments joined to expenses |
| 4 | Committed recurring cost by category | Horizontal bars | active recurring expenses, `monthlyEquivalent` |
| 5 | Forecast: next 90 days | Bars per week | Projected from active schedules using `advance()`. Shows what's due, and includes past-due amounts in week 0. |
| 6 | Top providers | Table: provider, payments, total | payments |
| 7 | Expected vs actual | Table of recurring expenses where the actual average differs from the expected amount by more than 5% | payments vs `amount_minor` |

- **Chart library**: Recharts. Charts have no entrance animation, and every chart has a "Show as table" view.
- **Aggregation**: user panels aggregate the user's payments in TypeScript. Admin panels use SQL `COUNT`/`GROUP BY`.
- **Visual conventions**: the chart conventions from the `dataviz` skill are applied at build time (palette, light/dark, tooltips).
- **Empty state**: "Mark a few payments to see trends", with a link to the dashboard.

### API
| Method | Path | Returns |
|--------|------|---------|
| GET | `/v1/analytics/summary?from=YYYY-MM&to=YYYY-MM&currency=NGN` | `{kpis, spendByMonth:[{month, recurringMinor, oneOffMinor}], spendByCategory:[{categoryId, name, totalMinor}], committedByCategory:[…], topProviders:[{provider, count, totalMinor}], expectedVsActual:[{expenseId, name, expectedMinor, actualAvgMinor}]}` |
| GET | `/v1/analytics/forecast?days=90&currency=NGN` | `{weeks:[{weekStart, totalMinor, items:[{expenseId, name, dueDate, amountMinor}]}]}` |
| GET | `/v1/analytics/currencies` | `[{currency, activeExpenses}]` |

The summary is one endpoint, so the page needs one request. Each panel is a SQL aggregate scoped by `user_id`. The forecast is computed in TypeScript from the schedules.
- ponytail: aggregates are computed live, with no rollup tables. Add materialized monthly rollups if a single user's history makes the summary query take more than 200 ms.

## 2. Admin analytics (`/admin`)

### Who is an admin
- `ADMIN_EMAILS` is a comma-separated env var. Each entry is normalised and compared with `users.email_normalized`.
- `AdminGuard` checks that the user's email is in the list *and* `email_verified_at` is set.
- `GET /me` returns `isAdmin: true` for admins, and the web app shows the Admin nav item only to them.
- ponytail: admins come from the env var, with no role table. Add `users.role` if admins ever need to be managed in the UI.

### Panels (range: last 30 days by default, or 7/30/90)
| Panel | Chart | Source |
|-------|-------|--------|
| KPIs | Stat tiles | - total users<br>- % verified<br>- DAU / WAU / MAU<br>- signups in range |
| Signups per day | Line | `users.created_at` |
| Active users per day | Line | `user_activity` |
| Signup method | Stat tiles: password vs Google | `users.password_hash` / `google_sub` |
| Activation | Funnel bars: signed up → added ≥1 expense → marked ≥1 paid | users, expenses, payments |
| Expenses created by source | Stacked bars per day: manual vs import | `expenses.created_at`, `source` |
| Digest emails | Stacked bars per day: sent vs failed | `reminder_log.status` |
| Bot protection | Stat tiles: Turnstile rejects, fail-opens and disposable-email rejects in range | `security_events` |

### API
| Method | Path | Returns |
|--------|------|---------|
| GET | `/v1/admin/metrics?days=30` | `{kpis, signupsByDay, activeByDay, signupMethod, funnel, expensesBySource, digests, turnstile}` |

Every query is a `COUNT`/`GROUP BY` over the whole table, and no row-level user data is returned.

## Data-model additions
These are also added to `data-model.md`.
- **`user_activity(user_id, day date, pk(user_id, day))`**:
  - Upserted on `POST /auth/refresh` and `POST /auth/login` with `ON CONFLICT DO NOTHING`.
  - This gives DAU/WAU/MAU without logging every request.
- **`expenses.source`**: `enum('manual','import')`, default `manual`.
- **`reminder_log.status`**: `enum('sent','failed')`.
- **`security_events(id, kind enum('turnstile_reject','turnstile_fail_open'), created_at)`**:
  - Has no user id or IP; it's counts only.
  - ponytail: an append-only table with no pruning. Add a 90-day delete in the hourly cron if it grows.
