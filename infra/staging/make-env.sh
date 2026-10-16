#!/usr/bin/env bash
# Builds the env file of staging (ADR-0006, names — ADR-0010) from variables of the deploy job and
# prints it to stdout. The caller writes it to a file with mode 600 and never prints it.
# Connection strings are composed here from the passwords (they are not separate secrets).
# Errors name the variable, never its value.
set -euo pipefail

secrets=(
  POSTGRES_PASSWORD
  SFA_OWNER_DB_PASSWORD
  SFA_APP_DB_PASSWORD
  SFA_PLATFORM_DB_PASSWORD
  JWT_SECRET
  PLATFORM_ADMIN_EMAIL
  PLATFORM_ADMIN_PASSWORD
  SENTRY_DSN_API
)
settings=(API_LOCAL_PORT ADMIN_LOCAL_PORT ADMIN_ORIGIN)

problems=()
for name in "${secrets[@]}" "${settings[@]}"; do
  value="${!name-}"
  if [ -z "$value" ]; then
    problems+=("$name is not set")
    continue
  fi
  # Values are written single-quoted (literal for compose): a quote or a line break would end them.
  case "$value" in
    *"'"* | *$'\n'* | *$'\r'*) problems+=("$name must not contain a single quote or a line break") ;;
  esac
done
for name in API_LOCAL_PORT ADMIN_LOCAL_PORT; do
  value="${!name-}"
  if [ -n "$value" ] && ! [[ "$value" =~ ^[0-9]+$ && "$value" -ge 1024 && "$value" -le 65535 ]]; then
    problems+=("$name must be a port number 1024-65535")
  fi
done
# Role passwords become SCRAM verifiers (packages/db): printable ASCII only.
for name in SFA_APP_DB_PASSWORD SFA_PLATFORM_DB_PASSWORD SFA_OWNER_DB_PASSWORD POSTGRES_PASSWORD; do
  value="${!name-}"
  if [ -n "$value" ] && ! LC_ALL=C grep -qx '[ -~]*' <<<"$value"; then
    problems+=("$name must be printable ASCII")
  fi
done
if [ -n "${JWT_SECRET-}" ] && [ "${#JWT_SECRET}" -lt 32 ]; then
  problems+=("JWT_SECRET must be at least 32 characters")
fi
if [ -n "${SENTRY_DSN_API-}" ] && ! [[ "$SENTRY_DSN_API" =~ ^https://[^/@]+@[^/]+/[0-9]+$ ]]; then
  problems+=("SENTRY_DSN_API must be a Sentry DSN like https://<key>@<host>/<project>")
fi
if [ -n "${ADMIN_ORIGIN-}" ] && ! [[ "$ADMIN_ORIGIN" =~ ^https?://[^/]+$ ]]; then
  problems+=("ADMIN_ORIGIN must be an origin like https://admin.example.com")
fi
if [ "${#problems[@]}" -gt 0 ]; then
  printf 'staging env: %s\n' "${problems[@]}" >&2
  exit 1
fi

uri() { jq -rn --arg v "$1" '$v | @uri'; }
db_url() { printf 'postgres://%s:%s@postgres:5432/sfa' "$1" "$(uri "$2")"; }

line() { printf "%s='%s'\n" "$1" "$2"; }
echo "# Written by the deploy workflow from GitHub Environment staging. Do not edit or print."
for name in "${secrets[@]}" "${settings[@]}"; do
  line "$name" "${!name}"
done
line DATABASE_URL_OWNER "$(db_url sfa_owner "$SFA_OWNER_DB_PASSWORD")"
line DATABASE_URL_APP "$(db_url sfa_app "$SFA_APP_DB_PASSWORD")"
line DATABASE_URL_PLATFORM "$(db_url sfa_platform "$SFA_PLATFORM_DB_PASSWORD")"
