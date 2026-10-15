# infra — локальное окружение

Корневой [CLAUDE.md](../CLAUDE.md) действует. Здесь только локальный docker compose (RFC-3, «Окружения и доставка», local). Staging и прод — отдельные задачи (0.9).

## Что поднимается

| Сервис | Образ | Порт на хосте | Том |
|---|---|---|---|
| postgres | `postgres:16.10-alpine` | 5432 | `postgres-data` |
| valkey | `valkey/valkey:8.1.10-alpine` (AOF включён) | 6379 | `valkey-data` |
| minio (S3, замена B2) | `bitnamilegacy/minio:2025.7.23-debian-12-r3` | 9000 (API), 9001 (консоль) | `minio-data` |
| minio-init | тот же образ, одноразовый | нет | нет |

`minio-init` ждёт ответа MinIO (до 60 с: Bitnami MinIO на старте перезапускается, health-check может позеленеть раньше), создаёт бакет `S3_BUCKET_PHOTOS` (по умолчанию `sfa-photos`) и завершается; повторный запуск безопасен. У postgres, valkey и minio есть health-check.

Образ MinIO: официальные `minio/minio` и `quay.io/minio/minio` больше не скачиваются без авторизации, поэтому взят архивный `bitnamilegacy/minio` (пин по версии, без обновлений безопасности). Для локали с тестовыми данными допустимо; при смене образа менять только `infra/compose.yaml` (путь данных, health-check).

## Команды (из корня репозитория)

```sh
pnpm infra:up       # поднять и дождаться health-check; .env создаётся из .env.example, если его нет
pnpm infra:down     # остановить; тома остаются, данные на месте
sh infra/scripts/down.sh -v   # остановить и УДАЛИТЬ данные (тома)
pnpm infra:smoke    # интеграционная проверка: подъём, health, бакет, данные переживают рестарт
docker compose --env-file .env -f infra/compose.yaml logs -f postgres   # логи сервиса
```

`infra:smoke` работает в отдельном compose-проекте `octosfa-smoke` на портах 15432/16379/19000/19001 и удаляет за собой всё; рабочее окружение не трогает. В CI его запускает `.github/workflows/infra-smoke.yml`.

## Правила

- Голый `docker compose up` из `infra/` не читает корневой `.env`: используй `pnpm infra:up` (или `docker compose --env-file .env -f infra/compose.yaml ...` из корня).
- Порты опубликованы только на 127.0.0.1.
- Все значения в `.env.example` — заведомо тестовые, только для локали. `.env` в `.gitignore`, не коммитить. Реальные секреты сюда не попадают (staging — GitHub Environments, ADR-0006).
- Строки подключения для приложений: `DATABASE_URL`, `REDIS_URL`, `S3_*` из `.env.example`.
- Образы пинятся по версии. Новый сервис в compose — только по задаче; API, воркер и админка в compose не входят.
- Роль-владелец схемы `sfa_owner` (`NOSUPERUSER`, `BYPASSRLS`, владелец базы, [ADR-0007](../docs/adr/0007-schema-owner-role.md)) создаётся `pnpm infra:up` через `infra/scripts/db-owner.sh` (`infra/postgres/owner.sql`, идемпотентно). Тот же `owner.sql` использует гейт 6 в CI. `DATABASE_URL` в `.env.example` — это `sfa_owner`; если `.env` создан раньше, допиши из `.env.example` `SFA_OWNER_DB_PASSWORD` и новые `DATABASE_URL*`.
- Роли приложения `sfa_app`/`sfa_platform` и миграции — в `packages/db` (`pnpm --filter @sfa/db db:migrate`), не здесь.
