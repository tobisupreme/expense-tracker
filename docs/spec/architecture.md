# Architecture & Deployment

## Stack
| Layer | Choice |
|-------|--------|
| Web | React 19 + Vite 8 + TypeScript, React Router, TanStack Query, Tailwind CSS, Recharts, FullCalendar |
| API | NestJS 12 + TypeScript 6, Prisma 7 (`@prisma/adapter-pg`), `@nestjs/schedule`, `@nestjs/jwt`, argon2, Nodemailer. Google OAuth is a hand-rolled code flow (no Passport: it needs server sessions for `state`). |
| Site | Astro 5 (static), Tailwind, `@astrojs/sitemap` |
| Shared | `packages/shared`: Zod schemas + inferred types for every request/response |
| DB | PostgreSQL 16 |
| Email | SMTP (any provider). Mailpit in local dev. |
| Bot protection | Cloudflare Turnstile (works with any host; Cloudflare doesn't have to serve the app) |
| Package manager | pnpm workspaces |

## Repo layout
```
expense_tracker/
  apps/
    api/            NestJS app
      prisma/       schema.prisma, migrations/
      src/
        auth/  users/  expenses/  payments/  categories/
        payment-methods/  dashboard/  reminders/  import/  mail/
        analytics/  admin/  turnstile/  calendar/
      Dockerfile
    web/            React SPA
      src/
      Dockerfile    (build → static files served by nginx/caddy)
    site/           Astro marketing site (public, indexed)
      Dockerfile    (build → static files)
  packages/
    shared/         zod schemas, types, recurrence helpers (pure functions)
  docker-compose.yml        local dev: postgres, mailpit
  docker-compose.prod.yml   VPS: postgres, api, web, site (nginx on the host)
  docs/
```

The recurrence logic (`nextDueDate`, `missedPeriods`, `monthlyEquivalent`) lives in `packages/shared` as pure functions. The API uses them for the source of truth. The web uses them only to preview a schedule ("next 3 due dates") in the form.

## Independent deployment
There are three deployables: **site** (`apps/site`, public marketing), **web** and **api**.
- **Web** is a static bundle. `VITE_API_URL` is set at build time. A different API URL means a rebuild, which is cheap.
  - ponytail: build-time env. Switch to a runtime `/config.json` if one bundle has to serve several environments.
- **API** is a stateless Node process configured only through env vars. It runs `prisma migrate deploy` on start.
- The API contract is versioned under the `/v1` path prefix. The shared package is compiled into each app at build time, so neither app depends on the other at runtime.
- CORS: the API allows only `WEB_ORIGIN` and sends credentials.

## API environment
```
DATABASE_URL=postgres://...
WEB_ORIGIN=https://app.example.com        # CORS + email links
API_URL=https://api.example.com           # OAuth callback base
JWT_SECRET=...
COOKIE_DOMAIN=.example.com                # optional; omit for host-only cookie
GOOGLE_CLIENT_ID= / GOOGLE_CLIENT_SECRET=
SMTP_HOST= SMTP_PORT= SMTP_USER= SMTP_PASS= MAIL_FROM="Expense Tracker <no-reply@example.com>"
TURNSTILE_SECRET_KEY=...                  # required in production
ADMIN_EMAILS=you@example.com              # comma-separated
SITE_URL=https://example.com              # links in emails and ICS feed
PORT=3000
```

## Web build environment
```
VITE_API_URL=https://api.example.com
VITE_TURNSTILE_SITE_KEY=...
VITE_SITE_URL=https://example.com
```

## Site build environment
```
SITE_URL=https://example.com
```

## Deployment targets

### A. PaaS
- DB: Neon / Supabase / Render Postgres.
- API: Render / Fly / Railway, built from `apps/api/Dockerfile`.
- Web: Cloudflare Pages / Netlify / Vercel. Build with `pnpm --filter web build`, output to `apps/web/dist`, with an SPA fallback to `index.html`.
- Site: any static host. Build with `pnpm --filter site build`, output to `apps/site/dist`.

### B. Own VPS (Docker)
`docker-compose.prod.yml` runs the following services. The step-by-step guide is in `docs/deploy.md`.
- `postgres` with a named volume
- `api` (image from `apps/api/Dockerfile`; **one replica**; see Storage decisions)
- `web` (image from `apps/web/Dockerfile`; static files)
- `site` (image from `apps/site/Dockerfile`; static files)
- nginx on the host (`deploy/nginx.conf`) for TLS and routing; the containers publish on 127.0.0.1 only:
  - `example.com` → site
  - `www` → 301 to the apex
  - `app.example.com` → web
  - `api.example.com` → api

Each app has its own image tag, so `docker compose up -d api` redeploys only the API.

## Storage decisions
Postgres is the only datastore in v1. There's no Redis.

| Data | Store | Why |
|------|-------|-----|
| Expenses, payments, users, settings | Postgres | Durability, constraints and SQL aggregates |
| Refresh tokens, email tokens | Postgres | Revocation happens in the same transaction as a password reset or account delete, and tokens are removed when their user is deleted |
| Rate-limit counters | In-memory (`@nestjs/throttler` default) | Per process, and lost on restart, which is harmless |

**v1 runs a single API instance.** In-memory rate limits are only correct with one process. With N instances, each IP effectively gets N times the limit, which weakens the backstop behind Turnstile's fail-open.
- ponytail: one instance and in-memory throttling. Before running more than one API instance, add Redis and switch the throttler to `@nest-lab/throttler-storage-redis`; that's a one-line storage swap. Email tokens could move to Redis at the same point, but refresh tokens stay in Postgres for transactional revocation.

Expired tokens are deleted by the existing hourly cron:
- `DELETE FROM refresh_tokens WHERE expires_at < now() - interval '1 day'`
- the same for `email_tokens`

## Scheduled jobs
The reminder job runs inside the API process using `@nestjs/schedule` and fires hourly. If more than one API instance runs, a unique DB constraint (`reminder_log`) stops duplicate emails. There's no queue or broker.
- ponytail: in-process cron + DB dedupe. Move to a job queue (pg-boss) if email volume needs retries/backoff.
