#!/usr/bin/env bash
# Generated contracts match their sources (RFC-3 gate 2, S0-A3). Run from the repository root.
# Regenerates contracts/openapi/*.yaml from the Zod schemas of apps/api, @sfa/api-client from
# admin.yaml and the @sfa/config types from contracts/visit-config.schema.json, then fails if the result differs from the checked-out files (changed, deleted or new
# untracked files). Locally: stage your regenerated files first, the check compares with the index.
set -euo pipefail

pnpm --filter @sfa/api openapi
pnpm --filter @sfa/api-client generate
pnpm --filter @sfa/config generate

paths=(contracts/openapi packages/api-client/src/generated packages/config/src/generated)
untracked="$(git ls-files --others --exclude-standard -- "${paths[@]}")"
if ! git diff --quiet -- "${paths[@]}" || [ -n "$untracked" ]; then
  git --no-pager diff -- "${paths[@]}"
  [ -z "$untracked" ] || printf 'untracked generated files:\n%s\n' "$untracked"
  echo "::error::generated contracts are stale: run \`pnpm --filter @sfa/api openapi && pnpm --filter @sfa/api-client generate\` and commit the result"
  exit 1
fi
echo "contracts are up to date"
