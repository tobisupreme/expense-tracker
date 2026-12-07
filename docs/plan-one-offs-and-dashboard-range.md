# Plan: one-off expenses and the dashboard range

Status: approved and implemented · 2026-12-07
UI: Doop canvas `mrdsxVMGaK`, page **"One-offs + dashboard range — plan"**

| Frame | Shows |
|---|---|
| 1a · Quick-add — Repeats | **Repeats \| One-off** toggle at the top of the sheet; summary line under the pickers |
| 1b · Quick-add — One-off, already paid | One-off mode: "Already paid ▾" status pill, date pill, **Log expense** |
| 2a · Dashboard mobile — Two weeks | Range toggle set to **Two weeks**: "To pay these two weeks", ending Sun 20 Dec, and "Spent these two weeks" |
| 2b · Dashboard desktop — This month | Range toggle set to **This month**, beside the "To pay this month" heading |
| 3 · Edit expense — switching to one-off | Edit form with the Repeats/One-off toggle and the note shown when you switch |
| 4 · Settings — Dashboard | The "Dashboard opens on" setting |

New canvas components: `Segmented`, `PickerPill`, `BillRow`.

## Decisions
1. **Ranges follow the calendar.** The options are **This week**, **Two weeks** (this week plus next week) and **This month**. There is no pay schedule.
2. **The week starts where the user's locale says.** We detect it in the browser and send it with the dashboard request.
3. **The Spent card follows the range.** It covers the start of the period to today.
4. **Settings decides the default view; the toggle is per visit.** The default is This month.
5. **The edit form gets the Repeats / One-off toggle.** An expense can switch between the two kinds.

### Where the toggle lives
It sits in the header of the **"To pay"** section:
- **Desktop (2b):** right-aligned on the same line as the heading ("To pay this month").
- **Mobile (2a):** full width under the heading and its subline, just above the list.

It changes the view for that visit only. **Settings → Dashboard → "Dashboard opens on"** sets what the dashboard shows when it loads. This keeps one clear place for the preference, and exploring the toggle never silently changes your default.

---

## What we found
- **One-offs already work end to end in the API**, with either a due date or `paidOn`. The UI hides them:
  - The add form treats One-off as a "How often?" chip.
  - The quick-add sheet buries it in the "Monthly ▾" select and never sends `paidOn`.
  - The edit form can't convert between the two kinds.
- **The dashboard only describes repeating bills**, and its horizon is hard-coded to `max(leadDays, 7)`.

## UI changes

### 1. One-off as a first-class choice (add and edit)
- **Shared:** a new `Segmented` control in `ui.tsx`, built from radio inputs styled as a pill track. The dashboard and Settings use it too.
- **Quick-add sheet** (`QuickAddSheet.tsx`):
  - Put **Repeats | One-off** under the title.
  - In One-off mode, the "How often" pill becomes a status pill: **Already paid** (the default), **Due on a date** or **Not sure yet**.
  - The date pill becomes "paid on" or "due on" to match.
  - Already paid sends `paidOn`, and the button reads **Log expense**.
  - A one-line summary sits under the pickers. Move its logic out of `ExpenseForm.tsx` into `expense-bits.tsx` so both screens share it.
- **Add form:**
  - Put the same toggle above "How often?" and drop One-off from the chips.
  - The summary says **once** for one-offs. A one-off that's already paid also shows "Counts towards: <period>".
- **Edit form** (frame 3):
  - **Toggle:** the same toggle, preset to the expense's current kind.
  - **Switching repeating → one-off:** a note says "Was every 6 months. Saving as one-off drops the schedule. Your N past payments stay in its history."
  - **Switching one-off → repeating:** "How often?" becomes required. A paid one-off is marked unpaid again and needs a next due date; without one it goes to "Needs a date".
  - **A one-off that's already paid:** the paid date shows read-only, with "Undo the payment in its history to change this."

### 2. Dashboard range toggle
- Add a `Segmented` control with **This week · Two weeks · This month** to the To pay header (see "Where the toggle lives").
- The query key is `['dashboard', range ?? 'default']`. Leaving `range` out means "use my Settings default".
- The heading, headline subtitle and Spent card follow the range:
  - **This week:** "To pay this week", "Spent this week".
  - **Two weeks:** "To pay these two weeks", plus the end date ("to Sun 20 Dec"); "Spent these two weeks".
  - **This month:** "To pay this month", "Spent this month".
- The blue 10-day band stays as it is.
- **Week start:** read it from the user's locale and send it with each request. Fall back to Monday if the browser can't tell us.

  ```ts
  const locale = new Intl.Locale(navigator.language);
  const weekStart = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
  ```

  `getWeekInfo()` works in Chrome and Edge 130+, Safari 17+ and Firefox 153+; Chrome 99–129 has the `weekInfo` getter instead ([caniuse](https://caniuse.com/mdn-javascript_builtins_intl_locale_getweekinfo), [MDN](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Locale/getWeekInfo)). It isn't stored: it belongs to the device, and the email digest doesn't use it.

### 3. Summary that includes one-offs
- **Spent card:**
  - Covers the start of the period to today.
  - One block per currency: the total, plus a split bar for **on bills** vs **one-off**.
  - Sits above "Committed every month".
- "Committed every month" gets the caption **Repeating bills only**.

### 4. Settings → "Dashboard" (frame 4)
- A new section in `Settings.tsx`, placed after "Profile & reminders".
- It holds one setting, **Dashboard opens on**: This week / Two weeks / This month.
- It saves with `PATCH /me`.

## Backend changes

### Data (one migration, generated with `prisma migrate dev --name dashboard_range`)
```prisma
enum DashboardRange { week two_weeks month }

model User {
  // …
  dashboardRange DashboardRange @default(month) @map("dashboard_range")
}
```
Existing users get This month.

### Shared (`packages/shared`)
- **`auth.ts`:** add `dashboardRange` to the `User` DTO and to the `PATCH /me` input.
- **`dashboard.ts`:**
  - `DashboardQuery = { range?: DashboardRange, weekStart: 1..7 = 1 }`.
  - `periodOf(range, today, weekStart) → { start, end }`, a pure function:
    - **week:** from the last `weekStart` day on or before today, plus 6 days.
    - **two_weeks:** the same start, plus 13 days.
    - **month:** the 1st to the last day of this month.
  - `SpentTotal` and `spentTotals(rows)`.
  - `Dashboard` gains `range`, `periodStart`, `periodEnd` and `spent`.
- **`expenses.ts`:** `ExpenseUpdate` gains `kind: ExpenseKind.optional()`.

### API
- **`dashboard.controller.ts`:**
  - `range` is the query value if given, otherwise `user.dashboardRange`. Then compute the period.
  - **Upcoming horizon:** `max(end, today + leadDays)`. Anything the email digest mentions still shows on screen.
  - **Spent:** payments with `paidOn` between `start` and `today`, using the `[userId, paidOn]` index, summed with `spentTotals`.
- **`me.controller.ts`:** persist `dashboardRange`.
- **`expenses.service.ts` `update`:** kind switching.
  - **Recurring → one-off:** clear `intervalUnit`, `intervalCount` and `anchorDay`, and set `autoRenew` to false.
  - **One-off → recurring:** require `schedule`, set the interval fields and anchor the way `create` does, and clear `settledAt`.

### Tests
- **`periodOf`:**
  - Each `weekStart` (1, 6, 7), including today being the first or last day of the week.
  - Two weeks that cross a month end and a year end.
  - Month end and year end, and February in a leap year.
- **Other shared helpers:** `spentTotals`, `DashboardQuery`.
- **Kind switching:** both directions.

### Docs
- `docs/spec/api.md`: `GET /dashboard`, `PATCH /me`, `PATCH /expenses/:id`.
- `docs/spec/web.md`: Dashboard and Settings.
- `docs/spec/data-model.md`: `dashboard_range`.

What doesn't change:
- The email digest keeps using `leadDays`.
- Analytics stays as it is.
- Paying one-offs already works.

## Out of scope
- Pay schedules and payday-based ranges.
- A separate "log a purchase" entry point.
