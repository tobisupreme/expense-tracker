# Expense Tracker — Product Requirements Document

Status: Draft v1 · 2026-11-03

## 1. Problem

Recurring bills (rent, utilities, subscriptions, contributions) and one-off bills are tracked today in a spreadsheet (`RecurringExpenses - Expenses.csv`). A spreadsheet does not tell you what is due soon or what you missed: as of 2026-11-03, 9 of the 13 rows in that file are already past their "Next Due Date", and nothing flagged them.

## 2. Goal

A multi-user web app where anyone can sign up, record one-off and recurring expenses, and get told — in the app and by email — what is coming up and what is past due.

### Success criteria
- A new user can import the existing CSV and see a correct Upcoming / Past Due dashboard in under 2 minutes.
- No due date passes without either an in-app past-due flag or an email (for users with a verified email).
- Marking an item paid takes one click from the dashboard.

## 3. Users

- **Individual**: tracks personal bills. Primary persona.
- Shared/household accounts are **out of scope** for v1 (each user's data is private).

## 4. Scope

### 4.1 In scope (v1)

**Accounts**
- Sign up / sign in with email + password, or Google OAuth.
- Email verification, password reset.
- Profile settings: name, timezone, reminder lead days (default 3), daily digest on/off.
- Delete account (hard-deletes all data).

**Expenses**
- Two kinds:
  - **Recurring**: amount, currency, schedule (preset or custom interval), next due date.
  - **One-off**: amount, currency, and either a future due date (behaves like a bill until paid) or already paid (logged spend).
- Fields: name, category, provider (free text), amount, currency, payment method, auto-renew flag (informational only), status, notes.
- Schedules: Weekly, Monthly, Quarterly, Biannual (every 6 months), Yearly, or Custom ("every N days/weeks/months/years").
- Statuses: **Active** (reminders on), **Paused** (schedule kept, no reminders, hidden from due lists), **Cancelled** (archived, read-only history).
- A recurring expense may have no next due date (e.g. imported without one). It is then shown in a "Needs a date" list and gets no reminders.

**Payments**
- **Mark paid**: records a payment (date paid, actual amount, defaults to expected) and, for recurring items, advances the next due date by one period. For one-offs, marks the expense settled.
- **Skip**: advances a recurring item one period without recording a payment (e.g. a free month).
- Payment history per expense; edit/delete a payment (deleting the latest payment does not rewind the due date — the user can edit the date manually).

**Reminders**
- **In-app dashboard** with three sections:
  - **Past due**: active items with a due date before today (user's timezone). For recurring items, shows how many periods were missed.
  - **Due today**.
  - **Upcoming**: due within the user's lead days.
- **Daily email digest**: one email per user per day at 08:00 local time, sent only if there is at least one past-due, due-today or upcoming item. Contains the same three sections with a link to the app.
- Auto-renew items are treated the same as manual ones: they show as due and need "Mark paid".

**Organisation**
- User-defined categories, seeded on signup with: Housing, Utilities, Finance, Health, Subscriptions, Other. Rename, add, delete (deleting reassigns to "Other").
- User-defined payment methods, seeded with: Bank Transfer, Debit Card, Credit Card, Cash, Other.
- Expense list with filter (status, category, kind) and sort (due date, amount, name).

**Calendar** (`spec/calendar.md`)
- **In-app calendar** with month, week and agenda views. It shows:
  - projected due dates
  - every missed occurrence, in red
  - payments on the day they were paid
- Mark paid / Skip work from the calendar's earliest unpaid occurrence.
- **Private ICS subscription URL** for Google, Apple and Outlook.
  - Opt-in, read-only, and can be regenerated.
  - Covers the next 12 months of due dates plus 90 days of payments.

**User analytics** (`spec/analytics.md` §1)
- A per-user analytics page with one currency at a time and no FX conversion. It shows:
  - KPIs
  - spend per month (recurring vs one-off)
  - spend by category
  - committed recurring cost
  - a 90-day forecast
  - top providers
  - expected vs actual amounts
- The dashboard keeps a small totals card: monthly and annual committed cost per currency.

**Admin analytics** (`spec/analytics.md` §2)
- An admin-only page. Admins are listed in the `ADMIN_EMAILS` env var.
- It shows product health:
  - users and signups
  - DAU/WAU/MAU
  - activation funnel
  - imports vs manual entry
  - digest emails sent/failed
  - bot-protection counts
- Aggregates only. Admins never see an individual user's data.

**Email policy** (`spec/email-policy.md`)
- **Normalisation**: emails are lowercased and `+tags` stripped, plus the Gmail dot and `googlemail.com` rule. `TesT+account1@example.com` resolves to `test@example.com`.
  - The normalised form is the unique identity.
  - Mail is sent to the address as typed.
- **Disposable domains**: blocked at signup by default, with an admin toggle to allow them.
  - Bundled domain list plus admin block/allow overrides.
  - Existing accounts are never affected.

**Marketing site & SEO** (`spec/marketing-site.md`)
- A public static Astro site on the apex domain: home, features, FAQ, privacy, terms. It also covers the privacy policy and homepage URLs Google OAuth requires.
- Technical SEO: canonical URLs, sitemap, Open Graph tags, JSON-LD.
- The app and API are kept out of search indexes.
- Natural links back to the site from the digest email and calendar feed.
- An off-site backlink launch checklist.

**Bot protection** (`spec/turnstile.md`)
- Cloudflare Turnstile on register, login, forgot-password and resend-verification.
- **Fails open** if Cloudflare is unreachable, with the rate limiter as the backstop.

**CSV import**
- Upload a CSV in the existing spreadsheet's column format → preview with per-row validation → confirm import.
- Rows matching an existing expense (same name, amount and currency) are flagged as possible duplicates and start unticked.

**CSV export**
- Expenses (in a re-importable format) and payment history, downloaded from Settings.
- See `spec/csv-import.md`.

### 4.2 Out of scope (v1)
- Shared/household accounts, roles.
- Push notifications, SMS, Telegram/WhatsApp.
- Third-party product analytics (PostHog, GA); admin analytics are first-party SQL.
- Blog, free public tools and user-shareable pages. The site can host tools later as Astro islands.
- FX conversion, budgets, bank sync, receipt uploads.
- Native mobile apps (the web app must be responsive).

## 5. Non-functional requirements
- **Independent deployment**: the marketing site (static Astro), web client (static SPA) and API (NestJS) build, version and deploy separately. Any one can be redeployed without the others.
- **Portable hosting**: runs on a PaaS (managed Postgres + Node host + static host) **or** on a single VPS via Docker Compose. No vendor-specific runtime APIs.
- **Security**: hashed passwords (argon2id), per-user data isolation enforced in every query, Turnstile + rate limiting on unauthenticated auth endpoints, HTTPS only in production.
- **Privacy**: admin analytics are aggregate-only.
- **Correctness of dates**: due dates are calendar dates (no time), evaluated in the user's timezone.
- **Money**: stored as integer minor units + ISO 4217 currency code; never floats.

## 6. Decisions made on your behalf (override if wrong)
| # | Decision | Rationale |
|---|----------|-----------|
| D1 | Monthly schedules anchored to the original day; short months clamp to the last day (31 Jan → 28 Feb → 31 Mar). | Matches how bills actually behave. |
| D2 | Past-due recurring items show as **one** row with "N periods missed", not N rows. Paying advances one period at a time. | Keeps the dashboard readable; catching up = click Mark paid N times (or Skip). |
| D3 | Digest goes out at 08:00 in the user's timezone; timezone auto-detected from the browser on signup. | Sensible default; configurable later if asked. |
| D4 | Reminder emails are only sent to verified email addresses. | Deliverability + abuse prevention. |
| D5 | Web and API on sibling subdomains (e.g. `app.example.com`, `api.example.com`). | Lets the refresh-token cookie be `SameSite=Lax` and avoids third-party cookie blocking. |
| D6 | ORM: Prisma. Validation: Zod schemas shared between web and API. | One source of truth for the API contract. |
| D7 | Google sign-in with an email matching an existing verified account links to that account. | Avoids duplicate accounts. |
| D8 | Admins come from the `ADMIN_EMAILS` env var rather than a role table. | There's one admin (you); no admin-management UI is needed. |
| D9 | Charts use Recharts. | The most common React chart library; it covers bar, line and stacked charts. |
| D10 | Turnstile isn't applied to Google OAuth or to token-based endpoints. | They already have a stronger check (Google, or a secret token). |
| D11 | Registering an email that normalises to an existing account returns 409. | Register logs the user in immediately, so it can't hide which emails exist. Turnstile and rate limiting make probing expensive. |
| D12 | The ICS feed lists every occurrence as its own event instead of using RRULE. | RRULE skips the 31st in short months, while we clamp to the month's last day, so every calendar shows exactly the app's dates. |
| D13 | The ICS feed is a secret-URL subscription, not a Google Calendar API sync. | Works with every calendar app and needs no extra OAuth scopes. The trade-off is that the calendar app controls refresh (Google can take up to 24 hours). |
| D14 | Postgres only: no Redis in v1. Tokens live in Postgres, rate-limit counters in memory, and there's a single API instance. | Fewer services to run. Token revocation shares a transaction with password reset. Redis is added for the throttler only when scaling beyond one instance. |
| D15 | The marketing site is a separate Astro app on the apex domain, and the app/API are noindexed. | Static HTML with zero JS is the easiest thing for search engines to rank. Marketing changes never redeploy the app. |

## 7. Milestones
1. **M1 — Skeleton**: monorepo, Docker Compose (Postgres, Mailpit), API health check, web shell, CI build for both apps.
2. **M2 — Auth**: email/password, verification, reset, Google OAuth, Turnstile, email normalisation and disposable-domain policy, settings.
3. **M3 — Expenses & payments**: CRUD, schedules, mark paid / skip, history, categories, payment methods.
4. **M4 — Dashboard, reminders & calendar**: due lists, daily digest job, in-app calendar, ICS feed.
5. **M5 — CSV import/export & analytics** (user + admin).
6. **M6 — Marketing site**: Astro pages, technical SEO, noindex on app/API.
7. **M7 — Deploy**: PaaS guide + VPS compose file, production hardening, Search Console.

## 8. Spec index
- [`spec/architecture.md`](spec/architecture.md) — repo layout, stack, deployment
- [`spec/data-model.md`](spec/data-model.md) — tables, constraints
- [`spec/api.md`](spec/api.md) — REST endpoints, auth flow
- [`spec/recurrence-and-reminders.md`](spec/recurrence-and-reminders.md) — due-date math, dashboard buckets, digest job
- [`spec/csv-import.md`](spec/csv-import.md) — import/export format, mapping, duplicates
- [`spec/web.md`](spec/web.md) — screens and client behaviour
- [`spec/turnstile.md`](spec/turnstile.md) — bot protection
- [`spec/email-policy.md`](spec/email-policy.md) — email normalisation, disposable domains
- [`spec/calendar.md`](spec/calendar.md) — in-app calendar, ICS feed
- [`spec/marketing-site.md`](spec/marketing-site.md) — public site, SEO, backlinks
- [`spec/analytics.md`](spec/analytics.md) — user and admin analytics
