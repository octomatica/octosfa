# infra — локальное окружение и staging

Корневой [CLAUDE.md](../CLAUDE.md) действует. Здесь локальный docker compose (RFC-3, «Окружения и доставка», local) и staging ([ниже](#staging), задача 0.9). Production — срез 7.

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
- Образы пинятся по версии. Новый сервис в compose — только по задаче; API, воркер и админка в локальный compose не входят.
- Роль-владелец схемы `sfa_owner` (`NOSUPERUSER`, `BYPASSRLS`, владелец базы, [ADR-0007](../docs/adr/0007-schema-owner-role.md)) создаётся `pnpm infra:up` через `infra/scripts/db-owner.sh` (`infra/postgres/owner.sql`, идемпотентно). Тот же `owner.sql` использует гейт 6 в CI. `DATABASE_URL` в `.env.example` — это `sfa_owner`; если `.env` создан раньше, допиши из `.env.example` `SFA_OWNER_DB_PASSWORD` и новые `DATABASE_URL*`.
- Роли приложения `sfa_app`/`sfa_platform` и миграции — в `packages/db` (`pnpm --filter @sfa/db db:migrate`), не здесь.

## Staging

[ADR-0006](../docs/adr/0006-staging-secrets.md) (секреты), [ADR-0007](../docs/adr/0007-schema-owner-role.md) (`sfa_owner`), [ADR-0010](../docs/adr/0010-staging-shared-server.md) (общий сервер). Подготовка сервера и nginx — [staging/README.md](staging/README.md).

**Как устроен.**
- Общий сервер; всё работает в rootless Docker пользователя `deploy` (без root, `sudo` и группы `docker`). Лимит памяти и CPU — на всего пользователя (`user-<uid>.slice`).
- TLS и домены — nginx сервера (шаблон `staging/nginx/octosfa-staging.conf`): `staging.sfa.octomatica.io` → админка на `127.0.0.1:$ADMIN_LOCAL_PORT`, `api.staging.sfa.octomatica.io` → API на `127.0.0.1:$API_LOCAL_PORT`. Postgres наружу не публикуется.
- `staging/compose.yaml`: `postgres`, `api`, `admin` и одноразовые `db-owner` (создаёт `sfa_owner`), `migrate` (миграции под `sfa_owner`, пароли `sfa_app`/`sfa_platform`), `platform-admin` (первый Platform admin, команда 0.6). Каждый сервис получает только свои переменные: пароль `sfa_owner` есть только у `migrate`, API подключается как `sfa_app` и `sfa_platform`.
- Образы: `apps/api/Dockerfile` (API, миграции и служебные команды — один образ) и `apps/admin/Dockerfile` (статическая сборка в nginx; адрес API вшивается при сборке, `VITE_API_BASE_URL`).
- Valkey, воркера и B2 на staging пока нет — появятся в срезе 1.
- Sentry (0.11): API получает `SENTRY_DSN` из секрета `SENTRY_DSN_API` и `SENTRY_ENVIRONMENT=staging`; версия (sha) вшита в образ. Админка — DSN, окружение и sha вшиваются при сборке образа.

**Sentry в Environment `staging`** (дополняют имена [ADR-0010](../docs/adr/0010-staging-shared-server.md)):

| Имя | Вид | Что |
|---|---|---|
| `SENTRY_DSN_API` | секрет, обязателен | DSN проекта API |
| `SENTRY_DSN_ADMIN` | секрет, обязателен | DSN проекта админки (попадает в публичный бандл) |
| `SENTRY_AUTH_TOKEN` | секрет, необязателен | токен Sentry (organization token) для загрузки source maps админки; без него — предупреждение в деплое, стек админки минифицирован |
| `SENTRY_ORG`, `SENTRY_PROJECT_ADMIN` | переменные | организация и проект админки в Sentry; обязательны при `SENTRY_AUTH_TOKEN` |

DSN мобилки в Environment `staging` не нужен: владелец передаёт его при локальной сборке (`SENTRY_DSN`, [ADR-0013](../docs/adr/0013-manual-test-builds.md), `apps/mobile/CLAUDE.md`).

**Деплой** — `.github/workflows/deploy-staging.yml`, после зелёного CI на push в `main` (или вручную из `main`, с выбором коммита `main`):
1. `staging/make-env.sh` собирает файл окружения из Environment `staging` (строки подключения — из паролей) и по SSH кладёт его в `~/octosfa-staging/.env` с правами `600`.
2. Образы собираются на раннере и передаются `docker save | ssh … docker load` — учётных данных реестра на сервере нет.
3. На сервере `staging/deploy.sh up <sha>`: `check-server.sh` (до этого) → Postgres → `db-owner` → `migrate` → новый API во временном контейнере без порта должен ответить `/health` (работающий API не трогается) → выкатка `api` и `admin` с ожиданием health-check → проверки S0-S4 → запись `current` → первый Platform admin. Файлы релиза лежат в `~/octosfa-staging/releases/<sha>/`, текущий и предыдущий — в `current`, `previous`; хранятся последние релизы (образы и файлы).
4. Проверки S0-S4 (`deploy.sh verify`, их же `up` выполняет до записи `current`): порты только на `127.0.0.1`, API под `sfa_app`/`sfa_platform` без суперпользователя и `BYPASSRLS`, у контейнера API нет чужих секретов, `.env` — `600`. Затем с раннера: `/health` по HTTPS, страница входа админки, CORS для домена админки. Последний шаг ищет значения секретов в логе деплоя.

**Если деплой упал.**
- Не прошла миграция или новый API не поднимается во временном контейнере — API и админку не трогали, работает прежний релиз.
- После выкатки API не стал здоровым или не прошли проверки S0-S4 — `deploy.sh` сам запускает предыдущий релиз и завершается ошибкой; простой — до `WAIT_SECONDS` (120 с) плюс время отката.
- При каждой выкатке контейнеры `api` и `admin` пересоздаются: API недоступен на время старта нового контейнера (секунды).
- Не прошёл HTTPS-smoke с раннера — релиз остаётся: такие сбои обычно в nginx, DNS или сертификате, откат их не исправит. Откатить вручную — ниже.
- CI старого коммита закончился позже нового — его деплой пропускается (деплоится только голова `main`).
- Нет переменной в Environment — деплой останавливается до любых изменений и называет переменную.

**Как откатить вручную.**
- Обычный путь: `git revert` в `main`, CI, автоматический деплой. Миграции только расширяющие (expand → migrate → contract, RFC-3), поэтому старый код работает с новой схемой.
- Быстро: Actions → «Deploy staging» → Run workflow из `main` с нужным `sha` (коммит `main`).
- С сервера (под `deploy`): `bash ~/octosfa-staging/releases/$(cat ~/octosfa-staging/current)/deploy.sh rollback` — предыдущий релиз, если его образы ещё на сервере.
- Миграции не откатываются: схема остаётся новой.

**Служебное на сервере** (под `deploy`, из `~/octosfa-staging`): `export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock`, затем `docker compose -p octosfa-staging ps`, `docker logs octosfa-staging-api-1`. Не печатайте `.env` и `docker inspect` контейнеров (там значения секретов). Первый Platform admin повторно: `bash releases/<sha>/deploy.sh admin` (идемпотентно, email в вывод не попадает); подробная ошибка команды — `API_IMAGE=octosfa-api:<sha> ADMIN_IMAGE=octosfa-admin:<sha> docker compose -p octosfa-staging --env-file .env -f releases/<sha>/compose.yaml run --rm platform-admin` (печатает email).

**Проверки в CI.** Job `Staging deploy scripts` в `ci.yml`: shellcheck, сборка обоих образов, `staging/test.sh` — деплой против Docker раннера: первый деплой, `verify`, повторный деплой, откат при нездоровом API и при упавшей миграции, отказ без переменной и при `.env` не `600`, настройки Sentry у API (DSN, `staging`, sha образа) и отказ `make-env.sh` на неверный DSN без печати значения, ошибка API без переменной без значений, отсутствие секретов в логе. Локально: `infra/staging/test.sh <api-image> <admin-image>`.

**Смена секрета:** обновить значение в Environment `staging` и перезапустить деплой (ADR-0006). Пароли `sfa_app`/`sfa_platform` меняет шаг `migrate`; пароль `sfa_owner` — `db-owner`. Пароль суперпользователя Postgres меняется только в новой базе (образ берёт `POSTGRES_PASSWORD` при первом запуске).
