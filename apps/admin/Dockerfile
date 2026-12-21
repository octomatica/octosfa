# Admin image (task 0.9): the static production build served by unprivileged nginx on :8080.
# The API address is fixed at build time (Vite inlines it), so each environment has its own image:
#   docker build -f apps/admin/Dockerfile --build-arg VITE_API_BASE_URL=https://api.example -t octosfa-admin .
# The API's ADMIN_ORIGIN must be the origin this image is served from, or CORS rejects requests.
# Sentry (task 0.11), optional: --build-arg VITE_SENTRY_DSN / VITE_SENTRY_ENVIRONMENT /
# VITE_SENTRY_RELEASE (inlined like the API address). VITE_SENTRY_ENVIRONMENT=staging also switches
# the favicon to the orange staging one (env-icons.ts). Source maps go to Sentry only with
#   --secret id=sentry_auth_token,env=SENTRY_AUTH_TOKEN --build-arg SENTRY_ORG=… --build-arg SENTRY_PROJECT=…
# The token is a build secret: it is in no layer, no build arg and not in the bundle.

FROM node:24.22.0-alpine3.24 AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs tsconfig.base.json ./
COPY apps/admin/package.json apps/admin/
COPY packages/api-client/package.json packages/api-client/
COPY packages/config/package.json packages/config/
COPY packages/help/package.json packages/help/
RUN pnpm install --frozen-lockfile --filter "@sfa/admin..."
COPY packages/api-client packages/api-client
COPY packages/config packages/config
COPY packages/help packages/help
COPY apps/admin apps/admin
# Help articles go into the bundle (ADR-0084).
COPY docs/help docs/help
ARG VITE_API_BASE_URL
RUN test -n "$VITE_API_BASE_URL" || { echo "build arg VITE_API_BASE_URL is required" >&2; exit 1; }
ARG VITE_SENTRY_DSN VITE_SENTRY_ENVIRONMENT VITE_SENTRY_RELEASE SENTRY_ORG SENTRY_PROJECT
RUN --mount=type=secret,id=sentry_auth_token \
    SENTRY_AUTH_TOKEN="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)" \
    pnpm --filter @sfa/admin build
# Source maps are for Sentry only: nginx never serves them.
RUN find apps/admin/dist -name "*.map" -delete

FROM nginxinc/nginx-unprivileged:1.31.7-alpine3.24
COPY apps/admin/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/admin/dist /usr/share/nginx/html
EXPOSE 8080
