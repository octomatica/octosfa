#!/usr/bin/env bash
# The API of the mobile integration tests (tasks 0.8, 1.8, 1.9): Postgres, MinIO and the API image in
# containers, migrated and seeded with a project «Demo Merch», its field worker and its observer, an
# outlet assigned to the worker and a published visit config; a second field worker has an outlet
# by a plan rule for every day (task 3.7); a project admin reads what the server stored through the
# admin API (task 3.14); a supervisor leads the second worker (task 4.11).
#
#   integration_test/stack.sh up [api-image]   # no image: built from the working tree
#   integration_test/stack.sh down
#
# `up` publishes the API on 127.0.0.1:$MOBILE_IT_API_PORT (default 3200) and the photo storage on
# 127.0.0.1:$MOBILE_IT_S3_PORT (default 3201), and writes integration_test/stack.json for
# `--dart-define-from-file`. An Android emulator reaches both after `adb reverse` of each port; the
# iOS simulator shares the host's localhost. The API runs in the network namespace of MinIO: it signs
# upload links for http://localhost:<s3 port>, the address the device uses, and reaches MinIO there
# too (the host is part of the signature).
# Every value here is test-only, for throwaway containers.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
name=sfa-mobile-it
port="${MOBILE_IT_API_PORT:-3200}"
s3_port="${MOBILE_IT_S3_PORT:-3201}"
s3_user=it-minio
s3_password=it-minio-password
bucket=sfa-photos
outlet=0e000000-0000-4000-8000-000000000013
plan_outlet=0e000000-0000-4000-8000-000000000014
owner_password=it-owner-password
role_password=it-role-password
user_password=it-only-password
tenant=0e000000-0000-4000-8000-000000000011
project=0e000000-0000-4000-8000-000000000012
field_email=field@it.test
observer_email=observer@it.test
plan_email=plan@it.test
admin_email=admin@it.test
supervisor_email=supervisor@it.test
# Platform admin of the stand: the Maestro flow of S7-6 releases a version as it (maestro/scripts/release.js).
platform_email=platform@it.test

down() {
  docker rm -f "$name-api" "$name-s3" "$name-db" >/dev/null 2>&1 || true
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
INSERT INTO "user" (email, name)
  VALUES ('$field_email', 'Field Worker'), ('$observer_email', 'Observer'), ('$plan_email', 'Plan Worker'),
         ('$admin_email', 'Project Admin'), ('$supervisor_email', 'Supervisor');
INSERT INTO "user" (email, name, is_platform_admin) VALUES ('$platform_email', 'Platform Admin', true);
INSERT INTO project_membership (tenant_id, project_id, user_id, role)
  SELECT '$tenant', '$project', id, 'field_worker' FROM "user" WHERE email = '$field_email';
INSERT INTO project_membership (tenant_id, project_id, user_id, role)
  SELECT '$tenant', '$project', id, 'observer' FROM "user" WHERE email = '$observer_email';
INSERT INTO project_membership (tenant_id, project_id, user_id, role)
  SELECT '$tenant', '$project', id, 'field_worker' FROM "user" WHERE email = '$plan_email';
INSERT INTO project_membership (tenant_id, project_id, user_id, role)
  SELECT '$tenant', '$project', id, 'project_admin' FROM "user" WHERE email = '$admin_email';
INSERT INTO project_membership (tenant_id, project_id, user_id, role)
  SELECT '$tenant', '$project', id, 'supervisor' FROM "user" WHERE email = '$supervisor_email';
UPDATE project_membership SET supervisor_id = (SELECT id FROM "user" WHERE email = '$supervisor_email')
  WHERE user_id = (SELECT id FROM "user" WHERE email = '$plan_email');
SQL
  for email in "$field_email" "$observer_email" "$plan_email" "$admin_email" "$supervisor_email" \
    "$platform_email"; do
    docker run --rm --network "$name" \
      -e "DATABASE_URL_PLATFORM=postgres://sfa_platform:$role_password$in_network" \
      -e "NEW_PASSWORD=$user_password" \
      "$image" node apps/api/scripts/reset-password.ts "$email" >/dev/null
  done

  # Slice 1 (tasks 1.8, 1.9): an outlet assigned to the field worker and the published config of the
  # shared fixture (contracts/fixtures/configs/slice1_visit.json) as version 1, its templates
  # allowed outside the plan: the app starts a visit from the outlet list.
  # Task 2.11: version 1 also has the template `sku_visit` with a per_product block over the static
  # list `it_core` of two SKU (task 5.13: with the price `sku_price` at «on shelf»). Task 3.7:
  # and `plan_visit`, only for visits by the plan, named by the
  # plan rule of the second worker (every day since a week ago; the API expands it at start).
  local sku_template='{"key":"sku_visit","title":"SKU visit","allow_unplanned":true,"blocks":[{"key":"sku_shelf","title":"Shelf","repeat":{"mode":"per_product","product_list":"it_core"},"questions":[{"key":"sku_on_shelf","type":"boolean","label":"On shelf?"},{"key":"sku_price","type":"money","label":"Price","visible_if":{"q":"sku_on_shelf","op":"eq","value":true}}]}]}'
  # Task 5.16: `gallery_visit` with one photo question that takes the gallery, for the Maestro flow
  # of S2-9 (maestro/flows/05_gallery_photo.yaml).
  local gallery_template='{"key":"gallery_visit","title":"Gallery visit","allow_unplanned":true,"blocks":[{"key":"gallery_shelf","title":"Shelf","repeat":{"mode":"single"},"questions":[{"key":"shelf_gallery","type":"photo","label":"Shelf photo","required":true,"min_count":1,"max_count":1,"allow_gallery":true}]}]}'
  local plan_template='{"key":"plan_visit","title":"Plan visit","allow_unplanned":false,"blocks":[{"key":"plan_main","title":"Main","repeat":{"mode":"single"},"questions":[{"key":"plan_ok","type":"boolean","label":"All good?","required":true}]}]}'
  docker exec -i "$name-db" psql -q -U sfa_owner -d sfa -v ON_ERROR_STOP=1 \
    -v config="$(jq -c --argjson sku "$sku_template" --argjson plan "$plan_template" \
      --argjson gallery "$gallery_template" \
      '.templates |= map(. + {allow_unplanned: true}) + [$sku, $plan, $gallery]' \
      "$root/contracts/fixtures/configs/slice1_visit.json")" <<SQL
INSERT INTO outlet (id, tenant_id, project_id, external_code, name, city, latitude, longitude, timezone)
  VALUES ('$outlet', '$tenant', '$project', 'IT-1', 'Integration Shop', 'Warsaw', 52.23, 21.01, 'Europe/Warsaw');
INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id)
  SELECT '$tenant', '$project', id, '$outlet' FROM "user" WHERE email = '$field_email';
INSERT INTO outlet (id, tenant_id, project_id, external_code, name, city, latitude, longitude, timezone)
  VALUES ('$plan_outlet', '$tenant', '$project', 'IT-2', 'Plan Shop', 'Warsaw', 52.23, 21.01, 'Europe/Warsaw');
INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id)
  SELECT '$tenant', '$project', id, '$plan_outlet' FROM "user" WHERE email = '$plan_email';
INSERT INTO visit_plan_rule (tenant_id, project_id, user_id, outlet_id, weekdays, valid_from, template_key, position)
  SELECT '$tenant', '$project', id, '$plan_outlet', '{1,2,3,4,5,6,7}', CURRENT_DATE - 7, 'plan_visit', 1
  FROM "user" WHERE email = '$plan_email';
WITH v AS (
  INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
    SELECT '$tenant', '$project', 1, :'config'::jsonb, id FROM "user" WHERE email = '$field_email'
    RETURNING id
)
UPDATE project SET current_config_version_id = (SELECT id FROM v) WHERE id = '$project';
INSERT INTO product (tenant_id, project_id, external_code, name, brand, category)
  VALUES ('$tenant', '$project', 'IT-SKU-1', 'Integration Cola', 'X', 'drinks'),
         ('$tenant', '$project', 'IT-SKU-2', 'Integration Juice', 'Y', 'juice');
WITH l AS (
  INSERT INTO product_list (tenant_id, project_id, key, name, kind)
    VALUES ('$tenant', '$project', 'it_core', 'Integration core', 'static')
    RETURNING id
)
INSERT INTO product_list_item (tenant_id, project_id, list_id, product_id)
  SELECT '$tenant', '$project', l.id, p.id FROM l, product p WHERE p.project_id = '$project';
-- Task 5.13 (ADR-0068): a last price of «Integration Cola» at the worker's outlet a week ago, as the
-- worker writes it; the stand runs no worker. The test turns the project flag on itself.
INSERT INTO rpt.last_price (tenant_id, project_id, outlet_id, product_id, question_key, value, visit_date)
  SELECT '$tenant', '$project', '$outlet', id, 'sku_price', 4.99, CURRENT_DATE - 7
  FROM product WHERE project_id = '$project' AND external_code = 'IT-SKU-1';
-- Task 7.8 (ADR-0069 p. 6): released 1.0.0, the version of pubspec.yaml, so the app of the stand is
-- up to date and Maestro flows see no strip; update_test runs an app of 0.9.0 to see «Update
-- available». Keep this version not above pubspec.yaml, or every flow gets the strip.
INSERT INTO app_release (version, build, platforms, status, released_at)
  VALUES ('1.0.0', 1, '{android,ios}', 'released', CURRENT_DATE);
SQL

  # Same MinIO image as infra/compose.yaml. It owns the network namespace the API joins, so it
  # publishes the API port too.
  docker run -d --name "$name-s3" --network "$name" \
    -p "127.0.0.1:$port:3000" -p "127.0.0.1:$s3_port:$s3_port" \
    -e "MINIO_ROOT_USER=$s3_user" -e "MINIO_ROOT_PASSWORD=$s3_password" \
    -e "MINIO_API_PORT_NUMBER=$s3_port" -e "MINIO_DEFAULT_BUCKETS=$bucket" \
    bitnamilegacy/minio:2025.7.23-debian-12-r3 >/dev/null
  # Bitnami restarts MinIO after its setup: wait for the final start, then for the bucket.
  wait_for "MinIO start" sh -c "docker logs $name-s3 2>&1 | grep -q '\*\* Starting MinIO \*\*'"
  wait_for MinIO curl -fsS "http://127.0.0.1:$s3_port/minio/health/ready"

  docker run -d --name "$name-api" --network "container:$name-s3" \
    -e "DATABASE_URL_APP=postgres://sfa_app:$role_password$in_network" \
    -e "DATABASE_URL_PLATFORM=postgres://sfa_platform:$role_password$in_network" \
    -e "JWT_SECRET=it-only-jwt-secret-0123456789abcdef" \
    -e "DB_KEY_SECRET=$(head -c 32 /dev/urandom | base64)" \
    -e "ADMIN_ORIGIN=http://localhost:4173" \
    -e "LOGIN_LIMIT_PER_EMAIL=50" -e "LOGIN_LIMIT_PER_IP=500" \
    -e "S3_ENDPOINT=http://localhost:$s3_port" -e "S3_FORCE_PATH_STYLE=true" \
    -e "S3_BUCKET_PHOTOS=$bucket" -e "S3_ACCESS_KEY_ID=$s3_user" \
    -e "S3_SECRET_ACCESS_KEY=$s3_password" \
    "$image" >/dev/null
  wait_for API curl -fsS "http://127.0.0.1:$port/health"

  cat >"$here/stack.json" <<JSON
{
  "SFA_API_BASE_URL": "http://localhost:$port",
  "E2E_FIELD_EMAIL": "$field_email",
  "E2E_OBSERVER_EMAIL": "$observer_email",
  "E2E_PASSWORD": "$user_password",
  "E2E_PROJECT_NAME": "Demo Merch",
  "E2E_PROJECT_ID": "$project",
  "E2E_OUTLET_ID": "$outlet",
  "E2E_PLAN_EMAIL": "$plan_email",
  "E2E_PLAN_OUTLET_ID": "$plan_outlet",
  "E2E_ADMIN_EMAIL": "$admin_email",
  "E2E_SUPERVISOR_EMAIL": "$supervisor_email",
  "E2E_PLATFORM_EMAIL": "$platform_email",
  "E2E_S3_PORT": "$s3_port"
}
JSON
  echo "API on http://127.0.0.1:$port, photo storage on :$s3_port; defines in integration_test/stack.json"
}

case "${1:-}" in
  up) up "${2:-}" ;;
  down) down ;;
  *)
    echo "usage: $0 up [api-image] | down" >&2
    exit 2
    ;;
esac
