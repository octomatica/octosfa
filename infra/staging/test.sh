#!/usr/bin/env bash
# Integration test of the staging deploy (task 0.9) against the local Docker, as CI runs it:
# make-env.sh → env file 600 → deploy.sh up / verify, then the failure cases of S0-S3. The mart
# worker (task 5.2) runs from the API image and is checked end to end: an event reaches the marts; it
# gets Valkey and the photo storage for thumbnails (task 5.6).
# Photo storage (task 1.13): MinIO in the network of the project stands in for Backblaze B2, with a
# key limited to the photo bucket like the B2 key of staging (ADR-0006).
# Usage (repository root): infra/staging/test.sh <api-image> <admin-image>
# The admin image must be built with VITE_API_BASE_URL; its value does not matter here.
# Leaves nothing behind: own compose project, temporary dir, own image tags.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
API_SRC="${1:?api image required}"
ADMIN_SRC="${2:?admin image required}"

PROJECT="octosfa-staging-test"
WORK="$(mktemp -d)"
# Named after the project, as on the server (~/octosfa-staging): deploy.sh derives both from it.
DEPLOY_DIR="$WORK/$PROJECT"
LOG="$WORK/deploy.log"
export DEPLOY_DIR COMPOSE_PROJECT="$PROJECT" WAIT_SECONDS=60
API_PORT="${STAGING_TEST_API_PORT:-18300}"
ADMIN_PORT="${STAGING_TEST_ADMIN_PORT:-18301}"
STRAY_PORT="${STAGING_TEST_STRAY_PORT:-18302}"

# Test-only secrets, random per run (nothing secret-looking is committed for the scanner of CI).
# Characters that need URL encoding prove the connection strings are built right.
rnd() { head -c 18 /dev/urandom | base64 | tr -d '/+='; }
POSTGRES_PASSWORD="pg-$(rnd) /?#@"
SFA_OWNER_DB_PASSWORD="owner-$(rnd):%+"
SFA_APP_DB_PASSWORD="app-$(rnd)@/"
SFA_PLATFORM_DB_PASSWORD="platform-$(rnd)&="
JWT_SECRET="jwt-$(rnd)$(rnd)"
DB_KEY_SECRET="$(head -c 32 /dev/urandom | base64)"
PLATFORM_ADMIN_EMAIL="admin-$(rnd | tr '[:upper:]' '[:lower:]')@staging.test"
PLATFORM_ADMIN_PASSWORD="admin-$(rnd)"
# Nothing listens on port 9: an event the API might send fails fast and goes nowhere.
SENTRY_DSN_API="https://$(rnd)@127.0.0.1:9/1"
# MinIO: the root user creates the buckets and the limited key the deploy gets as B2_*.
MINIO_IMAGE="bitnamilegacy/minio:2025.7.23-debian-12-r3" # as infra/compose.yaml
MINIO="$PROJECT-minio"
MINIO_ROOT_PASSWORD="root-$(rnd)"
key_id="$(rnd)"
B2_KEY_ID="photos${key_id:0:10}" # MinIO: at most 20 characters
B2_APPLICATION_KEY="key-$(rnd)"
B2_BUCKET_PHOTOS=octosfa-staging-photos
OTHER_BUCKET=octosfa-staging-other
B2_S3_ENDPOINT=http://minio:9000
B2_REGION=us-east-1
# Only for MinIO: Environment staging does not set it (B2 is virtual-host style over HTTPS).
S3_FORCE_PATH_STYLE=true
export POSTGRES_PASSWORD SFA_OWNER_DB_PASSWORD SFA_APP_DB_PASSWORD SFA_PLATFORM_DB_PASSWORD JWT_SECRET DB_KEY_SECRET \
  PLATFORM_ADMIN_EMAIL PLATFORM_ADMIN_PASSWORD SENTRY_DSN_API MINIO_ROOT_PASSWORD \
  B2_KEY_ID B2_APPLICATION_KEY B2_BUCKET_PHOTOS B2_S3_ENDPOINT B2_REGION S3_FORCE_PATH_STYLE
export API_LOCAL_PORT="$API_PORT" ADMIN_LOCAL_PORT="$ADMIN_PORT"
export ADMIN_ORIGIN="http://127.0.0.1:$ADMIN_PORT"
SECRET_NAMES=(POSTGRES_PASSWORD SFA_OWNER_DB_PASSWORD SFA_APP_DB_PASSWORD SFA_PLATFORM_DB_PASSWORD
  JWT_SECRET DB_KEY_SECRET PLATFORM_ADMIN_EMAIL PLATFORM_ADMIN_PASSWORD SENTRY_DSN_API B2_KEY_ID
  B2_APPLICATION_KEY MINIO_ROOT_PASSWORD)

images=()
cleanup() {
  if [ -d "$DEPLOY_DIR/releases/good" ]; then
    API_IMAGE=x ADMIN_IMAGE=x docker compose --project-name "$PROJECT" --env-file "$DEPLOY_DIR/.env" \
      -f "$DEPLOY_DIR/releases/good/compose.yaml" down -v --remove-orphans >/dev/null 2>&1 || true
  fi
  docker rm -f "$PROJECT-stray" "$PROJECT-api-precheck" "$MINIO" >/dev/null 2>&1 || true
  docker network rm "${PROJECT}_default" >/dev/null 2>&1 || true
  [ "${#images[@]}" -eq 0 ] || docker image rm "${images[@]}" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

fail() {
  echo "STAGING TEST FAIL: $*" >&2
  echo "--- deploy log (tail)" >&2
  tail -n 40 "$LOG" >&2 || true
  exit 1
}
step() { echo "== $*"; }

# What the workflow uploads per release: this directory and owner.sql.
upload() {
  mkdir -p "$DEPLOY_DIR/releases/$1"
  cp "$ROOT"/infra/staging/{compose.yaml,deploy.sh,check-server.sh} "$ROOT/infra/postgres/owner.sql" \
    "$DEPLOY_DIR/releases/$1/"
}
tag() {
  docker tag "$2" "octosfa-api:$1"
  docker tag "$3" "octosfa-admin:$1"
  images+=("octosfa-api:$1" "octosfa-admin:$1")
}
# deploy <release> up|verify: the script of that release, as the workflow runs it.
deploy() {
  if [ "$2" = up ]; then set -- "$1" up "$1"; fi
  # Like on the server, the values come only from the env file: compose prefers the shell's.
  local unset=()
  for name in "${SECRET_NAMES[@]}" API_LOCAL_PORT ADMIN_LOCAL_PORT ADMIN_ORIGIN \
    B2_BUCKET_PHOTOS B2_S3_ENDPOINT B2_REGION S3_FORCE_PATH_STYLE SENTRY_ENVIRONMENT DEPLOY_ENV; do unset+=(-u "$name"); done
  env "${unset[@]}" bash "$DEPLOY_DIR/releases/$1/deploy.sh" "${@:2}" >>"$LOG" 2>&1
}
running_worker() {
  docker ps --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.service=worker" --format '{{.Image}}'
}
# SQL as the superuser of the test database (no RLS): what the API would have written.
psql_su() { docker exec "$PROJECT-postgres-1" psql -qtA -U postgres -d sfa -c "$1"; }
running_api() {
  docker ps --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.service=api" --format '{{.ID}} {{.Image}}'
}
api_ok() { curl -fsS --max-time 5 -o /dev/null "http://127.0.0.1:$API_PORT/health"; }
# `deploy good up` with an env file of make-env.sh with the overrides VAR=value… is refused by the
# photo storage check with <reason>: nothing changed, the running release untouched.
refused_by_storage() {
  local reason="$1" before
  shift
  (umask 077 && env "$@" bash "$ROOT/infra/staging/make-env.sh" >"$DEPLOY_DIR/.env") || fail "make-env.sh failed"
  before="$(running_api)"
  : >"$LOG.case"
  if LOG="$LOG.case" deploy good up; then fail "deploy succeeded although $reason"; fi
  cat "$LOG.case" >>"$LOG"
  grep -q "photo storage: bucket .* is not reachable: $reason" "$LOG.case" ||
    fail "no '$reason' from the storage check"
  grep -q "photo bucket is not reachable from the server .*nothing was changed, API and admin of good keep running" \
    "$LOG.case" || fail "no message that the deploy stopped before any change ($reason)"
  grep -q "migrations" "$LOG.case" && fail "migrations ran although the storage check failed ($reason)"
  [ "$(running_api)" = "$before" ] || fail "API changed after a failed storage check ($reason)"
  [ "$(cat "$DEPLOY_DIR/current")" = good ] || fail "current release changed after a failed storage check"
  api_ok || fail "API is down after a failed storage check ($reason)"
}

step "photo storage: MinIO in the network of the project, buckets, a key limited to one bucket"
# The network compose creates for the project, made first so MinIO is on it from the start.
docker network create --label com.docker.compose.project="$PROJECT" \
  --label com.docker.compose.network=default "${PROJECT}_default" >/dev/null
docker run -d --name "$MINIO" --network "${PROJECT}_default" --network-alias minio \
  -e MINIO_ROOT_USER=root -e MINIO_ROOT_PASSWORD "$MINIO_IMAGE" >/dev/null
# Bitnami runs MinIO for its setup, stops it and starts it again: wait for the final start.
for i in $(seq 1 90); do
  docker logs "$MINIO" 2>&1 | grep '\*\* Starting MinIO \*\*' >/dev/null && break
  [ "$i" -lt 90 ] || fail "MinIO did not start"
  sleep 1
done
for i in $(seq 1 30); do
  docker exec "$MINIO" sh -c 'mc --quiet alias set local http://127.0.0.1:9000 root "$MINIO_ROOT_PASSWORD"' \
    >/dev/null 2>&1 && break
  [ "$i" -lt 30 ] || fail "MinIO does not answer"
  sleep 1
done
# Values reach mc through the environment of the exec, not its command line.
mc() { docker exec -e B2_KEY_ID -e B2_APPLICATION_KEY "$MINIO" sh -c "mc --quiet $1" >/dev/null || fail "mc $1"; }
mc "mb local/$B2_BUCKET_PHOTOS"
mc "mb local/$OTHER_BUCKET"
printf '%s' '{"Version": "2012-10-17", "Statement": [
  {"Effect": "Allow", "Action": ["s3:ListBucket", "s3:GetBucketLocation"], "Resource": ["arn:aws:s3:::BUCKET"]},
  {"Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"], "Resource": ["arn:aws:s3:::BUCKET/*"]}]}' |
  sed "s/BUCKET/$B2_BUCKET_PHOTOS/g" | docker exec -i "$MINIO" sh -c 'cat > /tmp/photos-only.json'
mc "admin policy create local photos-only /tmp/photos-only.json"
# shellcheck disable=SC2016 # expanded by the shell of the container
mc 'admin user add local "$B2_KEY_ID" "$B2_APPLICATION_KEY"'
# shellcheck disable=SC2016
mc 'admin policy attach local photos-only --user "$B2_KEY_ID"'

step "env file"
mkdir -p "$DEPLOY_DIR"
(umask 077 && bash "$ROOT/infra/staging/make-env.sh" >"$DEPLOY_DIR/.env")
[ "$(stat -c %a "$DEPLOY_DIR/.env")" = 600 ] || fail "env file is not 600"
if (unset JWT_SECRET && bash "$ROOT/infra/staging/make-env.sh" >/dev/null 2>"$WORK/err"); then
  fail "make-env.sh accepted a missing JWT_SECRET"
fi
grep -q "JWT_SECRET is not set" "$WORK/err" || fail "make-env.sh does not name the missing variable"
if SENTRY_DSN_API="not-a-dsn-$(rnd)" bash "$ROOT/infra/staging/make-env.sh" >/dev/null 2>"$WORK/err"; then
  fail "make-env.sh accepted a malformed SENTRY_DSN_API"
fi
grep -q "SENTRY_DSN_API must be a Sentry DSN" "$WORK/err" || fail "make-env.sh does not explain the bad DSN"
grep -q "not-a-dsn" "$WORK/err" && fail "make-env.sh printed the DSN value"
# Copies of phone database keys (ADR-0042): required, 32 bytes in base64, value never printed.
if (unset DB_KEY_SECRET && bash "$ROOT/infra/staging/make-env.sh" >/dev/null 2>"$WORK/err"); then
  fail "make-env.sh accepted a missing DB_KEY_SECRET"
fi
grep -q "DB_KEY_SECRET is not set" "$WORK/err" || fail "make-env.sh does not name the missing DB_KEY_SECRET"
short_key="$(head -c 16 /dev/urandom | base64)"
if DB_KEY_SECRET="$short_key" bash "$ROOT/infra/staging/make-env.sh" >/dev/null 2>"$WORK/err"; then
  fail "make-env.sh accepted a 16-byte DB_KEY_SECRET"
fi
grep -q "DB_KEY_SECRET must be 32 bytes" "$WORK/err" || fail "make-env.sh does not explain the bad DB_KEY_SECRET"
grep -qF "$short_key" "$WORK/err" && fail "make-env.sh printed the DB_KEY_SECRET value"
# Keys of the webhook secrets of orders (ADR-0134 п. 2): optional, 32 bytes in base64, never printed.
grep -qx "CONNECTOR_SECRET_KEY=''" "$DEPLOY_DIR/.env" || fail "env file: connector key not empty when unset"
if CONNECTOR_SECRET_KEY="$short_key" bash "$ROOT/infra/staging/make-env.sh" >/dev/null 2>"$WORK/err"; then
  fail "make-env.sh accepted a 16-byte CONNECTOR_SECRET_KEY"
fi
grep -q "CONNECTOR_SECRET_KEY must be 32 bytes" "$WORK/err" ||
  fail "make-env.sh does not explain the bad CONNECTOR_SECRET_KEY"
grep -qF "$short_key" "$WORK/err" && fail "make-env.sh printed the CONNECTOR_SECRET_KEY value"
if (unset CONNECTOR_SECRET_KEY && CONNECTOR_SECRET_KEY_PREVIOUS="$(head -c 32 /dev/urandom | base64)" \
  bash "$ROOT/infra/staging/make-env.sh" >/dev/null 2>"$WORK/err"); then
  fail "make-env.sh accepted CONNECTOR_SECRET_KEY_PREVIOUS without CONNECTOR_SECRET_KEY"
fi
grep -q "CONNECTOR_SECRET_KEY_PREVIOUS is set without CONNECTOR_SECRET_KEY" "$WORK/err" ||
  fail "make-env.sh does not explain the lone previous connector key"
# Photo storage (task 1.13): every B2 variable is required, its format checked, values never printed.
for name in B2_KEY_ID B2_APPLICATION_KEY B2_BUCKET_PHOTOS B2_S3_ENDPOINT B2_REGION; do
  if (unset "$name" && bash "$ROOT/infra/staging/make-env.sh" >/dev/null 2>"$WORK/err"); then
    fail "make-env.sh accepted a missing $name"
  fi
  grep -q "$name is not set" "$WORK/err" || fail "make-env.sh does not name the missing $name"
done
# Push (ADR-0117 п. 8): the FCM key is optional, checked and written on one line; never printed.
grep -qx "FCM_SERVICE_ACCOUNT_JSON=''" "$DEPLOY_DIR/.env" || fail "env file: FCM key not empty when unset"
fcm_secret="fcm-$(rnd)"
fcm_json="$(printf '{\n  "project_id": "octosfa-staging",\n  "client_email": "push@x.iam.gserviceaccount.com",\n  "private_key": "%s\\n"\n}' "$fcm_secret")"
FCM_SERVICE_ACCOUNT_JSON="$fcm_json" bash "$ROOT/infra/staging/make-env.sh" >"$WORK/fcm.env" ||
  fail "make-env.sh refused a service account JSON"
grep -q "^FCM_SERVICE_ACCOUNT_JSON='{\"project_id\":\"octosfa-staging\",.*$fcm_secret\\\\n\"}'\$" "$WORK/fcm.env" ||
  fail "make-env.sh did not write the FCM key on one line"
if FCM_SERVICE_ACCOUNT_JSON="{\"private_key\": \"$fcm_secret\"}" bash "$ROOT/infra/staging/make-env.sh" \
  >/dev/null 2>"$WORK/err"; then
  fail "make-env.sh accepted an FCM key without project_id"
fi
grep -q "FCM_SERVICE_ACCOUNT_JSON must be the JSON key" "$WORK/err" || fail "make-env.sh does not explain the bad FCM key"
grep -qF "$fcm_secret" "$WORK/err" && fail "make-env.sh printed the FCM key"
# The help assistant (ADR-0122): the Claude key and its settings are optional; empty when unset.
for name in ANTHROPIC_API_KEY ASSISTANT_MODEL ASSISTANT_USER_DAILY_LIMIT ASSISTANT_CLIENT_MONTHLY_LIMIT; do
  grep -qx "$name=''" "$DEPLOY_DIR/.env" || fail "env file: $name not empty when unset"
done
claude_key="sk-ant-api03-$(rnd)_$(rnd)"
ANTHROPIC_API_KEY="$claude_key" ASSISTANT_MODEL=claude-haiku-5-5 ASSISTANT_USER_DAILY_LIMIT=20 \
  bash "$ROOT/infra/staging/make-env.sh" >"$WORK/claude.env" || fail "make-env.sh refused a Claude key"
grep -qx "ANTHROPIC_API_KEY='$claude_key'" "$WORK/claude.env" || fail "make-env.sh did not write the Claude key"
grep -qx "ASSISTANT_MODEL='claude-haiku-5-5'" "$WORK/claude.env" || fail "make-env.sh did not write ASSISTANT_MODEL"
grep -qx "ASSISTANT_USER_DAILY_LIMIT='20'" "$WORK/claude.env" || fail "make-env.sh did not write the limit"
# bad_env <expected message> [-u NAME] VAR=value…: refused, explained, the values not printed.
bad_env() {
  local message="$1" arg
  shift
  if env "$@" bash "$ROOT/infra/staging/make-env.sh" >/dev/null 2>"$WORK/err"; then
    fail "make-env.sh accepted $*"
  fi
  grep -qF "$message" "$WORK/err" || fail "make-env.sh does not say '$message' for $*"
  for arg in "$@"; do
    [[ "$arg" == *=* ]] || continue
    if grep -qF -- "${arg#*=}" "$WORK/err"; then fail "make-env.sh printed the value of ${arg%%=*}"; fi
  done
}
bad_env "B2_S3_ENDPOINT must be an endpoint like https://" -u S3_FORCE_PATH_STYLE \
  B2_S3_ENDPOINT="http://plain-$(rnd).test"
bad_env "B2_S3_ENDPOINT must be an endpoint like https://" B2_S3_ENDPOINT="https://s3.host-$(rnd).test/bucket"
bad_env "B2_REGION does not match the region in B2_S3_ENDPOINT" -u S3_FORCE_PATH_STYLE \
  B2_S3_ENDPOINT=https://s3.eu-central-003.backblazeb2.com B2_REGION=us-west-004
bad_env "B2_REGION must be a region like eu-central-003" B2_REGION="Region$(rnd)"
bad_env "B2_BUCKET_PHOTOS must be a bucket name" B2_BUCKET_PHOTOS="Bucket_$(rnd)"
bad_env "S3_FORCE_PATH_STYLE must be true or false" S3_FORCE_PATH_STYLE="yes$(rnd)"
bad_env "MIN_APP_VERSION must be a version like 1.4.0" MIN_APP_VERSION="v1.$(rnd)"
bad_env "ANTHROPIC_API_KEY must be an API key" ANTHROPIC_API_KEY="sk-$(rnd)'quote"
bad_env "ASSISTANT_MODEL must be a model id" ASSISTANT_MODEL="Claude $(rnd)"
bad_env "ASSISTANT_CLIENT_MONTHLY_LIMIT must be a whole number from 1" ASSISTANT_CLIENT_MONTHLY_LIMIT=0
# The minimum app version (ADR-0044) is optional: empty when the Environment has none.
# Piped greps in this file drop -q: with pipefail its early exit can SIGPIPE the writer and fail the pipe.
env -u MIN_APP_VERSION bash "$ROOT/infra/staging/make-env.sh" | grep -x "MIN_APP_VERSION=''" >/dev/null ||
  fail "make-env.sh does not write an empty MIN_APP_VERSION"
MIN_APP_VERSION=1.4.0+12 bash "$ROOT/infra/staging/make-env.sh" | grep -x "MIN_APP_VERSION='1.4.0+12'" >/dev/null ||
  fail "make-env.sh does not write MIN_APP_VERSION"
# B2 as staging has it: no S3_FORCE_PATH_STYLE in the Environment -> false; HTTPS endpoint; only S3_*.
env -u S3_FORCE_PATH_STYLE B2_S3_ENDPOINT=https://s3.eu-central-003.backblazeb2.com B2_REGION=eu-central-003 \
  bash "$ROOT/infra/staging/make-env.sh" >"$WORK/b2.env" || fail "make-env.sh refused B2 settings"
grep -qx "S3_FORCE_PATH_STYLE='false'" "$WORK/b2.env" || fail "S3_FORCE_PATH_STYLE is not false by default"
grep -qx "S3_ENDPOINT='https://s3.eu-central-003.backblazeb2.com'" "$WORK/b2.env" || fail "S3_ENDPOINT is not the B2 endpoint"
grep -qx "S3_SECRET_ACCESS_KEY='$B2_APPLICATION_KEY'" "$WORK/b2.env" || fail "S3_SECRET_ACCESS_KEY is not the B2 key"
if grep -q '^B2_' "$WORK/b2.env"; then fail "make-env.sh wrote B2_* names (the API reads S3_*)"; fi
rm -f "$WORK/b2.env"

# Broken releases: API that never becomes healthy; migration that fails.
docker build -q -t octosfa-api:broken-health - >/dev/null <<EOF
FROM $API_SRC
CMD ["node", "-e", "setTimeout(() => process.exit(1), 1000)"]
EOF
docker build -q -t octosfa-api:broken-migration - >/dev/null <<EOF
FROM $API_SRC
USER root
RUN echo 'throw new Error("broken migration")' > packages/db/scripts/migrate.ts
USER node
EOF
images+=(octosfa-api:broken-health octosfa-api:broken-migration)
tag good "$API_SRC" "$ADMIN_SRC"
docker tag "$ADMIN_SRC" octosfa-admin:broken-health
docker tag "$ADMIN_SRC" octosfa-admin:broken-migration
images+=(octosfa-admin:broken-health octosfa-admin:broken-migration)
# A release that starts fine but fails the S0-S4 checks once rolled out: API published on 0.0.0.0.
tag bad-port "$API_SRC" "$ADMIN_SRC"
for r in good broken-health broken-migration bad-port; do upload "$r"; done
# shellcheck disable=SC2016 # the literal ${API_LOCAL_PORT} of compose.yaml
sed -i 's/"127.0.0.1:${API_LOCAL_PORT/"0.0.0.0:${API_LOCAL_PORT/' "$DEPLOY_DIR/releases/bad-port/compose.yaml"
grep -qF '"0.0.0.0:$' "$DEPLOY_DIR/releases/bad-port/compose.yaml" || fail "bad-port release not prepared"

step "#38: the admin image serves no source maps (they go to Sentry only)"
maps="$(docker run --rm --entrypoint find "$ADMIN_SRC" /usr/share/nginx/html -name '*.map')" ||
  fail "cannot list the files of the admin image"
[ -z "$maps" ] || fail "source maps in the admin image: $maps"

step "S0-S1: first deploy (migrations, API, admin, first Platform admin)"
deploy good up || fail "deploy of a good release failed"
api_ok || fail "API health is not 200 after deploy"
page="$(curl -fsS "http://127.0.0.1:$ADMIN_PORT/login")" || fail "admin does not answer"
grep -q '<div id="root">' <<<"$page" || fail "admin does not serve the app"
grep -q "first Platform admin created" "$LOG" || fail "first Platform admin was not created"
code="$(curl -s -o /dev/null -w '%{http_code}' -H 'content-type: application/json' \
  --data "{\"email\":\"$PLATFORM_ADMIN_EMAIL\",\"password\":\"$PLATFORM_ADMIN_PASSWORD\"}" \
  "http://127.0.0.1:$API_PORT/api/admin/v1/auth/login")"
[ "$code" = 200 ] || fail "Platform admin cannot sign in (HTTP $code)"
cors="$(curl -s -o /dev/null -D - -X OPTIONS -H "Origin: $ADMIN_ORIGIN" \
  -H 'Access-Control-Request-Method: POST' "http://127.0.0.1:$API_PORT/api/admin/v1/auth/login")"
grep -qi "access-control-allow-origin: $ADMIN_ORIGIN" <<<"$cors" || fail "API does not allow CORS from ADMIN_ORIGIN"
# S0-E1: the API reports to Sentry as staging, with the release of its image (task 0.11).
sentry="$(docker exec "$PROJECT-api-1" node -e \
  'const e = process.env; console.log(Boolean(e.SENTRY_DSN), e.SENTRY_ENVIRONMENT, e.SENTRY_RELEASE ?? "")')"
release="$(docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$API_SRC" |
  sed -n 's/^SENTRY_RELEASE=//p')"
[ "$sentry" = "true staging $release" ] || fail "API Sentry settings: got '$sentry'"
# Photo storage (task 1.13): checked on the deploy, configured in the API, not reported missing.
grep -q "photo storage: bucket $B2_BUCKET_PHOTOS is reachable" "$LOG" || fail "the deploy did not check the photo bucket"
storage="$(docker exec "$PROJECT-api-1" node -e 'const e = process.env;
  console.log(e.S3_ENDPOINT, e.S3_REGION, e.S3_BUCKET_PHOTOS, e.S3_FORCE_PATH_STYLE,
    e.S3_ACCESS_KEY_ID === process.argv[1], Boolean(e.S3_SECRET_ACCESS_KEY))' "$B2_KEY_ID")"
[ "$storage" = "$B2_S3_ENDPOINT $B2_REGION $B2_BUCKET_PHOTOS true true true" ] ||
  fail "API photo storage settings: got '$storage'"
if docker logs "$PROJECT-api-1" 2>&1 | grep "photo storage is not configured" >/dev/null; then
  fail "API says the photo storage is not configured"
fi

step "worker: healthy, as sfa_app, Sentry as staging; a committed event reaches the marts"
[ "$(docker inspect -f '{{.State.Health.Status}}' "$PROJECT-valkey-1")" = healthy ] || fail "valkey is not healthy"
[ -z "$(docker port "$PROJECT-valkey-1")" ] || fail "valkey publishes a port"
# A restart over its own data (a reboot of the server): the entrypoint must get through appendonlydir.
docker restart "$PROJECT-valkey-1" >/dev/null
for _ in $(seq 1 30); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$PROJECT-valkey-1")" = healthy ] && break
  sleep 2
done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$PROJECT-valkey-1")" = healthy ] ||
  fail "valkey is not healthy after a restart: $(docker logs --tail 3 "$PROJECT-valkey-1" 2>&1)"
[ "$(running_worker)" = octosfa-api:good ] || fail "worker of the release is not running"
[ "$(docker inspect -f '{{.State.Health.Status}}' "$PROJECT-worker-1")" = healthy ] || fail "worker is not healthy"
sentry="$(docker exec "$PROJECT-worker-1" node -e \
  'const e = process.env; console.log(Boolean(e.SENTRY_DSN), e.SENTRY_ENVIRONMENT, e.SENTRY_RELEASE ?? "")')"
[ "$sentry" = "true staging $release" ] || fail "worker Sentry settings: got '$sentry'"
# Thumbnails (task 5.6, ADR-0067 п. 6): Valkey of the project and the photo bucket of the API.
thumbs="$(docker exec "$PROJECT-worker-1" node -e 'const e = process.env;
  console.log(e.REDIS_URL, e.S3_BUCKET_PHOTOS, e.S3_ACCESS_KEY_ID === process.argv[1], Boolean(e.S3_SECRET_ACCESS_KEY))' "$B2_KEY_ID")"
[ "$thumbs" = "redis://valkey:6379 $B2_BUCKET_PHOTOS true true" ] || fail "worker thumbnail settings: got '$thumbs'"
# No grep -q: with pipefail its early exit would fail the pipe and hide a match.
if docker logs "$PROJECT-worker-1" 2>&1 | grep "no thumbnails" >/dev/null; then
  fail "worker says thumbnails are off"
fi
tenant=0e000000-0000-4000-8000-000000000001
project=0e000000-0000-4000-8000-000000000002
psql_su "INSERT INTO tenant (id, name) VALUES ('$tenant', 'Staging test');
  INSERT INTO project (id, tenant_id, name, timezone) VALUES ('$project', '$tenant', 'Staging test', 'Europe/Warsaw');
  INSERT INTO outlet (tenant_id, project_id, external_code, name, timezone)
    VALUES ('$tenant', '$project', 'O1', 'Shop', 'Europe/Warsaw');
  INSERT INTO rpt_outbox (tenant_id, project_id, kind) VALUES ('$tenant', '$project', 'outlet_changed');" ||
  fail "cannot write test rows"
for i in $(seq 1 30); do
  [ "$(psql_su "SELECT count(*) FROM rpt.dim_outlet WHERE project_id = '$project'")" = 1 ] &&
    [ "$(psql_su "SELECT count(*) FROM rpt_outbox")" = 0 ] && break
  [ "$i" -lt 30 ] || fail "the worker did not apply the event within 30 s"
  sleep 1
done

step "S0-S4: verify (127.0.0.1 ports, API roles, env file)"
deploy good verify || fail "verify failed"

step "deploy.sh typed on the server: the deploy dir and the project come from where the script lies (ADR-0144)"
env -u DEPLOY_DIR -u COMPOSE_PROJECT bash "$DEPLOY_DIR/releases/good/deploy.sh" verify >>"$LOG" 2>&1 ||
  fail "verify without DEPLOY_DIR and COMPOSE_PROJECT failed"

step "nginx template: staging host names fill in, nothing left over"
# shellcheck disable=SC2016 # the literal ${ADMIN_HOST} of the template
sed 's/${ADMIN_HOST}/staging.sfa.octomatica.io/g; s/${API_HOST}/api.staging.sfa.octomatica.io/g' \
  "$ROOT/infra/staging/nginx/octosfa.conf" | grep -v '^#' >"$WORK/nginx.conf"
grep -qx '    server_name staging.sfa.octomatica.io;' "$WORK/nginx.conf" || fail "nginx: admin server_name"
grep -qx '    server_name api.staging.sfa.octomatica.io;' "$WORK/nginx.conf" || fail "nginx: API server_name"
grep -qF '/etc/letsencrypt/live/staging.sfa.octomatica.io/fullchain.pem' "$WORK/nginx.conf" || fail "nginx: certificate path"
if grep -E '\$\{(ADMIN|API)_HOST\}' "$WORK/nginx.conf" >/dev/null; then fail "nginx: a host name is left unfilled"; fi

step "S0-S4: verify catches a port outside 127.0.0.1 and a role with BYPASSRLS"
# It also carries the photo storage key (only the API and the worker may have it), DB_KEY_SECRET,
# the Claude key (only the API), a connector secret key (the API and the worker) and the key of the
# database backups (no container, ADR-0144).
docker run -d --rm --name "$PROJECT-stray" --label "com.docker.compose.project=$PROJECT" \
  --label com.docker.compose.service=stray -e S3_SECRET_ACCESS_KEY=stray -e DB_KEY_SECRET=stray \
  -e ANTHROPIC_API_KEY=stray -e CONNECTOR_SECRET_KEY=stray -e BACKUP_APPLICATION_KEY=stray \
  -p "0.0.0.0:$STRAY_PORT:8080" "$ADMIN_SRC" >/dev/null
if deploy good verify; then fail "verify missed a port on 0.0.0.0"; fi
grep -q "publishes 0.0.0.0:$STRAY_PORT" "$LOG" || fail "verify does not name the published port"
grep -q "stray container has the photo storage key" "$LOG" || fail "verify missed the photo key outside the API"
grep -q "stray container has DB_KEY_SECRET" "$LOG" || fail "verify missed DB_KEY_SECRET outside the API"
grep -q "stray container has ANTHROPIC_API_KEY" "$LOG" || fail "verify missed ANTHROPIC_API_KEY outside the API"
grep -q "stray container has a connector secret key" "$LOG" ||
  fail "verify missed a connector secret key outside the API and the worker"
grep -q "stray container has the backup key" "$LOG" || fail "verify missed the backup key in a container"
docker rm -f "$PROJECT-stray" >/dev/null
pg() { docker exec "$PROJECT-postgres-1" psql -q -U postgres -d sfa -c "$1"; }
pg "ALTER ROLE sfa_app BYPASSRLS"
if deploy good verify; then fail "verify missed sfa_app with BYPASSRLS"; fi
grep -q "are not plain login roles" "$LOG" || fail "verify does not explain the role problem"
pg "ALTER ROLE sfa_app NOBYPASSRLS"
deploy good verify || fail "verify fails after the role is restored"

step "release without the photo storage check (before task 1.13) still deploys: a rollback target"
upload no-storage-check
tag no-storage-check "$API_SRC" "$ADMIN_SRC"
# Before task 1.13 there was no worker either (task 5.2): its worker must not keep running.
sed -i -e '/^  storage-check:/,/^$/d' -e '/^  worker:/,/^$/d' "$DEPLOY_DIR/releases/no-storage-check/compose.yaml"
if grep -qE '^  (storage-check|worker):' "$DEPLOY_DIR/releases/no-storage-check/compose.yaml"; then
  fail "no-storage-check release not prepared"
fi
deploy no-storage-check up || fail "deploy of a release without the storage check failed"
grep -q "photo storage: release no-storage-check has none, not checked" "$LOG" || fail "no skip message for an old release"
[ -z "$(running_worker)" ] || fail "worker of a newer release still runs after a deploy of a release without it"

step "repeat deploy is idempotent"
deploy good up || fail "second deploy of the same release failed"
grep -q "first Platform admin already exists" "$LOG" || fail "second deploy did not keep the Platform admin"
[ "$(running_worker)" = octosfa-api:good ] || fail "worker is not back with the release that has it"
good_api="$(running_api)"

step "S0-S3: new API never becomes healthy -> running API untouched"
if deploy broken-health up; then fail "deploy of an unhealthy API succeeded"; fi
grep -q "release broken-health does not start; API and admin of good keep running" "$LOG" ||
  fail "no message about the release that does not start"
[ "$(running_api)" = "$good_api" ] || fail "API container changed although the new API never started"
api_ok || fail "API is down after a failed deploy"
[ "$(docker ps -a --filter "name=$PROJECT-api-precheck" -q)" = "" ] || fail "precheck container left behind"

step "S0-S3: rolled out release fails the S0-S4 checks -> rollback"
if deploy bad-port up; then fail "deploy of a release publishing 0.0.0.0 succeeded"; fi
grep -q "good is running again" "$LOG" || fail "no rollback to the previous release"
api_ok || fail "API is down after a rollback"
[[ "$(running_api)" == *" octosfa-api:good" ]] || fail "running API is not the previous release"
[ "$(cat "$DEPLOY_DIR/current")" = good ] || fail "current release changed after a failed rollout"
deploy good verify || fail "verify fails after the rollback"

step "S0-S3: worker of a release has a secret it must not have -> rollback"
upload bad-worker
tag bad-worker "$API_SRC" "$ADMIN_SRC"
# shellcheck disable=SC2016 # the literal ${JWT_SECRET of compose.yaml
sed -i '/^  worker:/,/^$/ s/^      HEALTH_PORT: "3001"$/      HEALTH_PORT: "3001"\n      JWT_SECRET: ${JWT_SECRET:?is not set}/' \
  "$DEPLOY_DIR/releases/bad-worker/compose.yaml"
# The API has it as well: two of them.
[ "$(grep -c '^      JWT_SECRET: ' "$DEPLOY_DIR/releases/bad-worker/compose.yaml")" = 2 ] ||
  fail "bad-worker release not prepared"
if deploy bad-worker up; then fail "deploy of a worker with JWT_SECRET succeeded"; fi
grep -q "verify: worker container has JWT_SECRET" "$LOG" || fail "verify missed JWT_SECRET in the worker"
grep -q "good is running again" "$LOG" || fail "no rollback after the worker check"
[ "$(running_worker)" = octosfa-api:good ] || fail "worker is not the previous release after the rollback"

good_api="$(running_api)"
step "S0-S3: failed migration -> API untouched"
if deploy broken-migration up; then fail "deploy with a failing migration succeeded"; fi
grep -q "migrations failed; API and admin of good keep running" "$LOG" || fail "no migration failure message"
[ "$(running_api)" = "$good_api" ] || fail "API container changed after a failed migration"
api_ok || fail "API is down after a failed migration"

step "missing variable: refused before anything starts, named without values"
cp "$DEPLOY_DIR/.env" "$WORK/env.bak"
grep -v '^JWT_SECRET=' "$WORK/env.bak" >"$DEPLOY_DIR/.env"
if deploy good up; then fail "deploy without JWT_SECRET succeeded"; fi
grep -q "JWT_SECRET" "$LOG" || fail "missing JWT_SECRET is not named"
[ "$(running_api)" = "$good_api" ] || fail "API changed after a refused deploy"
cp "$WORK/env.bak" "$DEPLOY_DIR/.env"

step "photo storage key missing in the env file: refused, named, API untouched"
grep -v '^S3_SECRET_ACCESS_KEY=' "$WORK/env.bak" >"$DEPLOY_DIR/.env"
# Own log: the step with JWT_SECRET above already wrote the same message to $LOG.
: >"$LOG.case"
if LOG="$LOG.case" deploy good up; then fail "deploy without S3_SECRET_ACCESS_KEY succeeded"; fi
cat "$LOG.case" >>"$LOG"
grep -q "S3_SECRET_ACCESS_KEY" "$LOG.case" || fail "missing S3_SECRET_ACCESS_KEY is not named"
grep -q "env file has no value for a variable of release good (named above); nothing was changed" "$LOG.case" ||
  fail "no message that the env file misses a variable"
[ "$(running_api)" = "$good_api" ] || fail "API changed after a refused deploy"

step "photo bucket not reachable: deploy stops before any change, running release untouched"
refused_by_storage "no access" B2_APPLICATION_KEY="wrong-$(rnd)"
# The key is limited to the photo bucket, as the B2 key of staging: another bucket is refused.
refused_by_storage "no access" B2_BUCKET_PHOTOS="$OTHER_BUCKET"
# A bucket that does not exist, with a key that could see it (MinIO root).
refused_by_storage "no such bucket" B2_KEY_ID=root B2_APPLICATION_KEY="$MINIO_ROOT_PASSWORD" \
  B2_BUCKET_PHOTOS="missing-$(rnd | tr -dc 'a-z0-9')x"
refused_by_storage "no network" B2_S3_ENDPOINT=http://no-such-host.invalid:9000
cp "$WORK/env.bak" "$DEPLOY_DIR/.env"
deploy good verify || fail "verify fails after the storage checks"

step "env file with mode 644 is refused"
chmod 644 "$DEPLOY_DIR/.env"
if deploy good up; then fail "deploy with a world-readable env file succeeded"; fi
grep -q "has mode 644, expected 600" "$LOG" || fail "no message about the env file mode"
chmod 600 "$DEPLOY_DIR/.env"

step "API container without a required variable exits with the names, not the values"
out="$(docker run --rm -e DATABASE_URL_APP="postgres://sfa_app:$(jq -rn --arg v "$SFA_APP_DB_PASSWORD" '$v|@uri')@x/sfa" \
  -e JWT_SECRET=short "$API_SRC" 2>&1 || true)"
grep -q "DATABASE_URL_PLATFORM is not set" <<<"$out" || fail "API does not name the missing variable"
grep -q "JWT_SECRET must be at least 32 characters" <<<"$out" || fail "API does not explain the bad variable"
cat >>"$LOG" <<<"$out"

step "no secret values in the deploy log and in the API and worker logs"
docker logs "$PROJECT-api-1" >>"$LOG" 2>&1
docker logs "$PROJECT-worker-1" >>"$LOG" 2>&1
bash "$ROOT/infra/staging/scan-log.sh" "$LOG" "${SECRET_NAMES[@]}" || fail "secret values in the deploy log"
# The scanner itself catches a leak.
printf 'leak %s\n' "$JWT_SECRET" >"$WORK/leak.log"
if bash "$ROOT/infra/staging/scan-log.sh" "$WORK/leak.log" JWT_SECRET 2>/dev/null; then
  fail "scan-log.sh missed a secret"
fi

echo "STAGING TEST OK"
