# Email Normalisation & Disposable Domains

## 1. Normalisation

`normalizeEmail(raw) → string` is a pure function in `packages/shared/email.ts`. It runs only after Zod's `.email()` validation has passed.

1. Trim, then lowercase the whole address.
2. Split on the **last** `@` into `local` and `domain`.
3. **Domain**:
   - Strip any trailing `.`.
   - Convert to ASCII punycode with `new URL('http://' + domain).hostname`, so IDN domains compare consistently. This needs no library.
4. **Local part**: drop everything from the first `+` onward.
5. **Gmail rule**:
   - If the domain is `googlemail.com`, change it to `gmail.com`.
   - If the domain is `gmail.com`, remove every `.` from the local part.
6. If the local part is now empty (e.g. `+foo@example.com`), the address is **invalid**.

| Input | Normalised |
|-------|------------|
| `test@example.com` | `test@example.com` |
| `TesT@example.com` | `test@example.com` |
| `TesT+account1@example.com` | `test@example.com` |
| `T.e.st+x@GoogleMail.com` | `test@gmail.com` |
| `t.est@example.com` | `t.est@example.com` (the dot rule applies to Gmail only) |
| `+tag@example.com` | invalid |

The table above is the unit test: `email.spec.ts` asserts each row.

- ponytail: the dot rule covers Gmail only. Add other providers to the alias map if abuse shows up from them.

### Storage and usage
| Column | Used for |
|--------|----------|
| `users.email` | **Sending mail**. Stored exactly as the user typed it, so `TesT+account1@example.com` keeps their inbox filters working. |
| `users.email_normalized` | **Identity**: unique constraint, login lookup, forgot-password lookup, Google account linking, and the `ADMIN_EMAILS` match (each entry is normalised too). |

Every endpoint that takes an email normalises it before looking anything up:
- register
- login
- forgot-password
- Google callback

So `TesT+account1@example.com` can log in to an account registered as `test@example.com`.

Registering a variant of an existing address returns **409** `"Email already registered"`.
- ponytail: this reveals which emails have accounts. Turnstile and the throttler make bulk probing expensive. Hiding it fully would mean making register *not* log the user in (verify email first), so add that only if enumeration becomes a real concern.

## 2. Disposable email domains

### Sources
1. **Bundled list**:
   - The `disposable-email-domains` npm package (~100k domains), loaded into a `Set` once at boot. About 3 MB of memory.
   - It's updated when dependencies are bumped (Renovate/Dependabot).
2. **Admin overrides** in the `email_domain_overrides` table:
   - `block`: add a domain the bundled list misses.
   - `allow`: un-block a false positive.

### Check
`isDisposable(normalizedDomain)` walks the domain and each parent domain (stopping before the TLD), so `x.mailinator.com` matches `mailinator.com`. For each candidate domain:
1. If there's an `allow` override for it, the address is **not disposable**.
2. If there's a `block` override, or the domain is in the bundled set, the address is **disposable**.

If none of the candidates match, the address is not disposable.

The check reads the overrides from the DB on each check, which is one indexed query. There's no cache, so changes take effect immediately on every API instance.

### Toggle
`app_settings.allow_disposable_emails` is a boolean, **default `false`** (block disposable addresses). It's changed from the admin page.
- `false`: the check runs at signup.
- `true`: the check is skipped entirely, including admin `block` overrides. The override list is part of the disposable list, not a separate blocklist.

### Where it applies
| Flow | Applies? |
|------|----------|
| Register (email/password) | Yes |
| Google sign-in that **creates** a new account | Yes. Google Workspace domains can be disposable. |
| Google sign-in or login to an **existing** account | No. Turning the toggle on later doesn't lock anyone out. |

A rejected signup returns **422**: `"Disposable email addresses aren't allowed. Please use a permanent address."` Each rejection writes a `security_events` row with kind `disposable_reject` (counts only).

### Order of checks on register
1. Turnstile
2. Zod schema
3. Normalise the email
4. Disposable check
5. Uniqueness check

The cheapest and broadest checks run first, and the disposable check runs before any DB lookup of the user.

## Admin API (requires `AdminGuard`)
| Method | Path | Body / result |
|--------|------|---------------|
| GET | `/v1/admin/settings` | `{allowDisposableEmails}` |
| PATCH | `/v1/admin/settings` | `{allowDisposableEmails}` |
| GET | `/v1/admin/email-domains` | `[{domain, action, createdAt}]` |
| POST | `/v1/admin/email-domains` | `{domain, action: 'block'\|'allow'}`. The domain is normalised the same way as email domains (lowercased, punycode). Upserts on domain. |
| DELETE | `/v1/admin/email-domains/:domain` | 204 |
| GET | `/v1/admin/email-domains/check?email=` | `{normalized, disposable, matchedBy: 'bundled'\|'override'\|null}`. Lets the admin test an address. |
