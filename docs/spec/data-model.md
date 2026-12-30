# Data Model (PostgreSQL via Prisma)

Every user-owned table has `user_id` and every query filters by it. All ids are UUIDs, and timestamps are `timestamptz`.

## users
| column | type | notes |
|--------|------|-------|
| id | uuid pk | |
| email | text | the address as typed; mail is sent here |
| email_normalized | text unique | identity and lookups; see `email-policy.md` |
| email_verified_at | timestamptz null | |
| password_hash | text null | null for Google-only accounts |
| google_sub | text unique null | |
| name | text | |
| timezone | text | IANA, e.g. `Africa/Lagos` |
| lead_days | int | default 3, check 0–30 |
| digest_enabled | bool | default true |
| dashboard_range | enum `week\|two_weeks\|month` | default `month`; the period the dashboard opens on |
| calendar_token_hash | text unique null | sha256 of the ICS feed token; null means the feed is disabled |
| created_at / updated_at | | |

## refresh_tokens
| id | user_id fk | token_hash (sha256) unique | expires_at | rotated_at null | revoked_at null | created_at |

- `rotated_at` is set when the token is replaced, and the 30-second grace window applies.
- `revoked_at` means the token is dead immediately (logout, reset, theft).

## email_tokens
Holds both verification and reset tokens.
| id | user_id fk | purpose enum(`verify`,`reset`) | token_hash unique | expires_at | used_at null |

## categories
| id | user_id fk | name text | unique(user_id, lower(name)) |

## payment_methods
| id | user_id fk | name text | unique(user_id, lower(name)) |

## expenses
| column | type | notes |
|--------|------|-------|
| id | uuid pk | |
| user_id | fk | |
| kind | enum(`recurring`,`one_off`) | |
| name | text | required |
| category_id | fk null | null shows as "Uncategorised" |
| provider | text null | free text |
| amount_minor | bigint | > 0; expected amount |
| currency | char(3) | ISO 4217 |
| payment_method_id | fk null | |
| auto_renew | bool | informational |
| status | enum(`active`,`paused`,`cancelled`) | default active |
| notes | text null | |
| interval_unit | enum(`day`,`week`,`month`,`year`) null | recurring only |
| interval_count | int null | ≥ 1; recurring only |
| anchor_day | int null | 1–31; day-of-month anchor for month/year units |
| ends_on | date null | recurring: the last date it can fall due; null repeats until stopped |
| next_due_date | date null | recurring: next unpaid occurrence. one-off: due date, or null if logged as already paid |
| settled_at | timestamptz null | one-off only: set when paid |
| source | enum(`manual`,`import`) | default manual; used by admin analytics |
| created_at / updated_at | | |

DB check constraints:
- `kind = 'recurring'` ⇒ `interval_unit` and `interval_count` are not null.
- `kind = 'one_off'` ⇒ `interval_unit`, `interval_count`, `anchor_day` and `ends_on` are null.

Presets are not stored, because they map onto (unit, count):
| Preset | unit | count |
|--------|------|-------|
| Weekly | week | 1 |
| Monthly | month | 1 |
| Quarterly | month | 3 |
| Biannual | month | 6 |
| Yearly | year | 1 |
The UI shows a preset name when (unit, count) matches one, and "Every N units" otherwise.

Indexes: `(user_id, status, next_due_date)` serves the dashboard and digest queries.

## payments
| column | type | notes |
|--------|------|-------|
| id | uuid pk | |
| user_id | fk | |
| expense_id | fk | on delete cascade |
| paid_on | date | |
| amount_minor | bigint | actual amount paid |
| currency | char(3) | copied from expense at payment time |
| for_due_date | date null | the occurrence this payment covered |
| note | text null | |
| created_at | | |

Skips are not stored as payments. A skip only advances `next_due_date`.
- ponytail: no skip audit trail. Add a `kind` column to payments if users ask "why did this move?".

## reminder_log
| user_id fk | digest_date date | status enum(`sent`,`failed`) | sent_at | unique(user_id, digest_date) |

This makes the digest idempotent across retries and multiple API instances.

## user_activity
| user_id fk | day date | pk(user_id, day) |

A row is upserted on login and refresh. This is the source for DAU/WAU/MAU.

## security_events
| id | kind enum(`turnstile_reject`,`turnstile_fail_open`,`disposable_reject`) | created_at |

It holds counts only, with no user id or IP.

## app_settings
A single-row table (`id = 1`, enforced by a check constraint).
| id int pk | allow_disposable_emails bool default false | updated_at |

## email_domain_overrides
| domain text pk (lowercase, punycode) | action enum(`block`,`allow`) | created_at |

These rows are global, not per user, and only admins manage them.

## Money
- `amount_minor` uses the currency's minor unit. The exponent comes from `new Intl.NumberFormat('en', {style:'currency', currency}).resolvedOptions().maximumFractionDigits` (NGN → 2, JPY → 0), so no currency table is needed.
- Formatting on the client uses `Intl.NumberFormat`.
