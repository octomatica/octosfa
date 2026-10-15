# Admin image (task 0.9): the static production build served by unprivileged nginx on :8080.
# The API address is fixed at build time (Vite inlines it), so each environment has its own image:
#   docker build -f apps/admin/Dockerfile --build-arg VITE_API_BASE_URL=https://api.example -t octosfa-admin .
# The API's ADMIN_ORIGIN must be the origin this image is served from, or CORS rejects requests.

FROM node:24.22.0-alpine3.24 AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs tsconfig.base.json ./
COPY apps/admin/package.json apps/admin/
COPY packages/api-client/package.json packages/api-client/
RUN pnpm install --frozen-lockfile --filter "@sfa/admin..."
COPY packages/api-client packages/api-client
COPY apps/admin apps/admin
ARG VITE_API_BASE_URL
RUN test -n "$VITE_API_BASE_URL" || { echo "build arg VITE_API_BASE_URL is required" >&2; exit 1; }
RUN pnpm --filter @sfa/admin build

FROM nginxinc/nginx-unprivileged:1.31.7-alpine3.24
COPY apps/admin/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/admin/dist /usr/share/nginx/html
EXPOSE 8080
