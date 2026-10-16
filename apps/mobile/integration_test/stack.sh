#!/usr/bin/env bash
# The API of the mobile integration tests (task 0.8): Postgres and the API image in containers,
# migrated and seeded with a project «Demo Merch», its field worker and its observer.
#
#   integration_test/stack.sh up [api-image]   # no image: built from the working tree
#   integration_test/stack.sh down
#
# `up` publishes the API on 127.0.0.1:$MOBILE_IT_API_PORT (default 3200) and writes
# integration_test/stack.json for `--dart-define-from-file`. An Android emulator reaches it after
# `adb reverse tcp:3200 tcp:3200`; the iOS simulator shares the host's localhost.
# Every value here is test-only, for throwaway containers.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
name=sfa-mobile-it
port="${MOBILE_IT_API_PORT:-3200}"
owner_password=it-owner-password
role_password=it-role-password
user_password=it-only-password
tenant=0e000000-0000-4000-8000-000000000011
project=0e000000-0000-4000-8000-000000000012
field_email=field@it.test
observer_email=observer@it.test

down() {
  docker rm -f "$name-api" "$name-db" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}

wait_for() {
  local what="$1"
  shift
  for _ in $(seq 1 60); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "$what did not become ready" >&2
  return 1
}

up() {
  local image="${1:-}"
  if [ -z "$image" ]; then
    image=octosfa-api:mobile-it
    docker build -q -f "$root/apps/api/Dockerfile" -t "$image" "$root" >/dev/null
  fi
  down
  docker network create "$name" >/dev/null
  # Same Postgres as infra/compose.yaml and the admin e2e.
  docker run -d --name "$name-db" --network "$name" --network-alias postgres \
    -e POSTGRES_PASSWORD=postgres postgres:16.10-alpine >/dev/null
  wait_for Postgres docker exec "$name-db" pg_isready -U postgres
  # pg_isready can pass during the init restart of the image: retry the first statement.
  wait_for "Postgres init" docker exec "$name-db" psql -U postgres -c 'SELECT 1'

  # Schema owner as in environments (ADR-0007): no superuser, BYPASSRLS.
  docker exec -i "$name-db" psql -q -U postgres -v ON_ERROR_STOP=1 <<SQL
CREATE ROLE sfa_owner LOGIN NOSUPERUSER BYPASSRLS CREATEROLE NOCREATEDB PASSWORD '$owner_password';
CREATE DATABASE sfa OWNER sfa_owner;
SQL
  local in_network="@postgres:5432/sfa"
  docker run --rm --network "$name" \
    -e "DATABASE_URL=postgres://sfa_owner:$owner_password$in_network" \
    -e "SFA_APP_DB_PASSWORD=$role_password" -e "SFA_PLATFORM_DB_PASSWORD=$role_password" \
    "$image" node packages/db/scripts/migrate.ts >/dev/null

  docker exec -i "$name-db" psql -q -U sfa_owner -d sfa -v ON_ERROR_STOP=1 <<SQL
INSERT INTO tenant (id, name) VALUES ('$tenant', 'Demo Client');
INSERT INTO project (id, tenant_id, name, timezone)
  VALUES ('$project', '$tenant', 'Demo Merch', 'Europe/Warsaw');
INSERT INTO "user" (email, name) VALUES ('$field_email', 'Field Worker'), ('$observer_email', 'Observer');
INSERT INTO project_membership (tenant_id, project_id, user_id, role)
  SELECT '$tenant', '$project', id, 'field_worker' FROM "user" WHERE email = '$field_email';
INSERT INTO project_membership (tenant_id, project_id, user_id, role)
  SELECT '$tenant', '$project', id, 'observer' FROM "user" WHERE email = '$observer_email';
SQL
  for email in "$field_email" "$observer_email"; do
    docker run --rm --network "$name" \
      -e "DATABASE_URL_PLATFORM=postgres://sfa_platform:$role_password$in_network" \
      -e "NEW_PASSWORD=$user_password" \
      "$image" node apps/api/scripts/reset-password.ts "$email" >/dev/null
  done

  docker run -d --name "$name-api" --network "$name" -p "127.0.0.1:$port:3000" \
    -e "DATABASE_URL_APP=postgres://sfa_app:$role_password$in_network" \
    -e "DATABASE_URL_PLATFORM=postgres://sfa_platform:$role_password$in_network" \
    -e "JWT_SECRET=it-only-jwt-secret-0123456789abcdef" \
    -e "ADMIN_ORIGIN=http://localhost:4173" \
    -e "LOGIN_LIMIT_PER_EMAIL=50" -e "LOGIN_LIMIT_PER_IP=500" \
    "$image" >/dev/null
  wait_for API curl -fsS "http://127.0.0.1:$port/health"

  cat >"$here/stack.json" <<JSON
{
  "API_BASE_URL": "http://localhost:$port",
  "E2E_FIELD_EMAIL": "$field_email",
  "E2E_OBSERVER_EMAIL": "$observer_email",
  "E2E_PASSWORD": "$user_password",
  "E2E_PROJECT_NAME": "Demo Merch"
}
JSON
  echo "API on http://127.0.0.1:$port; defines in integration_test/stack.json"
}

case "${1:-}" in
  up) up "${2:-}" ;;
  down) down ;;
  *)
    echo "usage: $0 up [api-image] | down" >&2
    exit 2
    ;;
esac
