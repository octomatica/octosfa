#!/usr/bin/env sh
# Создаёт роль-владельца схемы sfa_owner в локальном Postgres (ADR-0007), идемпотентно.
# Использование: db-owner.sh <env-file>. Вызывается из up.sh и smoke.sh.
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENV_FILE="${1:?env file required}"
# Пароль читается внутри контейнера из его окружения и в аргументы хоста не попадает.
docker compose --env-file "$ENV_FILE" -f "$ROOT/infra/compose.yaml" exec -T postgres \
  sh -c 'psql -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v owner_password="$SFA_OWNER_DB_PASSWORD" -f -' \
  < "$ROOT/infra/postgres/owner.sql"
