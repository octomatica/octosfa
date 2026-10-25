#!/usr/bin/env bash
# Gate 4: changed-line coverage. Usage: scripts/ci/coverage-gate.sh <base-ref>
# Packages are listed here and picked up as soon as they produce coverage/lcov.info.
set -euo pipefail
base="${1:?base ref required}"

# <package dir>:<min % on changed lines>
packages=(
  "packages/config:95"
  "apps/mobile/packages/sfa_config:95"
  "packages/db:80"
  "packages/help:80"
  "packages/api-client:80"
  "apps/api:80"
  "apps/worker:80"
  "apps/admin:80"
  "apps/mobile:80"
)

status=0
for entry in "${packages[@]}"; do
  dir="${entry%%:*}"
  threshold="${entry##*:}"
  lcov="$dir/coverage/lcov.info"
  if [ ! -f "$lcov" ]; then
    echo "skip $dir: no coverage report (package not tested in this run)"
    continue
  fi
  node scripts/coverage-changed-lines.mjs --lcov "$lcov" --root "$dir" --threshold "$threshold" --base "$base" || status=1
done
exit $status
