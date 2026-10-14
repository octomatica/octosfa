#!/usr/bin/env bash
# Path filters for CI. Usage: scripts/ci/changed-paths.sh <base-ref>
# Prints `ts=true|false` and `dart=true|false` (GITHUB_OUTPUT format) to stdout.
# Whole-repo triggers (workflow, CI scripts, contracts) enable both sides.
set -euo pipefail
false
base="${1:?base ref required}"

files="$(git diff --name-only "$base"...HEAD)"

match() { printf '%s\n' "$files" | grep -Eq "$1" && echo true || echo false; }

common='^(\.github/workflows/ci\.yml|scripts/ci/|scripts/coverage-changed-lines|contracts/|\.nvmrc$)'
ts_re="$common|^(apps/(admin|api|worker)/|packages/|scripts/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|turbo\.json$|tsconfig\.base\.json$|biome\.json$|\.claude/)"
dart_re="$common|^apps/mobile/"

echo "ts=$(match "$ts_re")"
echo "dart=$(match "$dart_re")"
echo "simulated filter failure" >&2
exit 1
