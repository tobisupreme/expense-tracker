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
- **Security headers:** copy the `add_header` lines from `deploy/nginx.conf` into your host's config (`_headers` on Netlify or Cloudflare Pages). The app's CSP matters most.

Redeploying any one app never requires touching the others.

## B. Own VPS (Docker Compose + nginx)
nginx runs on the host and is the only thing listening publicly. It terminates TLS (certbot), routes each domain and adds HSTS, CSP, frame and referrer headers.

The containers publish only on loopback:

| Container | Host port |
|-----------|-----------|
| api | `127.0.0.1:8300` |
| web | `127.0.0.1:8301` |
| site | `127.0.0.1:8302` |

If one of those ports is already taken on the box, change it in both `docker-compose.prod.yml` and `deploy/nginx.conf`.

On a VPS with Docker, nginx, certbot (`apt install nginx certbot python3-certbot-nginx`), and DNS A/AAAA records for `example.com`, `www.example.com`, `app.example.com` and `api.example.com` pointing at it:
```sh
git clone <repo> expense-tracker && cd expense-tracker
cp deploy/.env.prod.example .env.prod      # fill it in
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.prod ps   # api should be (healthy)
```
Then install the nginx config (see "nginx and TLS" below).

Manual redeploy of a single app (outside CI, e.g. while debugging on the box):
```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build api   # or web / site
```

Back up the database:
```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod exec postgres pg_dump -U expense expense | gzip > backup-$(date +%F).sql.gz
```
- ponytail: backups are manual. Put the line above in a daily cron and copy the files off the box.

## Automated deployment (GitHub Actions → VPS)

`.github/workflows/ci.yml` runs this pipeline:

| Event | What happens |
|-------|-------------|
| Pull request | typecheck, tests, builds, and the 3 images are built but **not pushed**. Fork PRs get no secrets. |
| Push to `main` | checks → images pushed to GHCR (`:sha-<7>`, `:main`) → **deploy waits for approval** |
| Tag `v1.2.0` | the same, and the images also get `:v1.2.0`. Release with `git tag v1.2.0 && git push origin v1.2.0`. |
| Actions → CI/CD → **Run workflow** with `image_tag` | redeploys an existing image tag, i.e. a **rollback**. It needs the same approval. |

The **`production` environment** is the approval gate:
- It needs one reviewer (you).
- It accepts deployments only from `main` and `v*` tags.
- Its SSH secrets are released only after approval.

On the server, `deploy/remote-deploy.sh` does the following:
1. Checks free disk space.
2. Pulls the images with the job's short-lived token. Nothing is stored on the box.
3. Backs up the database.
4. Starts the new version.
5. Waits for the API healthcheck. If the API never becomes healthy, it **rolls back automatically** to the previous tag. Database migrations are not reverted, so keep migrations backward compatible: add first, remove in a later release.
6. Prunes old images.

### One-time VPS setup
On a fresh Ubuntu/Debian VPS (2 GB RAM is plenty):
```sh
# as root
curl -fsSL https://get.docker.com | sh                      # Docker Engine + compose plugin
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy                                   # docker group = root-equivalent: keep this box single-purpose
apt install -y nginx certbot python3-certbot-nginx
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable
# Docker-published ports bypass ufw; the containers publish on 127.0.0.1 only, so they stay private.
```
DNS: point `example.com`, `www.example.com`, `app.example.com` and `api.example.com` (A/AAAA records) at the VPS.

CI's SSH key and the server's host key are both generated **on your machine**, never in CI:
```sh
ssh-keygen -t ed25519 -f ./deploy_key -N "" -C "github-actions-deploy"
ssh root@VPS "install -d -m 700 -o deploy -g deploy ~deploy/.ssh && tee -a ~deploy/.ssh/authorized_keys" < deploy_key.pub
ssh root@VPS "chown deploy:deploy ~deploy/.ssh/authorized_keys && chmod 600 ~deploy/.ssh/authorized_keys"
ssh-keyscan -t ed25519 VPS > known_hosts_entry              # compare its fingerprint with the provider's console
```
Production config lives only on the server:
```sh
scp deploy/.env.prod.example deploy@VPS:expense-tracker.env.prod
ssh deploy@VPS 'mkdir -p expense-tracker && mv expense-tracker.env.prod expense-tracker/.env.prod && chmod 600 expense-tracker/.env.prod && nano expense-tracker/.env.prod'
# daily backups at 03:15, kept 14 days:
ssh deploy@VPS '(crontab -l 2>/dev/null; echo "15 3 * * * cd ~/expense-tracker && bash deploy/backup.sh daily >> backups/cron.log 2>&1") | crontab -'
```

### nginx and TLS
The nginx config is set up once on the server, as root. CI never touches it.
Replace `example.com` with your domain, then let certbot add the certificates and the HTTP→HTTPS redirects:
```sh
# from your machine
sed 's/example\.com/yourdomain.com/g' deploy/nginx.conf | ssh root@VPS 'tee /etc/nginx/sites-available/expense-tracker >/dev/null'
# on the VPS, as root
ln -s /etc/nginx/sites-available/expense-tracker /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d yourdomain.com -d www.yourdomain.com -d app.yourdomain.com -d api.yourdomain.com
```
certbot renews the certificates automatically through its systemd timer.

If nginx already serves other sites on the box, this config sits next to them; only the `server_name`s must not overlap.

### GitHub settings
Repository **variables** (Settings → Secrets and variables → Actions → Variables). These are public values:

| Variable | Example |
|----------|---------|
| `VPS_HOST` | `203.0.113.10`. **Setting it is what enables the deploy job.** |
| `VPS_USER` / `VPS_PORT` / `VPS_DIR` | `deploy` / `22` / `expense-tracker` (these defaults apply if unset) |
| `SITE_DOMAIN` / `APP_DOMAIN` / `API_DOMAIN` | `example.com` / `app.example.com` / `api.example.com` |
| `TURNSTILE_SITE_KEY` | the public site key |

**Environment secrets** (Settings → Environments → production → Add secret):

| Secret | Value |
|--------|-------|
| `VPS_SSH_KEY` | contents of `deploy_key`. Then delete the local copy. |
| `VPS_KNOWN_HOSTS` | contents of `known_hosts_entry` |

The web and site images bake their domains in at build time. After setting the variables, push a commit (or re-run the workflow) so the images are rebuilt before the first deploy.

### Disk space on the VPS
| What grows | Bound |
|------------|-------|
| Container logs | `local` log driver, 3 × 10 MB per container (5 containers ≈ 150 MB max) |
| Images | unused images older than 7 days are pruned after every deploy. The previous release stays for fast rollbacks. |
| Backups | `backups/*.sql.gz`, kept for 14 days (`BACKUP_KEEP_DAYS`) |
| Deploys onto a full disk | refused below 3 GB free (`MIN_FREE_GB`), after trying to prune first |
| Volume `pgdata` | **never pruned automatically.** It holds your data. |

Check usage with `docker system df` and `df -h`. Every deploy prints both at the end of its log.

### Rehearse it locally first
`*.localhost` domains resolve to loopback, so the whole production stack runs on your machine. nginx runs in a container with a self-signed certificate in place of certbot's:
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

mkdir -p /tmp/nginx-test
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj /CN=expense.localhost \
  -addext "subjectAltName=DNS:expense.localhost,DNS:*.expense.localhost" \
  -keyout /tmp/nginx-test/key.pem -out /tmp/nginx-test/cert.pem
sed -e 's/example\.com/expense.localhost/g' \
  -e 's|listen 80;|listen 443 ssl; ssl_certificate /certs/cert.pem; ssl_certificate_key /certs/key.pem;|' \
  deploy/nginx.conf > /tmp/nginx-test/site.conf
docker run -d --rm --name expense-nginx --network host -v /tmp/nginx-test:/certs:ro \
  -v /tmp/nginx-test/site.conf:/etc/nginx/conf.d/default.conf:ro nginx:alpine
# open https://api.expense.localhost/v1/health and accept the certificate (otherwise the app's API calls fail),
# then https://app.expense.localhost

docker stop expense-nginx
docker compose -p expense-prod -f docker-compose.prod.yml --env-file /tmp/env.prod.test down -v
```
`--network host` lets the nginx container reach the loopback ports. It works on Linux, not on Docker Desktop for macOS or Windows.
In this rehearsal, emails fail quietly because SMTP points at nothing.

## After launch
- Add the site to Google Search Console and Bing Webmaster Tools, and submit `https://example.com/sitemap-index.xml`.
- Send yourself a test digest by setting your timezone so that it's 08:xx where you are, or check the API logs for `digest:` lines each hour.
- Work through the backlink checklist in `spec/marketing-site.md`.
