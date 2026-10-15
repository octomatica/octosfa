#!/usr/bin/env bash
# OpenAPI compatibility against <base-ref> (RFC-3 gate 2). Usage: scripts/ci/openapi-compat.sh <base-ref>
# Run from the repository root.
#   mobile.yaml — breaking change fails the build (S0-4, S0-A4);
#   admin.yaml  — changelog only, never fails (RFC-3 blocks the mobile API only).
# A document absent in <base-ref> is new: nothing to compare. Reports also go to
# $GITHUB_STEP_SUMMARY when set.
set -euo pipefail
base="${1:?base ref required}"
here="$(cd "$(dirname "$0")" && pwd)"
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Writes the document of <base-ref> to $tmp/<name>; fails (1) if it does not exist there.
base_doc() {
  git cat-file -e "$base:contracts/openapi/$1" 2>/dev/null || return 1
  git show "$base:contracts/openapi/$1" > "$tmp/$1"
}

status=0

if base_doc mobile.yaml; then
  if [ ! -f contracts/openapi/mobile.yaml ]; then
    echo "::error::contracts/openapi/mobile.yaml was removed: every endpoint of the mobile API is gone"
    status=1
  elif ! "$here/openapi-breaking.sh" "$tmp/mobile.yaml" contracts/openapi/mobile.yaml > "$tmp/mobile.txt"; then
    cat "$tmp/mobile.txt"
    echo "::error::breaking change of the mobile API (contracts/openapi/mobile.yaml): old app versions in the field would break"
    { echo "### Mobile API: breaking changes"; echo '```'; cat "$tmp/mobile.txt"; echo '```'; } >> "$summary"
    status=1
  else
    cat "$tmp/mobile.txt"
    echo "mobile.yaml: compatible with $base"
  fi
else
  echo "mobile.yaml: not in $base, nothing to compare"
fi

if base_doc admin.yaml && [ -f contracts/openapi/admin.yaml ]; then
  {
    echo "### Admin API changes (not blocking)"
    oasdiff changelog "$tmp/admin.yaml" contracts/openapi/admin.yaml \
      --allow-external-refs=false --format markdown || echo "oasdiff changelog failed"
  } | tee -a "$summary"
else
  echo "admin.yaml: not in $base or removed, no changelog"
fi

exit $status
