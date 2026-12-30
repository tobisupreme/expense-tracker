# Build from the repo root:  docker build -f apps/site/Dockerfile --build-arg SITE_URL=https://example.com --build-arg PUBLIC_APP_URL=https://app.example.com -t expense-site .
FROM node:24-slim AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/site/package.json apps/site/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter site
COPY apps/site apps/site
COPY packages/shared/theme.css packages/shared/
ARG SITE_URL
ARG PUBLIC_APP_URL
RUN test -n "$SITE_URL" || (echo "SITE_URL build arg is required" && exit 1)
RUN pnpm --filter site build

FROM caddy:2-alpine
COPY --from=build /repo/apps/site/dist /srv
COPY apps/site/Caddyfile /etc/caddy/Caddyfile
# Not root: the image lets the caddy binary bind :80 without it (cap_net_bind_service); it only needs to write its own state.
RUN chown -R nobody:nobody /data /config
USER nobody
EXPOSE 80
