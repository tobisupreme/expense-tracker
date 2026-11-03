# Expense Tracker

Track one-off and recurring expenses, with upcoming and past-due reminders.
Product and technical specs live in [`docs/`](docs/PRD.md).

| App | Path | Stack | Deploys to |
|-----|------|-------|-----------|
| API | `apps/api` | NestJS + Prisma + Postgres | Node host / Docker |
| Web | `apps/web` | React + Vite (static SPA) | Any static host |
| Shared | `packages/shared` | Zod schemas shared by both | (compiled into each app) |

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
```

## Checks
```sh
pnpm -r typecheck && pnpm -r test && pnpm -r build
```
