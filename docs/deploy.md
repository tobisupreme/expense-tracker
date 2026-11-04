# Deploying

There are three independently deployable apps plus Postgres:

| App | Artifact | Needs at build time | Needs at runtime |
|-----|----------|--------------------|------------------|
| **api** | `apps/api/Dockerfile` (Node 24) | — | the env vars below; it runs migrations on start |
| **web** | static files (`apps/web/dist`) or `apps/web/Dockerfile` | `VITE_API_URL`, `VITE_SITE_URL`, `VITE_TURNSTILE_SITE_KEY` | nothing (static) |
| **site** | static files (`apps/site/dist`) or `apps/site/Dockerfile` | `SITE_URL`, `PUBLIC_APP_URL` | nothing (static) |

Use sibling subdomains of one domain: `example.com` (site), `app.example.com` (web) and `api.example.com` (api).
- The refresh cookie relies on web and API being *same-site* (D5).
- If web and API are on unrelated domains (e.g. `*.pages.dev` + `*.onrender.com`), the cookie becomes third-party and Safari blocks it.

## Before either path
1. **Turnstile:** Cloudflare dashboard → Turnstile → Add widget.
   - Hostname: `app.example.com`. Mode: Managed.
   - Note the site key and secret key.
2. **SMTP:** create an account with any provider (Resend, Postmark, SES, Mailgun) and verify the sending domain (SPF/DKIM).
3. **Google sign-in (optional):** Google Cloud Console → Credentials → OAuth client (Web).
   - Redirect URI: `https://api.example.com/v1/auth/google/callback`.
   - The OAuth consent screen needs the homepage `https://example.com` and privacy policy `https://example.com/privacy`.
4. **Secrets:** generate `JWT_SECRET` with `openssl rand -base64 48`.

### API environment
| Var | Example |
|-----|---------|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | `postgresql://…` |
| `WEB_ORIGIN` | `https://app.example.com` (CORS + links in emails) |
| `API_URL` | `https://api.example.com` (OAuth callback, ICS feed URLs) |
| `SITE_URL` | `https://example.com` |
| `JWT_SECRET` | 48 random bytes, base64 |
| `TURNSTILE_SECRET_KEY` | **required**: the API refuses to boot in production without it |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_SECURE` / `MAIL_FROM` | provider values |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional |
| `ADMIN_EMAILS` | comma-separated |
| `COOKIE_DOMAIN` | leave empty |

Run **one** API instance. Rate-limit counters are in memory (architecture.md, "Storage decisions").

## A. PaaS
- **Postgres:** create a database (Neon, Supabase or Render Postgres) and copy its connection string into `DATABASE_URL`.
- **API** (Render / Fly / Railway):
  - Build from `apps/api/Dockerfile` with the build context at the **repo root**.
  - Health check: `/v1/health`. Instances: 1.
  - Set the env vars above and attach `api.example.com`.
- **Web** (Cloudflare Pages / Netlify / Vercel):
  - Build command: `pnpm --filter shared build && pnpm --filter web build`. Output: `apps/web/dist`.
  - Set the `VITE_*` vars and add an SPA fallback to `/index.html`:
    - Netlify: `/* /index.html 200`
    - Cloudflare Pages: automatic when there's no `404.html`
  - Attach `app.example.com`.
- **Site** (same kind of host):
  - Build command: `pnpm --filter site build`. Output: `apps/site/dist`.
  - Set `SITE_URL` and `PUBLIC_APP_URL`, and attach `example.com`, with `www` redirecting to the apex.
- **Security headers:** copy the headers from `deploy/Caddyfile` into your host's config (`_headers` on Netlify or Cloudflare Pages). The app's CSP matters most.

Redeploying any one app never requires touching the others.

## B. Own VPS (Docker Compose)
On a VPS with Docker, and DNS A/AAAA records for `example.com`, `www.example.com`, `app.example.com` and `api.example.com` pointing at it:
```sh
git clone <repo> expense-tracker && cd expense-tracker
cp deploy/.env.prod.example .env.prod      # fill it in
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod ps   # api should be (healthy)
```
Caddy obtains TLS certificates automatically and adds HSTS, CSP, frame and referrer headers.

Redeploy a single app after `git pull`:
```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build api   # or web / site
```

Back up the database:
```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod exec postgres pg_dump -U expense expense | gzip > backup-$(date +%F).sql.gz
```
- ponytail: backups are manual. Put the line above in a daily cron and copy the files off the box.

### Rehearse it locally first
`*.localhost` domains get local certificates from Caddy and resolve to loopback, so the whole production stack runs on your machine:
```sh
cat > /tmp/env.prod.test <<'EOF'
SITE_DOMAIN=expense.localhost
APP_DOMAIN=app.expense.localhost
API_DOMAIN=api.expense.localhost
POSTGRES_PASSWORD=localtestpassword
JWT_SECRET=local-test-secret-0123456789abcdef0123456789
TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
SMTP_HOST=localhost
MAIL_FROM="Expense Tracker <no-reply@expense.localhost>"
EOF
docker compose -p expense-prod -f docker-compose.prod.yml --env-file /tmp/env.prod.test up -d --build
# open https://expense.localhost (accept the local certificate)
docker compose -p expense-prod -f docker-compose.prod.yml --env-file /tmp/env.prod.test down -v
```
In this rehearsal, emails fail quietly because SMTP points at nothing.

## After launch
- Add the site to Google Search Console and Bing Webmaster Tools, and submit `https://example.com/sitemap-index.xml`.
- Send yourself a test digest by setting your timezone so that it's 08:xx where you are, or check the API logs for `digest:` lines each hour.
- Work through the backlink checklist in `spec/marketing-site.md`.
