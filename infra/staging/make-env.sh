#!/usr/bin/env bash
# Builds the env file of staging (ADR-0006, names — ADR-0010) or of the pilot production (ADR-0144)
# from variables of the deploy job and prints it to stdout. DEPLOY_ENV names the environment
# (`staging` when unset); it becomes SENTRY_ENVIRONMENT of the API and the worker. Production also
# needs the backup settings (BACKUP_*, B2_BUCKET_BACKUPS), which only backup.sh on the server reads.
# The caller writes it to a file with mode 600 and never prints it.
# Connection strings are composed here from the passwords (they are not separate secrets).
# Errors name the variable, never its value.
set -euo pipefail

secrets=(
  POSTGRES_PASSWORD
  SFA_OWNER_DB_PASSWORD
  SFA_APP_DB_PASSWORD
  SFA_PLATFORM_DB_PASSWORD
  JWT_SECRET
  DB_KEY_SECRET
  PLATFORM_ADMIN_EMAIL
  PLATFORM_ADMIN_PASSWORD
  SENTRY_DSN_API
)
settings=(API_LOCAL_PORT ADMIN_LOCAL_PORT ADMIN_ORIGIN)
# Photo storage, Backblaze B2 (task 1.13): written as the S3_* variables the API reads.
# S3_FORCE_PATH_STYLE is optional and only for the deploy script tests against MinIO (test.sh);
# Environment staging does not set it, B2 takes the default `false` (bucket in the host name).
storage=(B2_KEY_ID B2_APPLICATION_KEY B2_BUCKET_PHOTOS B2_S3_ENDPOINT B2_REGION)
force_path_style="${S3_FORCE_PATH_STYLE:-false}"
deploy_env="${DEPLOY_ENV:-staging}"
# Database backups of production (ADR-0144): a write-only key of the backup bucket of the same B2
# account (endpoint and region of the photo bucket) and the public age key the dumps are encrypted to.
backup=()
[ "$deploy_env" != production ] || backup=(BACKUP_B2_KEY_ID BACKUP_B2_APPLICATION_KEY B2_BUCKET_BACKUPS BACKUP_AGE_RECIPIENT)

problems=()
case "$deploy_env" in
  staging | production) label="$deploy_env" ;;
  *)
    label=deploy
    problems+=("DEPLOY_ENV must be staging or production")
    ;;
esac
for name in "${secrets[@]}" "${settings[@]}" "${storage[@]}" "${backup[@]}"; do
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
# Key of the copies of phone database keys (ADR-0042 p. 2): 32 random bytes in base64.
if [ -n "${DB_KEY_SECRET-}" ] && ! { [[ "$DB_KEY_SECRET" =~ ^[A-Za-z0-9+/]{43}=$ ]] &&
  [ "$(base64 -d <<<"$DB_KEY_SECRET" 2>/dev/null | wc -c)" -eq 32 ]; }; then
  problems+=("DB_KEY_SECRET must be 32 bytes in base64 (openssl rand -base64 32)")
fi
# Keys of the webhook secrets of orders (ADR-0134 п. 2): optional, 32 random bytes in base64; the
# previous one only while the key is changed, and only with a current one.
for name in CONNECTOR_SECRET_KEY CONNECTOR_SECRET_KEY_PREVIOUS; do
  value="${!name-}"
  if [ -n "$value" ] && ! { [[ "$value" =~ ^[A-Za-z0-9+/]{43}=$ ]] &&
    [ "$(base64 -d <<<"$value" 2>/dev/null | wc -c)" -eq 32 ]; }; then
    problems+=("$name must be 32 bytes in base64 (openssl rand -base64 32)")
  fi
done
if [ -n "${CONNECTOR_SECRET_KEY_PREVIOUS-}" ] && [ -z "${CONNECTOR_SECRET_KEY-}" ]; then
  problems+=("CONNECTOR_SECRET_KEY_PREVIOUS is set without CONNECTOR_SECRET_KEY")
fi
if [ -n "${SENTRY_DSN_API-}" ] && ! [[ "$SENTRY_DSN_API" =~ ^https://[^/@]+@[^/]+/[0-9]+$ ]]; then
  problems+=("SENTRY_DSN_API must be a Sentry DSN like https://<key>@<host>/<project>")
fi
if [ -n "${ADMIN_ORIGIN-}" ] && ! [[ "$ADMIN_ORIGIN" =~ ^https?://[^/]+$ ]]; then
  problems+=("ADMIN_ORIGIN must be an origin like https://admin.example.com")
fi
case "$force_path_style" in
  false) endpoint_re='^https://[A-Za-z0-9.-]+(:[0-9]+)?$' ;;
  # MinIO of test.sh: path-style, plain HTTP inside the Docker network.
  true) endpoint_re='^https?://[A-Za-z0-9.-]+(:[0-9]+)?$' ;;
  *) problems+=("S3_FORCE_PATH_STYLE must be true or false") ;;
esac
if [ -n "${B2_S3_ENDPOINT-}" ] && [ -n "${endpoint_re-}" ] && ! [[ "$B2_S3_ENDPOINT" =~ $endpoint_re ]]; then
  problems+=("B2_S3_ENDPOINT must be an endpoint like https://s3.<region>.backblazeb2.com (no path)")
fi
if [ -n "${B2_REGION-}" ] && ! [[ "$B2_REGION" =~ ^[a-z0-9]+(-[a-z0-9]+)+$ ]]; then
  problems+=("B2_REGION must be a region like eu-central-003")
fi
# The B2 endpoint names its region: a mismatch fails every signed request.
if [[ "${B2_S3_ENDPOINT-}" =~ ^https://s3\.([a-z0-9-]+)\.backblazeb2\.com$ ]] && [ -n "${B2_REGION-}" ] &&
  [ "${BASH_REMATCH[1]}" != "$B2_REGION" ]; then
  problems+=("B2_REGION does not match the region in B2_S3_ENDPOINT")
fi
# S3 / B2 bucket names: 6-63 lowercase letters, digits and hyphens.
if [ -n "${B2_BUCKET_PHOTOS-}" ] && ! [[ "$B2_BUCKET_PHOTOS" =~ ^[a-z0-9][a-z0-9-]{4,61}[a-z0-9]$ ]]; then
  problems+=("B2_BUCKET_PHOTOS must be a bucket name: 6-63 lowercase letters, digits and hyphens")
fi
if [ -n "${B2_BUCKET_BACKUPS-}" ] && ! [[ "$B2_BUCKET_BACKUPS" =~ ^[a-z0-9][a-z0-9-]{4,61}[a-z0-9]$ ]]; then
  problems+=("B2_BUCKET_BACKUPS must be a bucket name: 6-63 lowercase letters, digits and hyphens")
fi
if [ -n "${B2_BUCKET_BACKUPS-}" ] && [ "${B2_BUCKET_BACKUPS-}" = "${B2_BUCKET_PHOTOS-}" ]; then
  problems+=("B2_BUCKET_BACKUPS must not be the photo bucket")
fi
# The backup key goes into a curl config file (backup.sh): no quote, no backslash, no space.
for name in BACKUP_B2_KEY_ID BACKUP_B2_APPLICATION_KEY; do
  if [ -n "${!name-}" ] && ! [[ "${!name}" =~ ^[A-Za-z0-9+/=_.-]+$ ]]; then
    problems+=("$name must be a B2 key: letters, digits and + / = _ . -")
  fi
done
if [ -n "${BACKUP_B2_KEY_ID-}" ] && [ "${BACKUP_B2_KEY_ID-}" = "${B2_KEY_ID-}" ]; then
  problems+=("BACKUP_B2_KEY_ID must be a key of its own, not the photo key")
fi
# An age public key (age-keygen -y): age1 and 58 characters of bech32.
if [ -n "${BACKUP_AGE_RECIPIENT-}" ] && ! [[ "$BACKUP_AGE_RECIPIENT" =~ ^age1[02-9ac-hj-np-z]{58}$ ]]; then
  problems+=("BACKUP_AGE_RECIPIENT must be an age public key like age1… (age-keygen -y)")
fi
# Optional (ADR-0116, ADR-0117 п. 8): the FCM service account of the worker; empty — push is off.
# The JSON key spans lines: it is checked and written compact (jq -c), on one line.
fcm_json=""
if [ -n "${FCM_SERVICE_ACCOUNT_JSON-}" ]; then
  if fcm_json="$(jq -ce 'select(type == "object" and (.project_id | type) == "string"
      and (.client_email | type) == "string" and (.private_key | type) == "string")' \
      <<<"$FCM_SERVICE_ACCOUNT_JSON" 2>/dev/null)"; then
    case "$fcm_json" in
      *"'"*) problems+=("FCM_SERVICE_ACCOUNT_JSON must not contain a single quote") ;;
    esac
  else
    fcm_json=""
    problems+=("FCM_SERVICE_ACCOUNT_JSON must be the JSON key of a service account (project_id, client_email, private_key)")
  fi
fi
# Optional (ADR-0122): the key of the Claude API, only for the API; empty — the help assistant is off.
# Keys are one word of printable characters; a quote would break the env file.
if [ -n "${ANTHROPIC_API_KEY-}" ] && ! [[ "$ANTHROPIC_API_KEY" =~ ^[A-Za-z0-9_-]+$ ]]; then
  problems+=("ANTHROPIC_API_KEY must be an API key: letters, digits, - and _")
fi
# Optional settings of the assistant (ADR-0122 п. 2, 8): empty — the defaults of the API.
if [ -n "${ASSISTANT_MODEL-}" ] && ! [[ "$ASSISTANT_MODEL" =~ ^[a-z0-9.-]+$ ]]; then
  problems+=("ASSISTANT_MODEL must be a model id like claude-opus-5-5")
fi
for name in ASSISTANT_USER_DAILY_LIMIT ASSISTANT_CLIENT_MONTHLY_LIMIT; do
  if [ -n "${!name-}" ] && ! [[ "${!name}" =~ ^[1-9][0-9]{0,6}$ ]]; then
    problems+=("$name must be a whole number from 1")
  fi
done
# Optional (ADR-0044): the oldest app version the API serves pull and config to; empty — no minimum.
if [ -n "${MIN_APP_VERSION-}" ] && ! [[ "$MIN_APP_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(\+[0-9]+)?$ ]]; then
  problems+=("MIN_APP_VERSION must be a version like 1.4.0 or 1.4.0+12")
fi
if [ "${#problems[@]}" -gt 0 ]; then
  printf '%s\n' "${problems[@]/#/$label env: }" >&2
  exit 1
fi

uri() { jq -rn --arg v "$1" '$v | @uri'; }
db_url() { printf 'postgres://%s:%s@postgres:5432/sfa' "$1" "$(uri "$2")"; }

line() { printf "%s='%s'\n" "$1" "$2"; }
echo "# Written by the deploy workflow from GitHub Environment $deploy_env. Do not edit or print."
line SENTRY_ENVIRONMENT "$deploy_env"
for name in "${secrets[@]}" "${settings[@]}"; do
  line "$name" "${!name}"
done
line DATABASE_URL_OWNER "$(db_url sfa_owner "$SFA_OWNER_DB_PASSWORD")"
line DATABASE_URL_APP "$(db_url sfa_app "$SFA_APP_DB_PASSWORD")"
line DATABASE_URL_PLATFORM "$(db_url sfa_platform "$SFA_PLATFORM_DB_PASSWORD")"
line S3_ENDPOINT "$B2_S3_ENDPOINT"
line S3_REGION "$B2_REGION"
line S3_BUCKET_PHOTOS "$B2_BUCKET_PHOTOS"
line S3_FORCE_PATH_STYLE "$force_path_style"
line S3_ACCESS_KEY_ID "$B2_KEY_ID"
line S3_SECRET_ACCESS_KEY "$B2_APPLICATION_KEY"
line MIN_APP_VERSION "${MIN_APP_VERSION-}"
line FCM_SERVICE_ACCOUNT_JSON "$fcm_json"
line CONNECTOR_SECRET_KEY "${CONNECTOR_SECRET_KEY-}"
line CONNECTOR_SECRET_KEY_PREVIOUS "${CONNECTOR_SECRET_KEY_PREVIOUS-}"
line ANTHROPIC_API_KEY "${ANTHROPIC_API_KEY-}"
line ASSISTANT_MODEL "${ASSISTANT_MODEL-}"
line ASSISTANT_USER_DAILY_LIMIT "${ASSISTANT_USER_DAILY_LIMIT-}"
line ASSISTANT_CLIENT_MONTHLY_LIMIT "${ASSISTANT_CLIENT_MONTHLY_LIMIT-}"
if [ "${#backup[@]}" -gt 0 ]; then
  line BACKUP_S3_ENDPOINT "$B2_S3_ENDPOINT"
  line BACKUP_REGION "$B2_REGION"
  line BACKUP_BUCKET "$B2_BUCKET_BACKUPS"
  line BACKUP_FORCE_PATH_STYLE "$force_path_style"
  line BACKUP_KEY_ID "$BACKUP_B2_KEY_ID"
  line BACKUP_APPLICATION_KEY "$BACKUP_B2_APPLICATION_KEY"
  line BACKUP_AGE_RECIPIENT "$BACKUP_AGE_RECIPIENT"
fi
