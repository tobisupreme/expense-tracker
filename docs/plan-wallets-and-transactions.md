# Plan: wallets, income and transactions

Status: draft for review · 2026-12-30
UI: Doop canvas `mrdsxVMGaK`, page **"Wallets + transactions — plan"** (https://doop.design/c/mrdsxVMGaK?page=8zAEhJtdfD)

We're growing this app from a bill tracker into a money tracker, with Money Lover as the reference. Bills, reminders and the calendar stay as they are. Under them sits a ledger: every naira in or out of a wallet is a transaction.

| Frame | Shows |
|---|---|
| 1 · Home | Net balance across wallets, this month in/out, two wallets, To pay this week, Recent |
| 2 · Wallets | Wallets grouped by currency with a subtotal each; a card in debt shows "owed" |
| 3 · Wallet detail | Balance, "Set the real balance", month switcher with opening/in/out/net, transactions by day |
| 4 · Activity | All transactions: search, All/Out/In/Transfers/Wallet filters, month totals, day groups |
| 5a · Add transaction — Expense | The **+** sheet: Expense/Income/Transfer, amount, category, wallet, date, note, "Pays a bill" |
| 5b · Add transaction — Transfer | USD wallet → NGN wallet: sent and received amounts, with the implied rate |
| 6 · Mark paid with details | Paying a bill now asks which wallet it came from |
| 7 · New wallet | Name, kind, balance right now; currency is locked once the wallet has transactions |
| 8 · Plus paywall | Opened from bank statement import; lists what Plus adds |

New canvas components: `TxRow`, `DayHeader`, `WalletCard`, `FormRow`, `MoneyTabBar`.

## Decisions
1. **Same app, renamed later.** Auth, the outbox, recurrence, reminders, the calendar and deploy all carry over. What to rename the product to is an open question; the code and table names stay as they are.
2. **A wallet has exactly one currency.** A transaction's currency always comes from its wallet. Totals are shown per currency, with no exchange rates.
3. **A transfer is one row with two amounts.** `walletId → toWalletId`, `amountMinor`, plus `toAmountMinor` when the currencies differ. Transfers aren't income or spending: they're left out of cash flow and only move wallet balances.
4. **Balances are computed, not stored.** Balance = opening balance + money in − money out. "Set the real balance" changes the opening balance, so the computed balance matches what the bank says. ponytail: no adjustment transactions; add them if users want to see when a balance was corrected.
5. **Cards can go negative.** A negative card balance is what you owe. There's no credit limit field.
6. **Bills stay bills.** A recurring expense, or a one-off due on a date, is still an `Expense`. Paying one creates an expense transaction linked to it (`expenseId`). Spending that was never a bill is now just a transaction, so the bill form loses "One-off → Already paid": the **+** sheet covers it.
7. **Navigation:** Home · Activity · Bills · Wallets, with **+** opening Add transaction. Calendar, Analytics, Import and Settings move behind the avatar. "Expenses" becomes **Bills** in the UI.
8. **Transactions have a note, not a name.** A row shows the note, or the category name if there's no note.

---

## Data model

### `payment_methods` → `wallets` (renamed table)
| column | type | notes |
|---|---|---|
| id, user_id, name | | kept; `unique(user_id, name)` kept |
| kind | enum `cash\|bank\|card\|ewallet` | new; default `bank` (and `cash` for a method named "Cash") |
| currency | char(3) | new; required |
| opening_balance_minor | bigint | new; default 0 |
| archived_at | timestamptz null | new; hides the wallet and blocks new transactions on it |
| created_at | timestamptz | new |

### `payments` → `transactions` (renamed table)
| column | type | notes |
|---|---|---|
| id, user_id, amount_minor, currency, note, created_at | | kept. `currency` is a copy of the wallet's, so per-currency sums don't need a join |
| type | enum `expense\|income\|transfer` | new; existing rows are `expense` |
| wallet_id | uuid fk not null | new; for a transfer, the wallet it comes from |
| to_wallet_id | uuid fk null | transfers only; `check (type = 'transfer') = (to_wallet_id is not null)` |
| to_amount_minor | bigint null | transfers only; equals `amount_minor` when the currencies match |
| category_id | uuid fk null | new; `on delete set null`; null for transfers |
| expense_id | uuid fk **null** | was not null; `on delete set null` (was cascade), so deleting a bill keeps its money history |
| paid_on → **occurred_on** | date | renamed |
| for_due_date | date null | kept; bill payments only |

Indexes: `(user_id, occurred_on desc, id)` (lists and cursors), `(wallet_id, occurred_on)`, `(to_wallet_id)`.

### `categories`
- Add `kind` enum `expense|income`, default `expense`. Change the unique constraint to `(user_id, kind, name)`.
- New users get these income categories: Salary, Freelance, Gifts, Other income.

### `expenses`
- Rename `payment_method_id` → `wallet_id`: the wallet the bill is usually paid from.

### Migration (one Prisma migration, SQL edited by hand)
Generate it with `prisma migrate dev --create-only`. Prisma would turn a rename into drop + create, so change the generated SQL to `ALTER TABLE … RENAME` before applying it.
1. Rename the tables and columns, and add the new columns as nullable.
2. **Wallets for old data.** For each (payment method, currency) pair seen across a user's expenses and payments, make a wallet:
   - A method used in a single currency keeps its row and gets that currency.
   - A method used in more than one currency gets an extra wallet for each other currency, named "GTBank (USD)".
   - A method used for nothing takes the user's most-used currency, or NGN if they have none.
3. Payments whose bill has no payment method go to an "Unsorted" wallet per currency. The user can move them later.
4. Fill `transactions.wallet_id` and `category_id` from each payment's bill, set `type = 'expense'`, then make `wallet_id` not null.
5. Every opening balance is 0. Old payments therefore push balances below zero, so after the migration each wallet shows a "Set the real balance" prompt (frame 3) until the user sets it once.
6. Add the income categories for existing users.
7. Optional, as its own later migration: turn settled one-offs that have exactly one payment into plain transactions (`expense_id = null`) and delete the bill, so Bills only lists real bills.

---

## API

The conventions in `spec/api.md` apply: `/v1`, Zod schemas in `packages/shared`, 404 for other users' resources, `YYYY-MM-DD` dates.

### Wallets
`Wallet` response:
```json
{ "id": "…", "name": "GTBank Savings", "kind": "bank", "currency": "NGN",
  "openingBalanceMinor": 62095000, "balanceMinor": 128430000, "archived": false }
```
| Method | Path | Notes |
|---|---|---|
| GET | /wallets | `?archived=true` includes archived wallets. Each comes with its `balanceMinor`, from one grouped query |
| POST | /wallets | `{id?, name, kind, currency, balanceMinor?=0}`. `balanceMinor` is "what's in it right now"; with no transactions yet it becomes the opening balance. `id` makes an offline-queued create idempotent, as for categories |
| PATCH | /wallets/:id | `{name?, kind?, currency?, archived?, balanceMinor?}`. `balanceMinor` sets the real balance (the server works out the opening balance). `currency` returns 409 once the wallet has transactions |
| DELETE | /wallets/:id | 204 if the wallet has no transactions; otherwise 409 `{error:"wallet_has_transactions"}`, and the UI offers Archive |

### Transactions
`Transaction` response:
```json
{ "id": "…", "type": "transfer", "occurredOn": "2026-12-30",
  "wallet": {"id":"…","name":"Grey USD"}, "amountMinor": 20000, "currency": "USD",
  "toWallet": {"id":"…","name":"GTBank Savings"}, "toAmountMinor": 31800000, "toCurrency": "NGN",
  "category": null, "note": "Gig money", "expense": null, "forDueDate": null }
```
| Method | Path | Notes |
|---|---|---|
| GET | /transactions | Query: `walletId` (matches either side of a transfer), `type`, `categoryId`, `expenseId`, `from`, `to`, `q` (note), `limit` (default 50, max 200), `cursor`. Sorted by `occurredOn` desc, then `id`. Returns `{items, nextCursor}`. This list grows without limit, so it's paginated from the start |
| GET | /transactions/summary | Same filters, without `cursor`. Returns `[{currency, inMinor, outMinor}]`. With `walletId`, the result also has `openingMinor` and `closingMinor` for `from`–`to`, and transfers count as in/out for that wallet (frame 3). Without it, transfers are left out (frames 1 and 4) |
| POST | /transactions | `{id?, type, walletId, amountMinor>0, occurredOn?=today, categoryId?, note?, expenseId?, toWalletId?, toAmountMinor?}` |
| PATCH | /transactions/:id | Any of the POST fields except `type` and `id` |
| DELETE | /transactions/:id | `?undo=true` keeps today's behaviour for a bill payment: it restores the due date if nothing has moved since |

Validation on writes (400 unless noted):
- The currency comes from the wallet. A `currency` field in the body is rejected.
- An archived wallet returns 409.
- `categoryId`'s `kind` must match `type`. A transfer can't have a category.
- A transfer needs `toWalletId`, different from `walletId`. `toAmountMinor` is required if the two currencies differ, and must be left out or equal to `amountMinor` if they match.
- `expenseId` is only allowed on `type: expense`. Linking a bill from the sheet ("Pays a bill") goes through the same logic as `/expenses/:id/pay`, so it moves the bill's due date on.
- A PATCH that moves a transaction to a wallet in another currency is rejected: delete it and add it again.

### Changed endpoints
| Endpoint | Change |
|---|---|
| `POST /expenses/:id/pay` | Takes `walletId?` (default: the bill's `walletId`). With no wallet: 400 `{error:"wallet_required"}`, and the client opens frame 6. If the wallet's currency differs from the bill's, `amountMinor` (in the wallet's currency) is required. Returns `{expense, transaction}` |
| `POST/PATCH /expenses` | `paymentMethodId` → `walletId` |
| `GET /categories` | Adds `?kind=`; each item now has a `kind`. `POST` takes `kind` (default `expense`) |
| `GET /dashboard` | Adds `wallets: [Wallet]` (not archived, by balance), `cashflow: [{currency, inMinor, outMinor, billsMinor}]` for the period, and `recent: [Transaction]` (the 5 latest). `spent` stays for one release, then goes |
| `GET /export/transactions.csv` | New. `payments.csv` stays as an alias for one release |
| `/analytics/*` | Spending reads expense transactions. Income vs spending is a later addition |

### Old paths kept for one release
An installed PWA can keep running the old bundle for a while, and its outbox can still hold queued `payment-methods` entries and expenses with a `paymentMethodId`. For one release:
- `/payment-methods` and `/payments` map onto wallets and transactions.
- `paymentMethodId` is accepted as `walletId`.
- The outbox's `upgrade()` in `outbox.ts` rewrites saved entries to the new names when it loads them.

Creating a wallet offline needs a new outbox entry kind, because its body has `kind` and `currency`, not just `name`.

---

## Web changes (summary)
- **Routes:** `/wallets`, `/wallets/:id` and `/activity`. `/payments` redirects to `/activity`, and `/expenses` is relabelled Bills (the path stays).
- **The + button** opens the Add transaction sheet (5a/5b) instead of quick-add expense. A "New bill" link in that sheet opens today's expense form.
- **The wallet picker** remembers the last wallet used for each type, stored per device. ponytail: no default-wallet setting; add one if people ask.
- **First run after the migration:** a banner, "Set your wallet balances so they match your bank", links to the Wallets screen.
- **Mark paid** stays one tap when the bill has a wallet. Otherwise it opens frame 6.

## Build order
Each step can ship on its own.
1. Merge `feat/recurring-end-date` first.
2. **Wallets:** the migration (steps 1–6 above), the `/wallets` endpoints, aliases, the outbox upgrade, the Wallets and New wallet screens, and the pay-from-wallet change.
3. **Transactions:** the `/transactions` endpoints and summary, Activity, wallet detail, and the expense side of the Add transaction sheet.
4. **Income:** income categories, the Income tab of the sheet, and the dashboard `cashflow` (the Home "December so far" card).
5. **Transfers:** the Transfer tab, including transfers between currencies.
6. **Navigation:** MoneyTabBar and the avatar menu.

---

## Paywall: what goes in Plus

Rule: **nothing that's free today goes behind the paywall.** That means bills, reminders and the digest, the calendar feed, CSV import and export, offline use and analytics as they are now. Taking these away would punish the people already using the app. Plus is for new power features, and for anything that costs us money for each user.

| Feature | Free | Plus | Why it's Plus |
|---|---|---|---|
| Wallets | 3 | Unlimited | The natural point to upgrade: anyone with two banks, cash and a card hits it. People with more payment methods today keep all their wallets after the migration; they just can't add more |
| Transactions, income, transfers | ✓ | ✓ | The core of the app. Limiting it would cripple free |
| Budgets per category, with alerts | — | ✓ | The main paid feature in Money Lover, and new work for us anyway |
| Bank statement import (GTBank, Access, Opay… CSV/PDF) | — | ✓ | The most time it saves anyone, and a real parsing effort per bank |
| Receipt photos on transactions | — | ✓ | Storage cost for each user |
| Reports beyond 12 months, custom ranges, year on year | — | ✓ | Power-user feature; the default views stay free |
| Shared wallets (household) | — | ✓ | Later, and a big feature |
| WhatsApp/SMS reminders | — | ✓ | Every message costs money |

**How to build it (only when there are users to sell to):**
- `users.plan` enum `free|plus`, `plan_renews_at`, and the payment provider's customer and subscription ids.
- `GET /me` adds `plan` and `limits: {wallets: 3}`. A locked call returns **402** `{error:"plus_required", feature:"wallets"}`, and the client answers it by opening frame 8 for that feature.
- One `PlusGuard` or `requirePlus(feature)` helper in the API, used on locked endpoints and on the wallet-count check. ponytail: no feature-flag system; there's one plan.
- Payments go through Paystack (cards, transfer and USSD in NGN). It hosts the checkout, so no card details touch us. Endpoints: `POST /billing/checkout {interval}` returns `{authorizationUrl}`, `POST /billing/paystack/webhook` (checks the `x-paystack-signature` HMAC-SHA512), `GET /billing` and `POST /billing/cancel`. Add Stripe only for users who don't pay in naira.
- Prices in frame 8 (₦2,500 a month, ₦24,000 a year, 7-day trial) are placeholders to test, not decisions.

## Open questions
1. Is the free limit **3 or 5 wallets**? 3 pushes upgrades; 5 covers a typical setup (two banks, cash, Opay, a card) and feels generous.
2. Does moving **Calendar behind the avatar** work for you, or should it stay in the tab bar and Wallets live on Home only?
3. What's the product's **new name**? The top bar still says "Expense Tracker".
4. Should we run the optional step 7 (turning settled one-offs into plain transactions)?
5. **Pricing and trial length** for Plus.
