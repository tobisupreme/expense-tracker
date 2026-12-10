# Web Client Spec (React + Vite)

## Principles
- TanStack Query owns all server state, so there's no Redux or Zustand.
  - Mutations (pay, skip, edit) invalidate the `dashboard` and `expenses` queries.
- Forms use controlled components with the shared Zod schemas, through `zod.safeParse` on submit.
  - ponytail: no form library. Add react-hook-form if the forms grow beyond the expense form.
- Inputs are native: `<input type="date">`, `<select>` and `<input inputmode="decimal">` for amounts.
- The layout is responsive and mobile-first. Accessibility basics are required: labels on every input, visible focus, and status that isn't conveyed by color alone (badges carry text).
- On phones and tablets, navigation is a floating glass pill at the bottom (Home, Expenses, Calendar, More), with Add as a separate blue circle on its right. It's hidden on the add/edit form.
- It installs as a web app: `public/manifest.webmanifest` (standalone, short name "Expenses") with the "bill run" icon (for the festive season, today wears a Santa hat under falling snow; revert this commit in January). `favicon.svg` is the source; the PNGs (192, 512, maskable 512, 180 apple-touch, 32 favicon) are rendered from it. `viewport-fit=cover` lets the page run under the home indicator, so anything fixed to the bottom pads with `env(safe-area-inset-bottom)`.

## Auth handling
- The access token is held in memory in a module-level variable.
- On app load, the client calls `POST /auth/refresh`. Success means the user is logged in. A 401 sends them to `/login`.
- The fetch wrapper:
  - attaches the Bearer token
  - retries once after a refresh when it gets a 401
  - sends `credentials: 'include'` on calls to `/auth/*`
- `/auth/callback` is the landing route after Google OAuth. It calls refresh and then goes to `/`.

## Routes
| Route | Screen |
|-------|--------|
| `/login`, `/register`, `/forgot-password`, `/reset-password?token=`, `/verify-email?token=` | Auth screens. Login also has a "Continue with Google" button. Register, login and forgot-password include the Turnstile widget (`turnstile.md`). On register, a 422 disposable-email error is shown on the email field. |
| `/` | **Dashboard** |
| `/expenses` | Expense list |
| `/expenses/new`, `/expenses/:id/edit` | Expense form |
| `/expenses/:id` | Expense detail with payment history |
| `/payments` | All payments (history), filterable by month |
| `/import` | CSV upload → preview → commit |
| `/calendar` | Calendar with month, week and agenda views (`calendar.md`) |
| `/analytics` | User analytics (`analytics.md` §1) |
| `/admin` | Admin analytics, plus a **Settings** tab with:<br>- the "Allow disposable email addresses" switch<br>- the domain override table (add a block/allow domain, remove it)<br>- an "address checker" input<br><br>Shown only when `me.isAdmin`; the API enforces access too. |
| `/settings` | Profile, timezone, lead days, digest toggle, the period the dashboard opens on, data export (expenses CSV, payments CSV), calendar feed (enable/copy/regenerate/disable), password, categories, payment methods, delete account |

## Dashboard
- A banner appears if the email is unverified: "Verify your email to get reminders · Resend". Clicking Resend opens a small dialog with the Turnstile widget.
- The **Past due** section is shown first and styled red. Each row shows:
  - name, provider, amount
  - "due 1 Oct · 2 periods missed"
  - **Mark paid** and **Skip** buttons (Skip is for recurring items only)
- **Due today** and **Upcoming** have the same row layout.
- **Needs a date** rows have a "Set date" button that opens an inline date input.
- The **To pay** header has a **This week · Two weeks · This month** toggle. It changes the view for that visit only; Settings → Dashboard sets what it opens on. The heading, headline and Spent card follow it. Weeks start on the browser locale's first day.
- **Spent** shows what was paid from the start of the period to today, per currency, split into "on bills" and "one-off".
- The "Committed every month" card shows monthly and annual amounts for each currency, for repeating bills only.
- The empty state offers "Add an expense" and "Import CSV" buttons.

## Mark paid
- One click pays today at the expected amount.
- It shows an "Undo" toast for 5 seconds. Undo calls `DELETE /payments/:id?undo=true`, which restores the due date on the server with its anchor intact.
- A secondary "Pay with details…" link opens a dialog to set the date and actual amount.

## Expense form
- **Kind** toggle: Repeats / One-off. It's on the edit form too: switching shows what happens (the schedule is dropped, payments stay; a paid one-off turned repeating needs a new due date). A paid one-off shows its paid date read-only.
- **Recurring** fields:
  - a schedule select (Weekly, Monthly, Quarterly, Biannual, Yearly, Custom…). Custom shows "Every [N] [days|weeks|months|years]".
  - the next due date
  - a preview line: "Next: 1 Dec, 1 Jan, 1 Feb"
- **One-off**: "Already paid on [date]", "Due on [date]" or "Not sure when yet". Already paid saves with "Log expense".
- The quick-add sheet (mobile) has the same toggle and choices, and the same one-line summary as the form.
- Category and payment method selects include an "+ Add new" option.
- Currency is a select of common codes plus free entry, and defaults to the last used currency.

## Build & deploy
- Not indexed: `robots.txt` disallows everything and `index.html` has `<meta name="robots" content="noindex">`. The footer links to the site's `/privacy` and `/terms` (`SITE_URL`).
- `VITE_SITE_URL` is set at build time for those footer links.
- `VITE_API_URL` and `VITE_TURNSTILE_SITE_KEY` are required at build time.
- `pnpm --filter web build` outputs to `dist/`.
- Static hosts need an SPA fallback to `index.html`. In the Docker image, the Caddy config `try_files {path} /index.html` handles this.
