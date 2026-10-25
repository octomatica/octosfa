# Server image (task 0.9). The same image runs the API, the migrations step
# (`node packages/db/scripts/migrate.ts`), the operator commands (`node apps/api/scripts/*.ts`) and
# the worker (`node apps/worker/bin/worker.ts`, task 5.2, ADR-0064), so all of them ship the same code.
# Build from the repository root: docker build -f apps/api/Dockerfile -t octosfa-api .
# Node runs the TypeScript sources directly (type stripping); there is no compile step.

FROM node:24.22.0-alpine3.24 AS deps
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY packages/config/package.json packages/config/
COPY packages/db/package.json packages/db/
COPY packages/help/package.json packages/help/
# Production dependencies of @sfa/api, @sfa/worker and their workspace packages only.
RUN pnpm install --frozen-lockfile --prod --filter "@sfa/api..." --filter "@sfa/worker..."

FROM deps AS sources
COPY apps/api/bin apps/api/bin
COPY apps/api/src apps/api/src
COPY apps/api/scripts apps/api/scripts
COPY apps/worker/bin apps/worker/bin
COPY apps/worker/src apps/worker/src
COPY packages/config/src packages/config/src
COPY packages/db/src packages/db/src
COPY packages/db/drizzle packages/db/drizzle
COPY packages/db/scripts/migrate.ts packages/db/scripts/
COPY packages/help/src packages/help/src
# The help articles: the knowledge of the assistant of the admin (ADR-0122 п. 4).
COPY docs/help docs/help
RUN find apps packages -name "*.test.ts" -delete

FROM node:24.22.0-alpine3.24
ENV NODE_ENV=production
WORKDIR /app
COPY --from=sources /app /app
# Unprivileged user of the base image; the code is owned by root and read-only for it.
USER node
# Version of the code in error reports (task 0.11): the commit sha, from the deploy workflow.
# Last, so a new sha rebuilds only this layer.
ARG SENTRY_RELEASE=""
ENV SENTRY_RELEASE=$SENTRY_RELEASE
EXPOSE 3000
CMD ["node", "apps/api/bin/server.ts"]
