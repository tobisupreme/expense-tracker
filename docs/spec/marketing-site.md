# Marketing Site & SEO

The site is a third independently deployed app, `apps/site`. It's a static Astro site on the apex domain.

| Host | App | Indexed? |
|------|-----|----------|
| `example.com` | `apps/site` (Astro, static) | **Yes**: the only indexed surface |
| `www.example.com` | 301 → `example.com` | n/a |
| `app.example.com` | `apps/web` (SPA) | No |
| `api.example.com` | `apps/api` | No |

## Pages
| Route | Purpose |
|-------|---------|
| `/` | Hero, the problem ("your spreadsheet doesn't tell you what's overdue"), feature highlights, a screenshot, and a CTA to `app.example.com/register` |
| `/features` | Recurring and one-off expenses, the due dashboard, email reminders, calendar and subscription feed, CSV import, analytics |
| `/faq` | Includes data privacy, currencies (no FX), how reminders work, and import from a spreadsheet |
| `/privacy` | Privacy policy. **Required anyway**: Google's OAuth consent screen needs a public homepage and privacy policy URL. |
| `/terms` | Terms of service |
| `/404` | Custom not-found page |

There's no pricing page, because pricing isn't defined yet. Add one when it is.

CTAs link to `app.example.com/register?utm_source=site&utm_medium=cta&utm_campaign=<page>`. The web app ignores UTM parameters.
- ponytail: UTM parameters are added with no product analytics to read them. They appear in the host's access logs, and are ready for a real analytics tool if one is added.

## Stack
- Astro 7 with static output. It ships **no client JS by default**, and the pages need none.
- Styling uses Tailwind 4 with the same four brand tokens as `apps/web`, copied into `apps/site/src/styles/global.css`.
  - ponytail: the tokens are copied rather than shared as a preset. Share them if they drift.
- `@astrojs/sitemap` generates `sitemap-index.xml`.
- Content is `.astro` and Markdown files in the repo. There's no CMS.
  - ponytail: no CMS. Add Astro content collections plus a Git-based CMS if a non-developer starts editing the copy.

## Technical SEO (all pages)
- `<title>` (≤ 60 chars) and `<meta name="description">` (≤ 155 chars), unique per page.
- `<link rel="canonical">` with an absolute `https://example.com/...` URL. No trailing-slash duplicates (`trailingSlash: 'never'`, `build.format: 'file'`).
  - Pages build as `features.html` and are served at `/features`. Static hosts do this by default; Caddy uses `try_files {path} {path}.html`.
- Open Graph and Twitter card tags, with a 1200×630 OG image (`public/og.png`). The image is static and isn't generated at runtime.
  - ponytail: one OG image shared by all pages. Add per-page images if social shares of inner pages matter.
- JSON-LD:
  - `Organization` and `WebSite` on `/`
  - `SoftwareApplication` (`applicationCategory: FinanceApplication`) on `/` and `/features`
  - `FAQPage` on `/faq`
- Semantic HTML:
  - one `<h1>` per page
  - real `<a href>` links for navigation
  - `alt` text on all images
- Images use Astro `<Image>`, which produces WebP or AVIF with explicit width and height (no layout shift). Below-the-fold images use `loading="lazy"`.
- `robots.txt`: `Allow: /` plus a `Sitemap:` line.
- **Targets**: Lighthouse SEO 100, Performance ≥ 95, and LCP < 2.0 s on mobile.
  - Measured on 2026-11-04 with Lighthouse on mobile: Performance 100, Accessibility 100, Best Practices 100, SEO 100. LCP was 1.2 s and CLS 0.

## Keeping the app and API out of the index
- `apps/web`:
  - `public/robots.txt` contains `User-agent: *` and `Disallow: /`
  - `index.html` has `<meta name="robots" content="noindex">`
  - Login and register pages get no search traffic. Search visitors arrive through the site.
- `apps/api` sends the `X-Robots-Tag: noindex` header on **every** response, via a global Nest middleware. That covers the ICS feed, which already set it.

## Links back to the site from the product ("only where natural")
- **Digest email footer**: `Expense Tracker · example.com` (site link), plus an unsubscribe link to the app's settings.
- **ICS feed**: the last line of each event's `DESCRIPTION` is `Expense Tracker — https://example.com`.
- **Web app**: the footer links to the site, `/privacy` and `/terms`.

These links help branding and referral traffic. Search engines don't count links inside email or calendar clients as backlinks.

## Earning backlinks (off-site, not code)
This launch checklist is tracked outside the repo:
1. Listings on Product Hunt, AlternativeTo (as an alternative to spreadsheet-based tracking and other bill trackers), SaaSHub, and the G2/Capterra free tiers.
2. Nigerian tech and personal-finance communities and newsletters. The sample data is NGN-first, so that's the natural audience.
3. Founder posts on the building story (NestJS + Astro, why there's no Redis), on dev.to and Hashnode with a canonical link to your own site if mirrored.
4. A Google Search Console and Bing Webmaster Tools setup, with the sitemap submitted.

Avoid buying links, link exchanges and private blog networks. They break Google's spam policies and risk a manual penalty.

**The ceiling**: a marketing site alone earns few natural backlinks. The strongest lever is a free, linkable tool, such as a public "what do my subscriptions cost per year" calculator. The site can host one later as an Astro React island at `/tools/...` without touching the app.

## Deployment
- Build: `pnpm --filter site build` outputs to `apps/site/dist`. It needs one env var, `SITE_URL=https://example.com`, used for the canonical URLs and the sitemap.
- **PaaS**: deploy to the static host Cloudflare Pages, Netlify or Vercel.
- **VPS**: the `site` service in `docker-compose.prod.yml` is a static-files image. nginx on the host routes `example.com` to it and redirects `www` to the apex.
- The site never calls the API, so it deploys and fails independently of everything else.
