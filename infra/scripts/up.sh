#!/usr/bin/env sh
# Поднимает локальное окружение и ждёт зелёных health-check.
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Создан .env из .env.example (тестовые значения)."
fi
# minio-init одноразовый: --wait считает его завершение ошибкой, поэтому запускаем отдельно.
docker compose --env-file .env -f infra/compose.yaml up -d --wait postgres valkey minio
docker compose --env-file .env -f infra/compose.yaml run --rm --no-deps minio-init
sh infra/scripts/db-owner.sh .env
