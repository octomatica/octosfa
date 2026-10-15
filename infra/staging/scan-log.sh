#!/usr/bin/env bash
# Fails if a deploy log contains the value of any named variable, as is or URL-encoded (inside a
# connection string). Prints names only. Usage: scan-log.sh <log> NAME…   (values from the env)
set -euo pipefail
log="${1:?log file required}"
shift
found=()
for name in "$@"; do
  value="${!name-}"
  [ -n "$value" ] || continue
  encoded="$(jq -rn --arg v "$value" '$v | @uri')"
  if grep -qF -- "$value" "$log" || grep -qF -- "$encoded" "$log"; then
    found+=("$name")
  fi
done
if [ "${#found[@]}" -gt 0 ]; then
  printf 'secret value in the deploy log: %s\n' "${found[@]}" >&2
  exit 1
fi
echo "deploy log: no secret values ($# checked)"
