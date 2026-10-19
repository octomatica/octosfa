#!/usr/bin/env bash
# Breaking changes of an OpenAPI document. Usage: scripts/ci/openapi-breaking.sh <base> <revision>
# Exits 1 if <revision> breaks clients written against <base> (S0-A4): removed endpoint, removed or
# renamed response property (required or optional), optional request property made required,
# changed property type, ... Additions are fine. oasdiff rules; oasdiff-severity.txt raises
# "optional response property removed" (info by default) to an error: an old app may read it.
# oasdiff-ignore.txt lists approved exceptions, each by its exact oasdiff line (ADR-0025 п. 9).
set -euo pipefail
base="${1:?base document required}"
revision="${2:?revision document required}"
here="$(cd "$(dirname "$0")" && pwd)"

oasdiff breaking "$base" "$revision" \
  --severity-levels "$here/oasdiff-severity.txt" \
  --err-ignore "$here/oasdiff-ignore.txt" \
  --warn-ignore "$here/oasdiff-ignore.txt" \
  --fail-on WARN \
  --allow-external-refs=false \
  --format text \
  --color never
