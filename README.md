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
docker compose up -d                 # Postgres on :5433, Mailpit on :1025 (UI :8025)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
pnpm --filter api migrate            # apply DB migrations
pnpm dev:api                         # http://localhost:3000/v1/health
pnpm dev:web                         # http://localhost:5173
pnpm --filter site dev               # http://localhost:4321 (marketing site)
```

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

## Reminders in local dev
The daily digest goes out at 08:00 in each user's timezone.
- **To get one now:** in the dev build, open **Settings → Send me today's digest now**. The email lands in Mailpit at http://localhost:8025.
- That button and its `POST /v1/dev/digest` endpoint don't exist in production builds.
