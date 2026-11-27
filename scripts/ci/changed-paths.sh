#!/usr/bin/env bash
# Path filters for CI. Usage: scripts/ci/changed-paths.sh <base-ref>
# Prints `ts=`, `dart=`, `db=`, `e2e=`, `mobile_it=`, `mobile_flows=`, `mobile_release=`, `staging=`, `help=` and `loadtest=` (true|false, GITHUB_OUTPUT format) to stdout.
# `db` gates the migrations job (gate 6): migrations, the gate seed and the code applying them.
# `e2e` gates the admin e2e job: the admin and everything its scenarios run on (API image with the
# mart worker, database).
# `mobile_it` gates the mobile integration tests: the app and the API image they run against.
# `mobile_flows` gates the Maestro flows of a PR (pilot, ADR-0071): the app and its flows only. They share
# the one emulator with mobile-it, and a PR changing just the API would hold that queue twice as long
# (ADR-0075); a push to main runs them by `mobile_it`.
# `mobile_release` gates the quick checks of the release path (task 7.9, ADR-0095): actionlint over every
# workflow, shellcheck of apps/mobile/tool/, the app's CHANGELOG.md against its pubspec.yaml.
# `help` — the admin help articles (docs/help/, ADR-0084) changed: the `ts` job tests the admin and the
# API (the knowledge of the assistant, ADR-0122 п. 4) even if turbo finds no package changed (it sees
# none in docs/); `e2e` runs too, the articles are in both images.
# `loadtest` — the load-test stand (infra/loadtest/, ADR-0093): its history.sql is run by the tests of
# the API and the worker, which turbo does not see as affected; the `ts` job runs them.
# `staging` gates the server deploy scripts job: infra/staging, infra/production (backups, ADR-0144),
# the deploy workflows, the images and what they contain (the API image also carries the worker).
# Whole-repo triggers (workflow, CI scripts, contracts) enable both sides.
# The demo set (demo/) is read by the API tests and by the shared fixtures: `ts` and `dart` only.
set -euo pipefail
base="${1:?base ref required}"

# Markdown (CLAUDE.md, README, docs) never changes what a job builds or tests, so it triggers nothing;
# `security` runs anyway. The exception is the admin help (`docs/help/`, ADR-0084): its articles are
# built into the admin image, and the admin tests check them (format, coverage of the routes). Labels on the PR play no part, only the changed files do.
# A failing `git diff` (unknown base, no merge base) must fail the job, not read as "nothing changed".
# --no-renames lists the old path too, so code renamed to .md still triggers its jobs.
all="$(git diff --no-renames --name-only "$base"...HEAD)"
files="$(printf '%s\n' "$all" | awk '!/\.md$/ || /^docs\/help\//')"
# The app's CHANGELOG.md counts for `mobile_release` only: a CHANGELOG line must not run dart or mobile-it.
release_files="$(printf '%s\n' "$all" | awk '!/\.md$/ || /^apps\/mobile\/CHANGELOG\.md$/')"

match() {
  local list="${2:-$files}"
  [ -n "$list" ] && printf '%s\n' "$list" | grep -Eq "$1" && echo true || echo false
}

common='^(\.github/workflows/ci\.yml|scripts/ci/|scripts/coverage-changed-lines|contracts/|\.nvmrc$)'
ts_re="$common|^(demo/|docs/help/|infra/loadtest/|apps/(admin|api|worker)/|packages/|scripts/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|\.pnpmfile\.cjs$|turbo\.json$|tsconfig\.base\.json$|biome\.json$|\.claude/)"
dart_re="$common|^(demo/|apps/mobile/)"
e2e_re="$common|^(docs/help/|apps/(admin|api|worker)/|packages/(db|api-client|config|help)/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|\.pnpmfile\.cjs$|\.dockerignore$)"
mobile_it_re="$common|^(apps/(mobile|api)/|packages/(db|config|help)/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|\.pnpmfile\.cjs$|\.dockerignore$)"
mobile_flows_re="$common|^apps/mobile/"
mobile_release_re='^(\.github/(workflows/|actionlint\.yaml$)|scripts/release/|scripts/ci/install-actionlint\.sh$|apps/mobile/(tool/|pubspec\.yaml$|CHANGELOG\.md$))'
staging_re="$common|^(infra/staging/|infra/production/|docs/help/|infra/postgres/|\.github/workflows/deploy-(staging|production|server)\.yml$|apps/(admin|api|worker)/|packages/(db|api-client|config|help)/|package\.json$|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|\.pnpmfile\.cjs$|tsconfig\.base\.json$|\.dockerignore$)"
db_re='^(\.github/workflows/ci\.yml|\.nvmrc$|pnpm-lock\.yaml$|packages/db/|infra/postgres/)'

echo "ts=$(match "$ts_re")"
echo "dart=$(match "$dart_re")"
echo "db=$(match "$db_re")"
echo "e2e=$(match "$e2e_re")"
echo "mobile_it=$(match "$mobile_it_re")"
echo "mobile_flows=$(match "$mobile_flows_re")"
echo "mobile_release=$(match "$mobile_release_re" "$release_files")"
echo "staging=$(match "$staging_re")"
echo "help=$(match '^docs/help/')"
echo "loadtest=$(match '^infra/loadtest/')"
