#!/usr/bin/env bash
# Integration test of the staging deploy (task 0.9) against the local Docker, as CI runs it:
# make-env.sh → env file 600 → deploy.sh up / verify, then the failure cases of S0-S3.
# Usage (repository root): infra/staging/test.sh <api-image> <admin-image>
# The admin image must be built with VITE_API_BASE_URL; its value does not matter here.
# Leaves nothing behind: own compose project, temporary dir, own image tags.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
API_SRC="${1:?api image required}"
ADMIN_SRC="${2:?admin image required}"

PROJECT="octosfa-staging-test"
WORK="$(mktemp -d)"
DEPLOY_DIR="$WORK/deploy"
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
PLATFORM_ADMIN_EMAIL="admin-$(rnd | tr '[:upper:]' '[:lower:]')@staging.test"
PLATFORM_ADMIN_PASSWORD="admin-$(rnd)"
# Nothing listens on port 9: an event the API might send fails fast and goes nowhere.
SENTRY_DSN_API="https://$(rnd)@127.0.0.1:9/1"
export POSTGRES_PASSWORD SFA_OWNER_DB_PASSWORD SFA_APP_DB_PASSWORD SFA_PLATFORM_DB_PASSWORD JWT_SECRET \
  PLATFORM_ADMIN_EMAIL PLATFORM_ADMIN_PASSWORD SENTRY_DSN_API
export API_LOCAL_PORT="$API_PORT" ADMIN_LOCAL_PORT="$ADMIN_PORT"
export ADMIN_ORIGIN="http://127.0.0.1:$ADMIN_PORT"
SECRET_NAMES=(POSTGRES_PASSWORD SFA_OWNER_DB_PASSWORD SFA_APP_DB_PASSWORD SFA_PLATFORM_DB_PASSWORD
  JWT_SECRET PLATFORM_ADMIN_EMAIL PLATFORM_ADMIN_PASSWORD SENTRY_DSN_API)

images=()
cleanup() {
  if [ -d "$DEPLOY_DIR/releases/good" ]; then
    API_IMAGE=x ADMIN_IMAGE=x docker compose --project-name "$PROJECT" --env-file "$DEPLOY_DIR/.env" \
      -f "$DEPLOY_DIR/releases/good/compose.yaml" down -v --remove-orphans >/dev/null 2>&1 || true
  fi
  docker rm -f "$PROJECT-stray" "$PROJECT-api-precheck" >/dev/null 2>&1 || true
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
  for name in "${SECRET_NAMES[@]}" API_LOCAL_PORT ADMIN_LOCAL_PORT ADMIN_ORIGIN; do unset+=(-u "$name"); done
  env "${unset[@]}" bash "$DEPLOY_DIR/releases/$1/deploy.sh" "${@:2}" >>"$LOG" 2>&1
}
running_api() {
  docker ps --filter "label=com.docker.compose.project=$PROJECT" \
    --filter "label=com.docker.compose.service=api" --format '{{.ID}} {{.Image}}'
}
api_ok() { curl -fsS --max-time 5 -o /dev/null "http://127.0.0.1:$API_PORT/health"; }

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

step "S0-S4: verify (127.0.0.1 ports, API roles, env file)"
deploy good verify || fail "verify failed"

step "S0-S4: verify catches a port outside 127.0.0.1 and a role with BYPASSRLS"
docker run -d --rm --name "$PROJECT-stray" --label "com.docker.compose.project=$PROJECT" \
  -p "0.0.0.0:$STRAY_PORT:8080" "$ADMIN_SRC" >/dev/null
if deploy good verify; then fail "verify missed a port on 0.0.0.0"; fi
grep -q "publishes 0.0.0.0:$STRAY_PORT" "$LOG" || fail "verify does not name the published port"
docker rm -f "$PROJECT-stray" >/dev/null
pg() { docker exec "$PROJECT-postgres-1" psql -q -U postgres -d sfa -c "$1"; }
pg "ALTER ROLE sfa_app BYPASSRLS"
if deploy good verify; then fail "verify missed sfa_app with BYPASSRLS"; fi
grep -q "are not plain login roles" "$LOG" || fail "verify does not explain the role problem"
pg "ALTER ROLE sfa_app NOBYPASSRLS"
deploy good verify || fail "verify fails after the role is restored"

step "repeat deploy is idempotent"
deploy good up || fail "second deploy of the same release failed"
grep -q "first Platform admin already exists" "$LOG" || fail "second deploy did not keep the Platform admin"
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

step "no secret values in the deploy log"
bash "$ROOT/infra/staging/scan-log.sh" "$LOG" "${SECRET_NAMES[@]}" || fail "secret values in the deploy log"
# The scanner itself catches a leak.
printf 'leak %s\n' "$JWT_SECRET" >"$WORK/leak.log"
if bash "$ROOT/infra/staging/scan-log.sh" "$WORK/leak.log" JWT_SECRET 2>/dev/null; then
  fail "scan-log.sh missed a secret"
fi

echo "STAGING TEST OK"
