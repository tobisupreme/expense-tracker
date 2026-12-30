# Build from the repo root:
#   docker build -f apps/web/Dockerfile -t expense-web \
#     --build-arg VITE_API_URL=https://api.example.com \
#     --build-arg VITE_SITE_URL=https://example.com \
#     --build-arg VITE_TURNSTILE_SITE_KEY=... .
# ponytail: config is baked in at build time (one image per environment); switch to a runtime /config.json if that hurts.
FROM node:24-slim AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter web...
COPY packages/shared packages/shared
COPY apps/web apps/web
ARG VITE_API_URL
ARG VITE_SITE_URL
ARG VITE_TURNSTILE_SITE_KEY
RUN test -n "$VITE_API_URL" || (echo "VITE_API_URL build arg is required" && exit 1)
RUN pnpm --filter shared build && pnpm --filter web build

FROM caddy:2-alpine
COPY --from=build /repo/apps/web/dist /srv
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
# Not root: the image lets the caddy binary bind :80 without it (cap_net_bind_service); it only needs to write its own state.
RUN chown -R nobody:nobody /data /config
USER nobody
EXPOSE 80
