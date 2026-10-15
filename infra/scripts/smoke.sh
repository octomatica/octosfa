#!/usr/bin/env sh
# Интеграционная проверка локального окружения (S0-L1, S0-L2):
# 1) поднять; 2) health-check всех сервисов зелёный; 3) бакет MinIO есть;
# 4) роль-владелец схемы sfa_owner без суперпользователя (ADR-0007); 5) minio-init дожидается MinIO;
# 6) данные Postgres переживают stop/start.
# Прогон изолирован от рабочего окружения: свой проект и тома (octosfa-smoke), свои порты.
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

ENV_FILE="$(mktemp)"
cleanup() {
  docker compose --env-file "$ENV_FILE" -f infra/compose.yaml down -v >/dev/null 2>&1 || true
  rm -f "$ENV_FILE"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cp .env.example "$ENV_FILE"
# последнее значение в файле побеждает; порты смещены, чтобы не конфликтовать с рабочим окружением
{
  echo "COMPOSE_PROJECT_NAME=octosfa-smoke"
  echo "POSTGRES_PORT=15432"
  echo "VALKEY_PORT=16379"
  echo "MINIO_API_PORT=19000"
  echo "MINIO_CONSOLE_PORT=19001"
} >> "$ENV_FILE"
set -a; . "$ENV_FILE"; set +a
dc() { docker compose --env-file "$ENV_FILE" -f infra/compose.yaml "$@"; }

fail() {
  echo "SMOKE FAIL: $*" >&2
  dc ps -a >&2 || true
  dc logs --tail=30 >&2 || true
  exit 1
}

echo "== up"
up_all() {
  dc up -d --wait postgres valkey minio && dc run --rm --no-deps minio-init
}
up_all || fail "compose up"

echo "== health"
for svc in postgres valkey minio; do
  cid="$(dc ps -q "$svc")"
  st="$(docker inspect -f '{{.State.Health.Status}}' "$cid")"
  [ "$st" = "healthy" ] || fail "$svc health=$st"
  echo "$svc: healthy"
done

echo "== bucket"
dc run --rm --no-deps --entrypoint /bin/sh minio-init -c \
  'mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && mc ls "local/$S3_BUCKET_PHOTOS" >/dev/null' \
  || fail "bucket $S3_BUCKET_PHOTOS missing"
echo "bucket $S3_BUCKET_PHOTOS: exists"

echo "== schema owner"
sh infra/scripts/db-owner.sh "$ENV_FILE" || fail "db-owner.sh"
sh infra/scripts/db-owner.sh "$ENV_FILE" || fail "db-owner.sh (repeat)"
owner="$(dc exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc \
  "select r.rolsuper::text || ',' || r.rolbypassrls::text || ',' || (d.datdba = r.oid)::text
     from pg_roles r, pg_database d where r.rolname = 'sfa_owner' and d.datname = current_database()")"
[ "$owner" = "false,true,true" ] || fail "sfa_owner attributes/ownership: '$owner'"
dc exec -T postgres sh -c 'PGPASSWORD="$SFA_OWNER_DB_PASSWORD" psql -h 127.0.0.1 -U sfa_owner -d "$POSTGRES_DB" -tAc "select 1"' >/dev/null \
  || fail "sfa_owner cannot log in"
echo "sfa_owner: not superuser, BYPASSRLS, owns $POSTGRES_DB, can log in"

echo "== minio-init waits for MinIO"
# MinIO остановлен, когда minio-init стартует, и поднимается через несколько секунд:
# minio-init должен дождаться его, а не упасть (гонка с перезапуском Bitnami MinIO).
dc stop minio >/dev/null 2>&1 || fail "stop minio"
dc run --rm --no-deps minio-init >/dev/null 2>&1 &
init_pid=$!
sleep 5
dc start minio >/dev/null 2>&1 || fail "start minio"
wait "$init_pid" || fail "minio-init did not wait for MinIO"
echo "minio-init: waited and succeeded"

echo "== persistence"
dc exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 \
  -c "create table smoke_t(v text); insert into smoke_t values ('kept');" >/dev/null \
  || fail "psql create table"
dc down || fail "compose down"
up_all || fail "compose restart"
val="$(dc exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc 'select v from smoke_t')"
[ "$val" = "kept" ] || fail "data lost after restart (got '$val')"
echo "data kept after restart"

echo "SMOKE OK"
