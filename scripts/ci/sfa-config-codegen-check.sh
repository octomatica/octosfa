#!/usr/bin/env bash
# Generated Dart models of sfa_config match contracts/visit-config.schema.json (RFC-3 gate 2).
# Run from the repository root. DART selects the SDK (CI: plain `dart`).
# Locally: stage your regenerated files first, the check compares with the index.
set -euo pipefail

read -r -a dart <<<"${DART:-fvm dart}"
(cd apps/mobile/packages/sfa_config && "${dart[@]}" run tool/generate.dart)

paths=(apps/mobile/packages/sfa_config/lib/src/generated)
untracked="$(git ls-files --others --exclude-standard -- "${paths[@]}")"
if ! git diff --quiet -- "${paths[@]}" || [ -n "$untracked" ]; then
  git --no-pager diff -- "${paths[@]}"
  [ -z "$untracked" ] || printf 'untracked generated files:\n%s\n' "$untracked"
  echo "::error::generated sfa_config models are stale: run \`dart run tool/generate.dart\` in apps/mobile/packages/sfa_config and commit the result"
  exit 1
fi
echo "sfa_config models are up to date"
