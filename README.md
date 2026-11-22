# Expense Tracker

Track one-off and recurring expenses, with upcoming and past-due reminders.
Product and technical specs live in [`docs/`](docs/PRD.md).

| App | Path | Stack | Deploys to |
|-----|------|-------|-----------|
| API | `apps/api` | NestJS + Prisma + Postgres | Node host / Docker |
| Web | `apps/web` | React + Vite (static SPA) | Any static host |
| Site | `apps/site` | Astro (static marketing pages, indexed) | Any static host, apex domain |
| Shared | `packages/shared` | Zod schemas shared by both | (compiled into each app) |

## Deploying
See [`docs/deploy.md`](docs/deploy.md). It covers a PaaS, your own VPS with Docker Compose, and a local rehearsal of the production stack.

## Prerequisites
- Node 24+, pnpm 11+, Docker

## Run locally
```sh
pnpm install
docker compose up -d                 # Postgres on 127.0.0.1:5433 (override with DB_PORT), Mailpit on :1025 (UI :8025)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
pnpm --filter api migrate            # apply DB migrations
pnpm dev:api                         # http://localhost:3000/v1/health
pnpm dev:web                         # http://localhost:5173
pnpm --filter site dev               # http://localhost:4321 (marketing site)
```

## Logging
The API logs through one pino logger: pretty single lines in dev, and JSON on stdout in production.
- **Requests:** one line per request, e.g. `GET /v1/dashboard 200 63ms`.
  - Each line carries a request ID and the `userId`.
  - The level follows the status: 5xx is `error`, 4xx is `warn`.
  - Health probes aren't logged.
  - The request ID comes from an upstream `X-Request-Id` (or a new UUID) and is returned in the `X-Request-Id` response header. Ask users for it when they report an error.
- **Explained failures:** a failed request's line carries the error and validation issues (field and rule, never values). Auth failures also carry the outcome and reason (`wrong_password`, `unknown_email`, `reuse_detected`, …), plus a masked email and a lookup hash. Every error response includes `requestId`, which the web app shows as `Ref: xxxxxxxx`. See [`docs/runbook.md`](docs/runbook.md) for handling an escalation.
- **Redacted:** auth headers, cookies, passwords and tokens, plus the ICS feed token and OAuth `code`/`state` in URLs.
- **Startup:** Nest's boot logs are buffered until pino is ready.
  - One `API listening` line summarises config and features (never secrets) and reports whether the database is reachable.
  - Any startup failure (bad env, port in use, DI error) is logged as `FATAL: API failed to start` with the reason, and the process exits with code 1. So are uncaught exceptions and unhandled rejections.
- **SQL:** queries slower than `SLOW_QUERY_MS` (default 500) log at `warn`, and `LOG_LEVEL=debug` logs every query (no params). Query lines carry the request ID of the request that ran them.

| Var | Default | |
|-----|---------|-|
| `LOG_LEVEL` | `info` | `trace` · `debug` · `info` · `warn` · `error` |
| `LOG_PRETTY` | `true` outside production | `false` shows the production JSON locally |
| `SLOW_QUERY_MS` | `500` | |

## Debugging the API
| Command | What it does |
|---------|--------------|
| `pnpm dev:api:debug` | Watch mode with the inspector on `127.0.0.1:9229`. It re-attaches after each restart. |
| `pnpm --filter api start:debug` | Built `dist` with the inspector (run `pnpm --filter api build` first) |
| `pnpm --filter api start:debug:brk` | Same, but **paused before the first line**. Use it to step through startup errors. |

Attach from VS Code with **Run → "Attach to API (:9229)"** (in `.vscode/launch.json`), from Chrome via `chrome://inspect`, or from WebStorm with "Attach to Node.js". Source maps point breakpoints at the `.ts` files.

## Checks
```sh
pnpm -r typecheck && pnpm -r test && pnpm -r build
```

## Auth in local dev
- Turnstile uses Cloudflare's **test keys** (in the `.env.example` files), so the widget always passes.
  - To see rejections, set `TURNSTILE_SECRET_KEY=2x0000000000000000000000000000000AA` in `apps/api/.env`.
- Every email (verification, password reset) lands in **Mailpit**: http://localhost:8025
- **Admin access:** put your email in `ADMIN_EMAILS` in `apps/api/.env`, verify it, then sign in again. Admin appears in the nav.
- **Google sign-in (optional):**
  1. Create an OAuth client (type "Web application").
  2. Set the redirect URI to `http://localhost:3000/v1/auth/google/callback`.
  3. Fill in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

## Testing on other devices
The web dev server listens on the LAN and proxies `/v1` to the API, so a phone only needs to reach port 5173. Use your machine's mDNS name (`hostname` + `.local`) rather than an IP; it works from the laptop too.
- In the `.env` files, replace `localhost` with `<hostname>.local` in `WEB_ORIGIN`, `API_URL`, `SITE_URL` (api), `VITE_SITE_URL` (web), and `PUBLIC_APP_URL` (site).
- Set `API_URL` to the web origin (`http://<hostname>.local:5173`), so calendar-feed URLs go through the proxy too.
- Restart the dev servers, then open `http://<hostname>.local:5173` on the device.
- Email links point at `WEB_ORIGIN`. Mailpit stays on 127.0.0.1, so open them from http://localhost:8025 on the laptop.
- **Google sign-in:** Google only accepts `localhost` or an HTTPS public domain as a redirect URI, so `.local` won't work. Pick one:
  - **Tailscale (any device, also off the LAN):** run `tailscale serve 5173`. Use the `https://<machine>.<tailnet>.ts.net` URL it prints in place of `http://<hostname>.local:5173` in the `.env` files. Add `https://<machine>.<tailnet>.ts.net/v1/auth/google/callback` as a redirect URI.
  - **Android over USB:** run `adb reverse tcp:5173 tcp:5173`. The phone's `localhost:5173` now reaches the laptop. Use `http://localhost:5173` for `WEB_ORIGIN`/`API_URL`, and add `http://localhost:5173/v1/auth/google/callback` as a redirect URI.

## Reminders in local dev
The daily digest goes out at 08:00 in each user's timezone.
- **To get one now:** in the dev build, open **Settings → Send me today's digest now**. The email lands in Mailpit at http://localhost:8025.
- That button and its `POST /v1/dev/digest` endpoint don't exist in production builds.
