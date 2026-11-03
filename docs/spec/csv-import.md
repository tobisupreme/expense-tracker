# CSV Import & Export

## Accepted format
Headers are matched case-insensitively, ignoring surrounding whitespace and a trailing `?`. Column order doesn't matter, and unknown columns are ignored.

| CSV column | Maps to | Rules |
|------------|---------|-------|
| Expense | name | Required. Rows with an empty name are skipped silently; this covers the ~190 blank rows in the sample. |
| Category | category | Matched case-insensitively to the user's categories. Unknown names are created on commit and listed in the preview. Empty means "Other". |
| Provider | provider | Free text. |
| Amount | amountMinor | Thousands separators are stripped: `"120,000.00"` → 12000000. It must be > 0. |
| Currency | currency | ISO 4217 code. Defaults to NGN if empty, with a warning. |
| Frequency | kind + schedule | `Weekly`, `Monthly`, `Quarterly`, `Biannual`/`Semiannual`, `Yearly`/`Annual` → recurring presets. `Every N days/weeks/months/years` → custom interval. `One-off`/`Once`/empty → one_off. Anything else is an error. |
| Next Due Date | nextDueDate | Accepts `DD-MMM-YYYY` (`01-Oct-2026`) and `YYYY-MM-DD`. If empty: a warning ("Needs a date") is shown and the row imports with a null date. |
| Auto-Renew | autoRenew | `Yes`/`Y`/`True` → true. Anything else → false. |
| Payment Method | paymentMethod | Same matching and creation rules as Category. |
| Status | status | `Active`/`Paused`/`Cancelled`. Empty means active, with a warning. |
| Notes | notes | |
| Annual Cost | — | Ignored, because it's computed. |

Parsing uses `papaparse` on the API. It handles quoted fields like `"120,000.00"`.

## Flow
1. **Upload** → the browser reads the file and sends its text as JSON to `POST /import/preview`. The server parses and validates the file and returns rows with errors and warnings. Nothing is written.
2. **Preview** screen shows a table with an error or warning badge on each row.
   - Rows with errors are unchecked and can't be imported until fixed.
   - Due dates and other fields can be edited inline.
   - The screen lists the categories and payment methods that will be created.
3. **Commit** → `POST /import/commit` with the checked rows. Everything is created in one transaction. The user then lands on the dashboard.

### Duplicate detection
A preview row is a **possible duplicate** when the user already has a non-cancelled expense with the same name (case-insensitive, trimmed) **and** the same `amountMinor` and currency.
- The row gets a warning, `Possible duplicate of "Rent"`, and starts **unticked**. The user can tick it to import anyway.
- Duplicates *within* the file get the same treatment: the second and later copies are flagged and unticked.
- ponytail: matching is exact on name and amount. Fuzzy matching (e.g. "Netflix" vs "Netflix Premium") is out of scope.

## Export
- `GET /v1/export/expenses.csv` and `GET /v1/export/payments.csv` need Bearer auth and stream `text/csv` with `Content-Disposition: attachment`.
- **expenses.csv** uses the **import column format** (Expense, Category, Provider, Amount, Currency, Frequency, Next Due Date, Auto-Renew?, Payment Method, Status, Notes, Annual Cost), so an export can be re-imported.
  - Custom intervals are written as `Every 2 weeks`, which import also accepts.
  - Amounts are written as `120000.00`, without thousands separators.
  - Dates are written as `YYYY-MM-DD`.
  - Annual Cost is computed.
- **payments.csv** columns: Paid On, Expense, Category, Amount, Currency, For Due Date, Note.
- Cells starting with `=`, `+`, `-` or `@` are prefixed with `'`, so spreadsheet apps can't run them as formulas (CSV injection).
- Serialisation uses `papaparse.unparse`, which is already a dependency for import.

## Expected result for the sample file (today = 2026-11-03)
- 13 rows imported and 190 blank rows skipped.
- Warnings:
  - Toiletries and Spotify: "Needs a date".
  - Netflix: status blank, so it imports as active.
- Past due (9):
  - Savings plan, Youtube Family Premium, Netflix, Cloud backup, Google One and Game subscription (all September dates).
  - Rent and Fiber Internet (1 Oct).
  - Mobile Data (30 Oct).
- Upcoming within 7 days: Insurance (7 Nov).
- Later: Water bill (1 Jan 2027).
- Total for NGN: monthly ₦336,400 and annual ₦4,036,800, which matches the sum of the CSV's Annual Cost column.

The test fixture is `apps/api/test/fixtures/sample-expenses.csv`. It's a **sanitised** copy of this file: same amounts, dates and quirks, with personal names replaced ("Insurance" becomes "Insurance"). The original spreadsheet is git-ignored.
