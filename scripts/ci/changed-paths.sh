#!/usr/bin/env bash
# Path filters for CI. Usage: scripts/ci/changed-paths.sh <base-ref>
# Prints `ts=`, `dart=`, `db=` and `e2e=` (true|false, GITHUB_OUTPUT format) to stdout.
# `db` gates the migrations job (gate 6): migrations, the gate seed and the code applying them.
# `e2e` gates the admin e2e job: the admin and everything its scenarios run on (API, database).
# Whole-repo triggers (workflow, CI scripts, contracts) enable both sides.
set -euo pipefail
base="${1:?base ref required}"

files="$(git diff --name-only "$base"...HEAD)"

match() { printf '%s\n' "$files" | grep -Eq "$1" && echo true || echo false; }

common='^(\.github/workflows/ci\.yml|scripts/ci/|scripts/coverage-changed-lines|contracts/|\.nvmrc$)'
ts_re="$common|^(apps/(admin|api|worker)/|packages/|scripts/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|\.pnpmfile\.cjs$|turbo\.json$|tsconfig\.base\.json$|biome\.json$|\.claude/)"
dart_re="$common|^apps/mobile/"
e2e_re="$common|^(apps/(admin|api)/|packages/(db|api-client|config)/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|\.pnpmfile\.cjs$)"
db_re='^(\.github/workflows/ci\.yml|\.nvmrc$|pnpm-lock\.yaml$|packages/db/|infra/postgres/)'

echo "ts=$(match "$ts_re")"
echo "dart=$(match "$dart_re")"
echo "db=$(match "$db_re")"
echo "e2e=$(match "$e2e_re")"
