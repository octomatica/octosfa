#!/usr/bin/env bash
# Generated Dart code of apps/mobile matches its sources (RFC-3 gate 2): the API client and models
# from contracts/openapi/mobile.yaml, the build_runner outputs (drift, json, retrofit) and the
# strings of the interface (gen-l10n). Run from the repository root after `pub get`. DART and
# FLUTTER select the SDK (CI: plain `dart` and `flutter`).
# Locally: stage your regenerated files first, the check compares with the index.
set -euo pipefail

DART="${DART:-fvm dart}" FLUTTER="${FLUTTER:-fvm flutter}" apps/mobile/tool/generate.sh

paths=(apps/mobile/lib)
untracked="$(git ls-files --others --exclude-standard -- "${paths[@]}")"
if ! git diff --quiet -- "${paths[@]}" || [ -n "$untracked" ]; then
  git --no-pager diff -- "${paths[@]}"
  [ -z "$untracked" ] || printf 'untracked generated files:\n%s\n' "$untracked"
  echo "::error::generated Dart code is stale: run \`apps/mobile/tool/generate.sh\` and commit the result"
  exit 1
fi
echo "generated Dart code is up to date"
