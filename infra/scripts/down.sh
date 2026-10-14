#!/usr/bin/env sh
# Останавливает окружение. Данные (именованные тома) сохраняются.
# Полный сброс данных: sh infra/scripts/down.sh -v
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
[ -f .env ] || cp .env.example .env
docker compose --env-file .env -f infra/compose.yaml down "$@"
