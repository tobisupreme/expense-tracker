# Bot Protection — Cloudflare Turnstile

## Protected endpoints
| Endpoint | Abuse it blocks |
|----------|-----------------|
| `POST /v1/auth/register` | fake signups |
| `POST /v1/auth/login` | credential stuffing |
| `POST /v1/auth/forgot-password` | email bombing a victim's inbox |
| `POST /v1/auth/resend-verification` | email bombing (the user is authenticated, but the endpoint sends email) |

These are left unprotected:
- **Google OAuth**: Google does its own bot detection.
- **Token-based endpoints** (`verify-email`, `reset-password`, `refresh`): they already require a secret token.
- **Authenticated app endpoints**: covered by auth plus the throttler.

The `@nestjs/throttler` limits (10 requests per minute per IP on `/auth/*`) stay as a second layer. They're the only protection while Turnstile is failing open (see below).

## Widget (web)
- Load `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` once, from `index.html`.
- `<Turnstile action="login" />` is a ~30-line component:
  - Calls `turnstile.render(el, { sitekey, action, callback, 'expired-callback', 'error-callback' })`.
  - Calls `turnstile.remove(id)` on unmount.
  - ponytail: no wrapper library. The explicit-render API is small.
- **Widget mode**: Managed. It's usually invisible and shows a checkbox only when Cloudflare is unsure.
- The form sends the token as `turnstileToken` in the JSON body.
  - Submit is disabled until a token arrives, or until `error-callback` fires (fail-open path, below).
- After every submit, whether it succeeded or failed, call `turnstile.reset(id)`. Tokens are single-use.
- Each form has its own `action` value: `register`, `login`, `forgot-password` or `resend-verification`.

## Verification (API)
`TurnstileGuard` is applied with `@UseGuards(TurnstileGuard)` on the four endpoints:
1. Read `body.turnstileToken`. If it's missing, return **400** `"Bot check required"`, unless the widget reported a client-side error (see the fail-open rules).
2. `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` with:
   - form data: `secret`, `response=token`, `remoteip` (from the client IP; see below) and `idempotency_key` (a random UUID)
   - a 3-second timeout, using `fetch` with `AbortSignal.timeout(3000)`
3. Reject with **403** `"Bot check failed"` when any of these hold:
   - `success === false`
   - `action` isn't the endpoint's expected action
   - `hostname` isn't the web app's hostname (taken from `WEB_ORIGIN`)
4. Otherwise, continue.

**Client IP**:
- Behind Cloudflare, use `CF-Connecting-IP`.
- Behind nginx or a PaaS proxy, use `X-Forwarded-For` with Nest `app.set('trust proxy', 1)`.
- `remoteip` is optional for siteverify, so a wrong IP weakens the check but doesn't break it.

## Fail-open rules
**Fail open** means the request is allowed and the throttler still applies. Each fail-open request is logged as `warn` with the reason.

| Situation | Behaviour |
|-----------|-----------|
| siteverify timeout, network error or HTTP 5xx | Fail open. |
| siteverify returns `success:false` | **Reject.** The token is genuinely bad. |
| siteverify `error-codes` contains `internal-error` | Fail open. |
| Widget failed to load, errored, or gave no token within 15 seconds (Cloudflare unreachable or stalled) | Fail open. The client sends `turnstileToken: "unavailable"`, and the API allows it *only if* its own reachability probe fails too (a siteverify call with that dummy token times out or returns 5xx). |

The fail-open logic is meant to cover outages, not hand bots a bypass. A bot that sends `"unavailable"` while Cloudflare is up is rejected, because the probe gets a normal `success:false`.

- ponytail: the fail-open count is only logged. Alert on it once there's monitoring.

## Configuration
| Var | App | Notes |
|-----|-----|-------|
| `VITE_TURNSTILE_SITE_KEY` | web (build time) | Public. |
| `TURNSTILE_SECRET_KEY` | api | Secret. **API refuses to start** if missing when `NODE_ENV=production`. In dev, if unset, the guard is skipped (logs once). |

The widget is created in the Cloudflare dashboard (Turnstile → Add widget) with the production hostname plus `localhost`.

For dev and CI, use Cloudflare's test keys:
- Site key `1x00000000000000000000AA` with secret `1x0000000000000000000000000000000AA`: always passes.
- Secret `2x0000000000000000000000000000000AA`: always fails. Use it in the e2e test for the 403 path.

## Tests
`turnstile.guard.spec.ts` stubs `fetch` and covers four cases:
- pass
- `success:false` → 403
- action mismatch → 403
- timeout → allowed
