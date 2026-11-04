# On-call runbook

## A customer escalates ("I can't sign in", "it showed an error")

### 1. Get a reference or an email from the customer
- **Reference (best).** Every error in the app ends with `(Ref: 6ae3aee5)`. It's the first 8 characters of the request ID, so it finds the exact request whatever they typed.
- **Their email.** Turn it into the log hash, *where the API runs* (the hash is keyed with the production `JWT_SECRET`):
  ```sh
  docker compose -f docker-compose.prod.yml --env-file .env.prod exec api node dist/cli/email-hash.js customer@example.com
  # local dev: pnpm --filter api build && pnpm --filter api email-hash customer@example.com
  ```
  Every spelling variant of their address hashes the same (case, `+tags`, Gmail dots). A **typo'd** address is a different address, though, so its hash differs. For typos, use the reference, or look near the reported time for the masked email (`c***@domain`).

### 2. Find the lines
```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod logs api --since 24h | grep 6ae3aee5      # by reference
docker compose -f docker-compose.prod.yml --env-file .env.prod logs api --since 7d  | grep fa582aeb37dadae5   # by email hash
```
Logs are one JSON object per line, so pipe through `jq` for readability.

### 3. Read the request line
Each request produces exactly one line. These fields tell the story:

| Field | Meaning |
|-------|---------|
| `msg` | `POST /v1/auth/login 401 274ms` |
| `req.id` | the request ID (the customer's reference is its first 8 characters) |
| `userId` | set on authenticated requests, and on auth outcomes once the account is known |
| `auth.action` / `auth.outcome` / `auth.reason` | what the auth step concluded (see below) |
| `auth.email` / `auth.emailHash` | masked email (`c***@bücher.de`) and lookup hash. The full address is never logged. |
| `error.status` / `error.message` | what the client was told |
| `error.validation[]` | which field and rule failed, e.g. `{path: "email", code: "custom"}`. Submitted values are never logged. |
| `error.email` | masked email on validation failures, which tells a typo (`c***@bücher`) apart from a wrongly rejected address |
| `turnstile.outcome` / `reason` | `pass`, `reject` (with Cloudflare's code), `fail_open`, or `missing_token` |
| `error.emailPolicy` | the disposable-domain rule that fired: domain, and `bundled` list vs admin `override` |

#### `auth.reason` values
| Action | Reason | What to tell the customer / do |
|--------|--------|--------------------------------|
| `login` | `unknown_email` | No account for that address. Typo? Did they sign up with Google or another address? |
| | `wrong_password` | Point them to "Forgot password?". |
| | `no_password_google_account` | They signed up with Google: use "Continue with Google", or set a password in Settings. |
| `register` | `email_taken` | They already have an account; sign in or reset the password. |
| `refresh` | `no_session_cookie` | Normal for a signed-out visitor (logged at info). |
| | `expired_token` / `revoked_token` / `unknown_token` | Session ended (logout, password reset, expiry). They just sign in again. |
| | `reuse_detected` | **Security:** an old refresh token came back after rotation, so all their sessions were revoked. A separate `warn` line is logged. Check for account compromise. |
| `verify_email` / `reset_password` | `expired` / `already_used` / `unknown_token` / `wrong_token_type` | The link is stale; they request a new one. |
| `forgot_password` | `accountFound: false` | The customer was told "if an account exists…". No account has that address. |
| `google_callback` | `state_cookie_missing` / `state_mismatch` | Cookies blocked, or the flow took more than 10 minutes. Retry in a normal window. |
| | `token_exchange_failed` | A Google or configuration problem: check `GOOGLE_CLIENT_*` and the redirect URI. |
| | `google_email_unverified` / `disposable_email` | As named. |

### 4. Unexpected errors (5xx)
These are logged twice: the request line at `error`, plus an `unhandled error` line with the full source-mapped stack and the same `req.id`.

## Other signals
- **`API failed to start`** (fatal): the reason is in `err.message`, for example a list of every invalid env var. The container exits with code 1 and restarts.
- **`slow query (Nms)`** (warn): it carries the `req.id` of the request that ran it. Raise `LOG_LEVEL=debug` temporarily to see every query.
- **`refresh token reuse detected`** (warn): see above.
- **`fail-open on <action>`** (warn): Cloudflare Turnstile was unreachable and requests were let through. Admin → Metrics counts these.
