# infra — локальное окружение, staging и production пилота

Корневой [CLAUDE.md](../CLAUDE.md) действует. Здесь локальный docker compose (RFC-3, «Окружения и доставка», local), staging ([ниже](#staging), задача 0.9) и облегчённый production пилота ([ниже](#production-пилота), [ADR-0144](../docs/adr/0144-pilot-production.md)). Полный production — [#271](https://github.com/champion-automatica/octosfa/issues/271).

## Что поднимается

| Сервис | Образ | Порт на хосте | Том |
|---|---|---|---|
| postgres | `postgres:16.10-alpine` | 5432 | `postgres-data` |
| valkey | `valkey/valkey:8.1.10-alpine` (AOF включён) | 6379 | `valkey-data` |
| minio (S3, замена B2) | `bitnamilegacy/minio:2025.7.23-debian-12-r3` | 9000 (API), 9001 (консоль) | `minio-data` |
| minio-init | тот же образ, одноразовый | нет | нет |

`minio-init` ждёт ответа MinIO (до 60 с: Bitnami MinIO на старте перезапускается, health-check может позеленеть раньше), создаёт бакет `S3_BUCKET_PHOTOS` (по умолчанию `sfa-photos`), ставит правило удаления выгрузок `exports/` через 7 дней (ADR-0076) и завершается; повторный запуск безопасен. У postgres, valkey и minio есть health-check.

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
- TLS и домены — nginx сервера (шаблон `staging/nginx/octosfa.conf`, домены — параметры `ADMIN_HOST`/`API_HOST`, общий с production): `staging.sfa.octomatica.io` → админка на `127.0.0.1:$ADMIN_LOCAL_PORT`, `api.staging.sfa.octomatica.io` → API на `127.0.0.1:$API_LOCAL_PORT`. Postgres наружу не публикуется.
- `staging/compose.yaml`: `postgres`, `valkey`, `api`, `worker`, `admin` и одноразовые `storage-check` (HEAD бакета фото, 1.13), `db-owner` (создаёт `sfa_owner`), `migrate` (миграции под `sfa_owner`, пароли `sfa_app`/`sfa_platform`), `platform-admin` (первый Platform admin, команда 0.6), `gdpr` (запросы GDPR вручную, 7.5, [ADR-0091](../docs/adr/0091-gdpr-erasure-commands.md), [runbook](../docs/runbooks/gdpr-requests.md); `deploy.sh` его не запускает). Каждый сервис получает только свои переменные: пароль `sfa_owner` есть только у `migrate` и `gdpr`, ключ хранилища фото — только у `api`, `worker` (превью, [ADR-0067](../docs/adr/0067-photo-thumbnails-and-photo-report-api.md)), `storage-check` и `gdpr`, API подключается как `sfa_app` и `sfa_platform`.
- Образы: `apps/api/Dockerfile` (API, воркер, миграции и служебные команды — один образ) и `apps/admin/Dockerfile` (статическая сборка в nginx; адрес API вшивается при сборке, `VITE_API_BASE_URL`).
- Воркер витрин (5.2, [ADR-0064](../docs/adr/0064-mart-worker.md)): сервис `worker` из образа API (`node apps/worker/bin/worker.ts`), `DATABASE_URL_APP` (`sfa_app`), Sentry API (тег `service=worker`), а для превью фото (5.6, ADR-0067) — `REDIS_URL` контейнера `valkey` и `S3_*` хранилища фото, как у API; порта нет, health-check — `/health` на `127.0.0.1:3001` внутри контейнера. Выкатывается и откатывается вместе с API; релиз без воркера его останавливает. При первом старте сам наполняет витрины проектов, у которых их ещё нет. Перестроить вручную: `API_IMAGE=octosfa-api:<sha> ADMIN_IMAGE=octosfa-admin:<sha> docker compose -p octosfa-staging --env-file .env -f releases/<sha>/compose.yaml run --rm --no-deps worker node apps/worker/bin/rebuild-reports.ts --project <id>` (или `--all`, `--from YYYY-MM-DD`). Превью фото без превью (фото до 5.6, потеря Valkey): та же команда с `--thumbs --all` — ставит задачи, витрины не перестраивает; один раз после выкатки 5.6. Проверочный push на телефоны пользователя (P.7, [ADR-0121](../docs/adr/0121-push-acceptance.md)): `docker exec octosfa-staging-worker-1 node apps/worker/bin/send-test-push.ts --user <email>` — работающий воркер, его окружение и ключ FCM.
- Valkey (5.2): контейнер `valkey` (AOF, том `valkey-data`, без порта и пароля), поднимается шагом «database» `deploy.sh`; воркер работает с ним с превью фото (5.6) и выгрузок (5.9). Production — Managed Valkey (срез 7).
- Фото (1.13) — Backblaze B2, бакет `octosfa-staging-photos`, S3-совместимый API. Ключ B2 только на этот бакет (ADR-0006). API получает `S3_*` ([apps/api/CLAUDE.md](../apps/api/CLAUDE.md), таблица переменных), их пишет `make-env.sh` из `B2_*` ниже; `S3_FORCE_PATH_STYLE=false` (бакет в имени хоста). Телефон загружает фото прямо в B2 по ссылке от API, через сервер staging файлы не идут.
- Sentry (0.11): API получает `SENTRY_DSN` из секрета `SENTRY_DSN_API` и `SENTRY_ENVIRONMENT=staging` (строка env-файла от `make-env.sh`, `DEPLOY_ENV`; ADR-0144); версия (sha) вшита в образ. Админка — DSN, окружение и sha вшиваются при сборке образа.
- Алерты (7.1, [ADR-0092](../docs/adr/0092-alerts-in-sentry.md)): воркер шлёт пороги и пульс монитора cron `worker` в проект API; проверку доступности `/health` и правила писем владелец ставит в Sentry по [docs/runbooks/sentry-alerts.md](../docs/runbooks/sentry-alerts.md). Что делать по письму — [docs/runbooks/](../docs/runbooks/README.md).

**Sentry в Environment `staging`** (дополняют имена [ADR-0010](../docs/adr/0010-staging-shared-server.md)):

| Имя | Вид | Что |
|---|---|---|
| `SENTRY_DSN_API` | секрет, обязателен | DSN проекта API |
| `SENTRY_DSN_ADMIN` | секрет, обязателен | DSN проекта админки (попадает в публичный бандл) |
| `SENTRY_AUTH_TOKEN` | секрет, необязателен | токен Sentry (organization token) для загрузки source maps админки; без него — предупреждение в деплое, стек админки минифицирован |
| `SENTRY_ORG`, `SENTRY_PROJECT_ADMIN` | переменные | организация и проект админки в Sentry; обязательны при `SENTRY_AUTH_TOKEN` |

**Push в Environment `staging`** (P.3, [ADR-0117](../docs/adr/0117-push-worker.md) п. 8):

| Имя | Вид | Что |
|---|---|---|
| `FCM_SERVICE_ACCOUNT_JSON` | секрет, необязателен | JSON ключа сервисного аккаунта Firebase с ролью «Firebase Cloud Messaging API Admin» (как скачан, многострочный) → `FCM_SERVICE_ACCOUNT_JSON` только у воркера; без него — предупреждение в деплое, push выключен. `make-env.sh` проверяет поля и пишет JSON одной строкой; `verify` — что ключ есть только у воркера |

**ИИ-помощник в Environment `staging`** (A.2, [ADR-0122](../docs/adr/0122-help-assistant.md)):

| Имя | Вид | Что |
|---|---|---|
| `ANTHROPIC_API_KEY` | секрет, необязателен | ключ Claude API (Anthropic Console организации) → `ANTHROPIC_API_KEY` только у API; без него — предупреждение в деплое, помощник выключен (`GET /assistant` — `enabled: false`). `make-env.sh` проверяет вид ключа (буквы, цифры, `-`, `_`); `verify` — что ключ есть только у API. Смена — [staging-secrets.md](../docs/runbooks/staging-secrets.md) |
| `ASSISTANT_MODEL` | переменная, необязательна | модель помощника; пусто — `claude-opus-5-5`. Менять только после прогона проверочных вопросов (ADR-0122 п. 9) |
| `ASSISTANT_USER_DAILY_LIMIT`, `ASSISTANT_CLIENT_MONTHLY_LIMIT` | переменные, необязательны | лимиты вопросов: пользователь в сутки, клиент в месяц; пусто — 50 и 3000 (ADR-0122 п. 8) |

**Вебхук заказов в Environment `staging`** (O.8, [ADR-0134](../docs/adr/0134-order-connectors-webhook.md)):

| Имя | Вид | Что |
|---|---|---|
| `CONNECTOR_SECRET_KEY` | секрет, необязателен | 32 случайных байта в base64 (`openssl rand -base64 32`) → `CONNECTOR_SECRET_KEY` у `api` (шифрует секреты вебхуков проектов) и `worker` (расшифровывает, чтобы подписать); без него — предупреждение в деплое, выпуск секрета вебхука — 503, заказы не передаются. `make-env.sh` проверяет формат и не печатает значение; `verify` — что ключ есть только у API и воркера. Смена — только по [connector-secret.md](../docs/runbooks/connector-secret.md) |
| `CONNECTOR_SECRET_KEY_PREVIOUS` | секрет, только на время смены ключа | прежний ключ → `CONNECTOR_SECRET_KEY_PREVIOUS` только у воркера, пока `reseal-connector-secrets` не перешифрует секреты; без `CONNECTOR_SECRET_KEY` — отказ `make-env.sh` |

**Хранилище фото в Environment `staging`** (1.13, дополняют имена ADR-0010):

| Имя | Вид | Что |
|---|---|---|
| `B2_KEY_ID` | секрет, обязателен | `keyID` ключа приложения B2 → `S3_ACCESS_KEY_ID` |
| `B2_APPLICATION_KEY` | секрет, обязателен | `applicationKey` того же ключа (B2 показывает его один раз) → `S3_SECRET_ACCESS_KEY` |
| `B2_BUCKET_PHOTOS` | переменная, обязательна | `octosfa-staging-photos` → `S3_BUCKET_PHOTOS` |
| `B2_S3_ENDPOINT` | переменная, обязательна | `https://s3.<регион>.backblazeb2.com` (Endpoint в свойствах бакета, с `https://`, без пути) → `S3_ENDPOINT` |
| `B2_REGION` | переменная, обязательна | регион из endpoint, например `eu-central-003` → `S3_REGION` |

Что завести владельцу в B2: аккаунт в регионе EU Central (регион выбирается при регистрации аккаунта, не у бакета); приватный бакет `octosfa-staging-photos` (Private, шифрование SSE-B2, Object Lock выключен, Lifecycle «Keep only the last version», в CLI — `daysFromHidingToDeleting: 1`: иначе B2 хранит все версии перезаписанных и удалённых файлов); ключ приложения (Application Keys → Add a New Application Key) с доступом только к этому бакету, тип Read and Write (в CLI — `listBuckets,readBuckets,listFiles,readFiles,writeFiles,deleteFiles`; `deleteFiles` нужен API для удаления фото больше предела, [ADR-0020](../docs/adr/0020-photo-size-limit.md)). Значения — в Environment `staging` по таблице. `make-env.sh` проверяет: все пять заданы, endpoint — `https://хост` без пути, регион совпадает с регионом в endpoint B2, имя бакета — 6-63 строчных букв, цифр и дефисов. Ошибка называет переменную, не значение. `S3_FORCE_PATH_STYLE=true` и `http://` в endpoint `make-env.sh` принимает только для тестов скриптов против MinIO (`staging/test.sh`); в Environment эту переменную не заводить.

**Минимальная версия приложения** ([ADR-0044](../docs/adr/0044-minimum-app-version.md)): необязательная переменная `MIN_APP_VERSION` Environment `staging` (`1.4.0` или `1.4.0+12`) → `MIN_APP_VERSION` API. Не задана — минимума нет. Поднять — задать переменную и перезапустить деплой (Run workflow); снять — очистить и перезапустить. Неверный формат `make-env.sh` отклоняет до любых изменений.

**Копии ключа БД телефонов** (3.9, [ADR-0042](../docs/adr/0042-db-key-copy.md)): секрет `DB_KEY_SECRET`, обязателен — 32 случайных байта в base64 (`openssl rand -base64 32`), только у контейнера `api`. `make-env.sh` проверяет формат и не печатает значение. Не менять после первой выкатки: старые копии станут нечитаемыми, и телефон, потерявший ключ, получит чистую базу; смена — только с перешифрованием (после MVP).

DSN мобилки в Environment `staging` не нужен: владелец передаёт его при локальной сборке (`SFA_SENTRY_DSN`, [ADR-0013](../docs/adr/0013-manual-test-builds.md), `apps/mobile/CLAUDE.md`).

Ключ тайлов карты дня мобилки (`SFA_STADIA_MAPS_API_KEY`, [ADR-0048](../docs/adr/0048-mobile-day-map.md)) деплою staging тоже не нужен: владелец передаёт его при локальной сборке через `tool/staging.sh`. Храним его секретом `STADIA_MAPS_API_KEY` в Environment `staging` — для будущей CI-сборки мобилки (срез 7); ни один workflow его пока не читает. Имя секрета GitHub и имя dart-define разные: такая сборка передаст секрет как `--dart-define=SFA_STADIA_MAPS_API_KEY=…` (ADR-0145 п. 6).

**Деплой** — `.github/workflows/deploy-staging.yml`, после зелёного CI на push в `main` (или вручную из `main`, с выбором коммита `main`); шаги — общий с production `deploy-server.yml` (`workflow_call`, ADR-0144; вызывается с `secrets: inherit`, иначе не видит и секретов Environment. Имена секретов деплоя не заводить секретами репозитория, [ADR-0146](../docs/adr/0146-deploy-secrets-inherit.md)):
1. `staging/make-env.sh` собирает файл окружения из Environment `staging` (строки подключения — из паролей) и по SSH кладёт его в `~/octosfa-staging/.env` с правами `600`.
2. Образы собираются на раннере и передаются `docker save | ssh … docker load` — учётных данных реестра на сервере нет.
3. На сервере `staging/deploy.sh up <sha>`: `check-server.sh` (до этого) → все переменные релиза есть в `.env` (`docker compose config`) → бакет фото доступен с сервера (`storage-check`: HEAD бакета ключом API, `apps/api/scripts/check-photo-storage.ts`; печатает только имя бакета и итог) → Postgres и Valkey → `db-owner` → `migrate` → новый API во временном контейнере без порта должен ответить `/health` (работающий API не трогается) → выкатка `api`, `worker` и `admin` с ожиданием health-check → проверки S0-S4 → запись `current` → первый Platform admin. Файлы релиза лежат в `~/octosfa-staging/releases/<sha>/`, текущий и предыдущий — в `current`, `previous`; хранятся последние релизы (образы и файлы).
4. Проверки S0-S4 (`deploy.sh verify`, их же `up` выполняет до записи `current`): порты только на `127.0.0.1` (у Postgres и Valkey — никаких), API под `sfa_app`/`sfa_platform` без суперпользователя и `BYPASSRLS`, у контейнера API нет чужих секретов, воркер — под `sfa_app` и без других секретов, ключ хранилища фото есть у API и нет у других контейнеров проекта, `.env` — `600`. Затем с раннера: `/health` по HTTPS, страница входа админки, CORS для домена админки. Последний шаг ищет значения секретов в логе деплоя (в том числе `B2_KEY_ID`, `B2_APPLICATION_KEY` и `DB_KEY_SECRET`).

**Если деплой упал.**
- Бакет фото недоступен (`photo storage: bucket … is not reachable: …`) — деплой остановлен до любых изменений, работает прежний релиз. По причине в сообщении:
  - `no access (HTTP 401/403)` — неверные `B2_KEY_ID`/`B2_APPLICATION_KEY` или ключ не на этот бакет: создайте ключ на `octosfa-staging-photos` и обновите оба секрета;
  - `no such bucket (HTTP 404)` — бакета нет или опечатка в `B2_BUCKET_PHOTOS`;
  - `refused (HTTP 301/400)` — endpoint или регион не того бакета: сверьте `B2_S3_ENDPOINT` и `B2_REGION` со свойствами бакета;
  - `no network` — сервер не достаёт до endpoint (DNS, исходящий HTTPS, опечатка в хосте): проверьте с сервера `curl -sI https://s3.<регион>.backblazeb2.com`.

  После исправления — перезапуск деплоя (Run workflow). Проверить вручную на сервере (под `deploy`, из `~/octosfa-staging`): `API_IMAGE=octosfa-api:<sha> ADMIN_IMAGE=octosfa-admin:<sha> docker compose -p octosfa-staging --env-file .env -f releases/<sha>/compose.yaml run --rm storage-check`.
- Релиз до 1.13 (без `storage-check`) — проверка бакета пропускается (`has none, not checked`): откат на такой релиз работает.
- Не прошла миграция или новый API не поднимается во временном контейнере — API и админку не трогали, работает прежний релиз.
- После выкатки API не стал здоровым или не прошли проверки S0-S4 — `deploy.sh` сам запускает предыдущий релиз и завершается ошибкой; простой — до `WAIT_SECONDS` (120 с) плюс время отката.
- При каждой выкатке контейнеры `api` и `admin` пересоздаются: API недоступен на время старта нового контейнера (секунды).
- Не прошёл HTTPS-smoke с раннера — релиз остаётся: такие сбои обычно в nginx, DNS или сертификате, откат их не исправит. Откатить вручную — ниже.
- CI старого коммита закончился позже нового — его деплой пропускается (деплоится только голова `main`).
- Нет переменной в Environment — деплой останавливается до любых изменений и называет переменную (на раннере); нет переменной в `.env` на сервере — `deploy.sh up` останавливается на `docker compose config`, тоже до изменений.

**Как откатить вручную.**
- Обычный путь: `git revert` в `main`, CI, автоматический деплой. Миграции только расширяющие (expand → migrate → contract, RFC-3), поэтому старый код работает с новой схемой.
- Быстро: Actions → «Deploy staging» → Run workflow из `main` с нужным `sha` (коммит `main`).
- С сервера (под `deploy`): `bash ~/octosfa-staging/releases/$(cat ~/octosfa-staging/current)/deploy.sh rollback` — предыдущий релиз, если его образы ещё на сервере.
- Миграции не откатываются: схема остаётся новой.

`deploy.sh` берёт каталог деплоя из своего места (`<каталог>/releases/<sha>/deploy.sh`), имя compose-проекта — имя каталога (`octosfa-staging`); `DEPLOY_DIR`/`COMPOSE_PROJECT` их переопределяют (так делает `test.sh`).

**Служебное на сервере** (под `deploy`, из `~/octosfa-staging`): `export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock`, затем `docker compose -p octosfa-staging ps`, `docker logs octosfa-staging-api-1`. Не печатайте `.env` и `docker inspect` контейнеров (там значения секретов). Первый Platform admin повторно: `bash releases/<sha>/deploy.sh admin` (идемпотентно, email в вывод не попадает); подробная ошибка команды — `API_IMAGE=octosfa-api:<sha> ADMIN_IMAGE=octosfa-admin:<sha> docker compose -p octosfa-staging --env-file .env -f releases/<sha>/compose.yaml run --rm platform-admin` (печатает email).

**Проверки в CI.** Job `Staging deploy scripts` в `ci.yml`: shellcheck, сборка обоих образов, `staging/test.sh` — деплой против Docker раннера: первый деплой, `verify`, повторный деплой, откат при нездоровом API и при упавшей миграции, отказ без переменной и при `.env` не `600`, настройки Sentry у API (DSN, `staging`, sha образа) и отказ `make-env.sh` на неверный DSN без печати значения, ошибка API без переменной без значений; хранилище фото против MinIO в сети теста с ключом только на один бакет: отказ `make-env.sh` без каждой `B2_*` и на неверный формат (без печати значений), проверка бакета на деплое, `S3_*` у API, ключ у постороннего контейнера ловит `verify`, отказ деплоя до изменений при неверном ключе, чужом и несуществующем бакете и недоступном endpoint (работающий релиз не тронут), релиз без `storage-check` деплоится; воркер и Valkey (5.2): Valkey здоров и без порта, воркер здоров, под `sfa_app`, с Sentry `staging`, с `REDIS_URL` и хранилищем фото (5.6), событие из `rpt_outbox` доходит до `rpt.dim_outlet`, релиз без воркера его останавливает, воркер с чужим секретом ловит `verify` и откат; отсутствие секретов в логе деплоя, API и воркера; `verify` без `DEPLOY_DIR`/`COMPOSE_PROJECT` (каталог по месту скрипта), шаблон nginx с доменами staging. Затем `staging/server/setup-root.test.sh` — ветка `docker.io` `setup-root.sh` в контейнере Ubuntu 22.04 (extras версии `dockerd` рядом с ним, повторный запуск, отказ при ошибке загрузки, предупреждение `check-server.sh` о расхождении версий; linger, лимит и служба пользователя требуют systemd и проверяются на сервере), и `production/backup.test.sh` (ниже). Локально: `infra/staging/test.sh <api-image> <admin-image>`, `infra/staging/server/setup-root.test.sh` (Docker и сеть), `infra/production/backup.test.sh` (нужны Docker и `age`).

**Смена секрета:** обновить значение в Environment `staging` и перезапустить деплой (ADR-0006). Пароли `sfa_app`/`sfa_platform` меняет шаг `migrate`; пароль `sfa_owner` — `db-owner`. Пароль суперпользователя Postgres меняется только в новой базе (образ берёт `POSTGRES_PASSWORD` при первом запуске).

### Выгрузки: правило жизненного цикла `exports/`

Задача 5.9, [ADR-0076](../docs/adr/0076-report-exports.md) п. 9. Выгрузки (Excel, ZIP фото) лежат в бакете фото под `exports/{project}/{yyyy}/{mm}/`. Их удаляет B2 по правилу бакета, а не воркер: файл скрывается через 7 дней после загрузки и удаляется через сутки после этого (B2 применяет правила раз в сутки, поэтому файл живёт 7–9 дней; API перестаёт отдавать ссылку ровно через 7 дней). Без правила файлы останутся в бакете навсегда. Правило ставит владелец, один раз на бакет, до первой выгрузки на staging; ключ API (`B2_KEY_ID`) настроек бакета менять не может и не должен.

**Вариант 1 — консоль B2.** Buckets → `octosfa-staging-photos` → Lifecycle Settings → «Use custom lifecycle rules». Нужны два правила (первое заменяет пресет «Keep only the last version», без него B2 начнёт хранить старые версии файлов):

| File Path | Days Till Hide | Days Till Delete |
| --- | --- | --- |
| *(пусто)* | *(пусто)* | 1 |
| `exports/` | 7 | 1 |

Update Bucket. Правила с пересекающимися путями B2 допускает: для `exports/` действует наименьший срок.

**Вариант 2 — скрипт** `infra/staging/b2-lifecycle.sh` (bash, jq и официальный [`b2` CLI](https://www.backblaze.com/docs/cloud-storage-command-line-interface) версии 4+: `pip install b2` или `brew install b2-tools`). Нужен ключ с правом менять бакеты: Application Keys → Add a New Application Key, доступ «All», тип «Read and Write»; после запуска ключ удалить. Ключ получает сам CLI (`b2 account authorize` или переменные `B2_APPLICATION_KEY_ID` / `B2_APPLICATION_KEY`), скрипт его не видит.

Порядок — всегда в три шага:

1. Сухой прогон (без `--apply`) — скрипт ничего не меняет, печатает `current rules` и `new rules`.
2. Сверка: в `current rules` должно быть правило «Keep only the last version» (`{"fileNamePrefix":"","daysFromHidingToDeleting":1}`) — то же видно в консоли B2, Buckets → бакет → Lifecycle Settings; в `new rules` — оно же без изменений плюс `{"fileNamePrefix":"exports/","daysFromUploadingToHiding":7,"daysFromHidingToDeleting":1}`, и больше ничего не пропало. Если в консоли правил больше или они другие — остановиться и разобраться до `--apply`.
3. `--apply`, затем снова открыть Lifecycle Settings в консоли и убедиться, что B2 принял оба правила: строка с пустым путём (Days Till Delete 1) и строка `exports/` (7 / 1). Повторный сухой прогон должен ответить «already set».

```sh
b2 account authorize                                            # спросит ключ; или export B2_APPLICATION_KEY_ID=… B2_APPLICATION_KEY=…
infra/staging/b2-lifecycle.sh octosfa-staging-photos           # шаг 1: текущие и новые правила, ничего не меняет
infra/staging/b2-lifecycle.sh octosfa-staging-photos --apply   # шаг 3: ставит правило; повторный запуск — «already set»
b2 account clear                                                # забыть ключ на машине
```

Скрипт сохраняет остальные правила бакета (B2 заменяет список правил целиком, поэтому `b2 bucket update` получает их все) и заменяет старое правило `exports/`; тип бакета и прочие настройки не передаёт — они не меняются. У CLI нет `ifRevisionMatches`, поэтому перед изменением скрипт перечитывает ревизию бакета: если бакет успели поменять — `the bucket changed while the script ran`, запустите ещё раз. Остальные ошибки — текст самого CLI (`unauthorized` — неверный ключ, `Bucket not found` — ключ не видит бакет или опечатка в имени). Откат: удалить строку `exports/` в Lifecycle Settings (или вернуть пресет «Keep only the last version»).

**Production** — то же правило на бакете фото production при его создании (тем же скриптом или в консоли), рядом с «Keep only the last version».

Локально `minio-init` ставит аналог на MinIO (`mc ilm rule import`: `Expiration.Days = 7` на `exports/`).

## Production пилота

[ADR-0144](../docs/adr/0144-pilot-production.md). Пошаговая инструкция владельца (общий сервер, DNS, root, nginx, B2, Sentry, Firebase, Environment, первый деплой, чек-лист) — [production/README.md](production/README.md); восстановление базы — [docs/runbooks/db-restore.md](../docs/runbooks/db-restore.md).

**Как устроен.** Общий сервер легаси-бэкенда `champ` (Ubuntu 22.04, Docker Ubuntu `docker.io`, nginx и certbot с сайтами легаси; без снимков диска; [дополнение ADR-0144 от 2026-12-19](../docs/adr/0144-pilot-production.md#дополнение-2026-12-19-общий-сервер-легаси-вместо-своего-vps), исходно — свой VPS Vultr), устроен как staging: rootless Docker пользователя `deploy` (`staging/server/setup-root.sh`; для `docker.io` — статический архив rootless extras Docker той же версии, что `dockerd`, в `/usr/bin`, `docker.io` не закрепляется; расхождение после обновления `docker.io` — предупреждение `check-server.sh`), nginx и certbot на сервере (`staging/nginx/octosfa.conf` с `sfa.octomatica.io` и `api.sfa.octomatica.io`), те же `staging/compose.yaml`, `deploy.sh`, `check-server.sh`, `make-env.sh` (с `DEPLOY_ENV=production`) и проверки S0-S4. Каталог `~/octosfa-production`, проект `octosfa-production`, контейнеры `octosfa-production-*`. Бакеты B2 `octosfa-prod-photos` и `octosfa-prod-backups`. Скрипты не перенесены из `infra/staging/` намеренно (ADR-0144 п. 2): правка в них действует на оба окружения, `staging/test.sh` проверяет обе ветки `make-env.sh`.

**Деплой** — `.github/workflows/deploy-production.yml`, только вручную из `main` с обязательным sha коммита `main`, у которого зелёный CI на push в `main`; Environment `production` (обязательный ревьюер — владелец, только ветка `main`). Шаги — `deploy-server.yml` с `backup: true`: то же, что у staging, плюс бэкап базы перед `deploy.sh up` (первый деплой — пропуск) и установка таймера бэкапа после `verify`. Автодеплоя нет.

**Environment `production`** — те же имена, что у staging (таблицы выше и ADR-0010), свои значения; `ANTHROPIC_API_KEY` на пилоте не задаётся. Ошибки — octo-errors, не Sentry: `SENTRY_DSN_API` и `SENTRY_DSN_ADMIN` — один DSN проекта `octosfa-prod`, `SENTRY_AUTH_TOKEN`/`SENTRY_ORG`/`SENTRY_PROJECT_ADMIN` не задаются (source maps ушли бы в sentry.io); `check_in` и проверки доступности там пока нет (дополнение ADR-0144 от 2026-12-21). Плюс:

| Имя | Вид | Что |
|---|---|---|
| `BACKUP_B2_KEY_ID`, `BACKUP_B2_APPLICATION_KEY` | секреты, обязательны | ключ B2 типа Write Only только на `octosfa-prod-backups` → `BACKUP_KEY_ID`, `BACKUP_APPLICATION_KEY` env-файла; ни у одного контейнера (`verify`) |
| `B2_BUCKET_BACKUPS` | переменная, обязательна | `octosfa-prod-backups` (не бакет фото) → `BACKUP_BUCKET`; endpoint и регион — от бакета фото |
| `BACKUP_AGE_RECIPIENT` | переменная, обязательна | открытый ключ age (`age1…`); закрытый — только у владельца |

`make-env.sh` с `DEPLOY_ENV=production` без них отказывает, называя переменную; на staging их не пишет.

**Бэкап** — `production/backup.sh` (bash, `age`, `curl`, `openssl`, `jq`, rootless Docker пользователя; загрузка — `curl` из закреплённого образа `curlimages/curl:8.24.0@sha256:…` (`CURL_IMAGE`): `curl` хоста до 7.86 подписывает загрузку `-T` как пустое тело, B2 отвечает 403, на Ubuntu 22.04 — 7.81; без новых npm-зависимостей): `run` — `pg_dump --format=custom` базы `sfa` из контейнера `postgres` проекта → `age -r $BACKUP_AGE_RECIPIENT` → PUT `db/sfa-<UTC>.dump.age` в бакет бэкапов (`curl --aws-sigv4` в контейнере образа, `--network host`, ключ в конфиге curl через stdin) → `backup.last` → check-in монитора cron `db-backup` в Sentry API (HTTP check-in по DSN, расписание `30 1 * * *` UTC; Sentry недоступен — не ошибка). `run --before-deploy` — шаг деплоя: без `current` (первый деплой) пропуск, иначе остановленный Postgres — ошибка. Загрузка с `Content-MD5`: бакет бэкапов с Object Lock (Governance, 30 дней). `install` — копия в `~/octosfa-production/bin/` и юниты `octosfa-backup.service`/`.timer` пользователя (01:30 UTC, `Persistent=true`). Настройки читает из `.env` (`600`) построчно, не `source`. Хранение — правило бакета (скрыть через 30 дней, удалить через сутки) поверх блокировки на 30 дней; ключ Write Only не читает и не удаляет версии, но может добавить новую или скрыть файл. Логи: `journalctl --user -u octosfa-backup.service`.

**Проверки в CI** — в джобе `staging`: shellcheck `infra/production/*.sh`, `production/backup.test.sh` против Docker раннера (`apt-get install age`), MinIO с Object Lock: env-файл production и отказы `make-env.sh` без настроек бэкапа и с неверными значениями (без печати), staging без строк `BACKUP_`, `SENTRY_ENVIRONMENT` из env-файла у API и воркера, Postgres проекта и MinIO с ключом только на запись, поддельный Sentry; дамп зашифрован и загружен, ключ не читает его обратно, восстановление в отдельную базу совпадает (данные, RLS, политика), неверный ключ, `.env` не `600`, нет Postgres, первый деплой против остановленного Postgres, блокировка дампа и отказ удалить версию, недоступный Sentry, юниты таймера, нет секретов в выводе. Фильтр `staging` в `scripts/ci/changed-paths.sh` включает `infra/production/` и `deploy-(staging|production|server).yml`.

## Нагрузочный тест

Задача 7.14, [ADR-0093](../docs/adr/0093-load-test-stand.md), подробности и запуск — [loadtest/README.md](loadtest/README.md). Временный сервер Vultr на один прогон: workflow `loadtest.yml` (только вручную, Environment `loadtest` с подтверждением владельца, секрет `VULTR_API_KEY`) создаёт его, гоняет `loadtest/run.sh` и удаляет в шаге `if: always()`. Стенд `loadtest/compose.yaml` — свой, не staging: одноразовые пароли в `.env` стенда, порты наружу не публикуются. `loadtest/history.sql` пишет и рабочие таблицы, и витрины — он обязан давать те же строки, что `rebuild-reports` (тест `apps/worker/src/marts/loadtest-history.test.ts`); меняешь `refresh.ts` воркера — правь и его. Изменения `infra/loadtest/` запускают в CI тесты API и воркера (`loadtest` в `scripts/ci/changed-paths.sh`).

## Раннер mobile-it

CI-джоб `mobile-it` (эмулятор Android) может идти на машине владельца — Mac (M1) или Manjaro Linux — вместо раннера GitHub: там уже стоят Flutter, Java, SDK, AVD и прогретый Gradle, поэтому шагов установки нет. Куда идёт джоб, решает переменная репозитория `MOBILE_IT_RUNNER`:

| Значение | Где идёт джоб |
|---|---|
| не задана или пустая | `ubuntu-latest`, как раньше |
| `["self-hosted","macOS","ARM64","octosfa-mobile"]` | только Mac |
| `["self-hosted","Linux","X64","octosfa-mobile"]` | только Manjaro |
| `["self-hosted","octosfa-mobile"]` | любая свободная из двух: `mobile-it` двух PR идут параллельно |

**Машина офлайн** (выключена, спит, нет сети): если задан секрет `RUNNER_STATUS_TOKEN` (раздел «Раннеры ts и dart», шаг 1), джоб `changes` видит, что раннера с этими метками нет в сети, и отправляет джоб на GitHub с предупреждением в логе (ADR-0037). Без секрета джоб стоит в очереди до 24 часов, `CI result` не считается, PR не сливается: очисти переменную (Settings → Secrets and variables → Actions → Variables) и перезапусти CI. Очистка переменной — это же откат. Машина ушла офлайн уже после выбора — джоб ждёт её; перезапуск CI выберет заново.

**Безопасность** (обе машины). На раннере выполняется код любой ветки этого репозитория, в том числе написанный агентами. Поэтому:
- репозиторий публичный (с 2026-12-21): `ci.yml` не отправляет PR из форков на раннеры владельца (`FOREIGN` в `pick-runner.sh`), а workflow форков запускаются только после подтверждения владельца (Settings → Actions → General → «Require approval for all external contributors»). Форк может изменить сам `ci.yml`: перед Approve посмотри изменения в `.github/` и `scripts/ci/`; не уверен — не подтверждай. Машина большую часть времени выключена — это тоже защита;
- раннер работает под отдельным пользователем `octosfa-ci` без прав администратора (`sudo`), без входа в iCloud, браузеры и почту, без SSH-ключей и токенов владельца;
- домашний каталог владельца закрыт от других пользователей: `chmod 700 ~` (в macOS по умолчанию он читаем всем, а в нём `~/.gradle/gradle.properties`, `~/.npmrc`, `~/.ssh`);
- у раннера свой сервер adb (`ANDROID_ADB_SERVER_PORT=5039`, шаг 5) и свой ключ adb: сервер adb владельца на `localhost:5037` и его телефон по USB коду из CI недоступны. Если на телефоне появится запрос «Разрешить отладку по USB» с незнакомым ключом — отклонить;
- эмулятор CI — на порту 5584 (`emulator-5584`), эмулятор владельца по умолчанию — 5554: скрипт CI чужой эмулятор не трогает. Эмулятор CI идёт со слабым профилем — 2 ядра и 3 ГБ (`-cores 2 -memory 3072`, на раннере GitHub — `cores`/`ram-size`), какой бы ни была AVD: на нём проверяется открытие блока на 100 SKU за 1 с (S2-UI1). Порты консоли эмулятора и adb открыты всем пользователям машины, поэтому важных данных в своём эмуляторе не держи;
- раннер зарегистрирован только на этот репозиторий; `pull_request_target` для джобов на нём не используется; запуск workflow из форков (Settings → Actions → General) выключен;
- на диске раннера лежит конфиг Firebase из секрета (`google-services.json`, до следующего `checkout`), других секретов джоб не получает;
- раннер не одноразовый: файлы, оставленные кодом ветки в домашнем каталоге `octosfa-ci`, переживут джоб. Код CI видит домашнюю сеть, как любая программа на этой машине;
- порты на `localhost` общие для всех пользователей машины: код CI дотянется до твоих локальных сервисов (`pnpm infra:up` с паролями из `.env`, dev-серверы). Пока раннер включён, не держи на них ничего ценного. Стек CI занимает `127.0.0.1:3200` и `3201`: свой `integration_test/stack.sh up` на этой же машине запускай с другими `MOBILE_IT_API_PORT` и `MOBILE_IT_S3_PORT`;
- диск зашифрован: на Mac — FileVault, на Manjaro — LUKS (обычно включается при установке системы).

**Джоб `mobile-flows`** (Maestro, пилот [ADR-0071](../docs/adr/0071-maestro-ui-flows.md)) идёт туда же, куда `mobile-it`, по той же переменной: тот же эмулятор `emulator-5584` и те же порты стека, поэтому на одной машине два джоба идут друг за другом: flows ждут зелёных `mobile-it` и `CI result` своего прогона и встают в очередь после них, так `mobile-it` не ждёт пилотные flows (дополнение ADR-0071). В PR flows идут только при изменениях `apps/mobile/`, иначе PR с одним API занимали бы эмулятор вдвое дольше (дополнение ADR-0075); на push в `main` — вместе с `mobile-it`. Ставить ничего не нужно: `scripts/ci/install-maestro.sh` сам скачивает закреплённую версию Maestro (проверка SHA-256) в `~/.cache/octosfa/maestro-<версия>` пользователя `octosfa-ci` и берёт её оттуда в следующих прогонах; нужна Java 17+, она уже стоит для Gradle. Приложение во flows ходит в API по `10.0.2.2` (адрес хоста из эмулятора), а не через `adb reverse`, чтобы авиарежим резал сеть. Откат пилота — удалить джоб и каталог `~/.cache/octosfa/maestro-*`.

На M1 эмулятор не работает внутри виртуальной машины macOS (нужна вложенная виртуализация), поэтому изоляция — отдельный пользователь, не VM.

**Установка на Mac (один раз).**
1. Под своим пользователем: `chmod 700 ~`; `brew install bash jq colima docker openjdk@17`, `brew install --cask android-commandlinetools`; если `fvm` стоит не в `/opt/homebrew/bin` — `brew tap leoafarias/fvm && brew install fvm` (что уже стоит, пропустится). Программы из `/opt/homebrew` доступны и другим пользователям Mac. Свежий `bash` нужен скриптам: системный bash 3.2 устарел. Сон при питании от сети выключи: `sudo pmset -c sleep 0`.
2. Создай стандартного пользователя `octosfa-ci` (Системные настройки → Пользователи и группы), войди под ним и не выходи: переключайся обратно через быструю смену пользователей. Эмулятору и colima нужен сеанс пользователя; после перезагрузки раннер заработает, когда ты разблокируешь FileVault и войдёшь под `octosfa-ci`.
3. Под `octosfa-ci` — окружение в `~/.zprofile` (новый терминал его читает):
   ```sh
   cat >> ~/.zprofile <<'ENV'
   export ANDROID_HOME="$HOME/Library/Android/sdk"
   export JAVA_HOME=/opt/homebrew/opt/openjdk@17
   export ANDROID_ADB_SERVER_PORT=5039
   export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$JAVA_HOME/bin:/opt/homebrew/bin:$PATH"
   ENV
   ```
   Открой новый терминал. SDK и AVD — Android 10 (API 29, как на раннере GitHub), образ arm64:
   ```sh
   yes | sdkmanager --sdk_root="$ANDROID_HOME" --licenses
   sdkmanager --sdk_root="$ANDROID_HOME" --list | grep 'system-images;android-29;'   # есть ли default;arm64-v8a, иначе google_apis;arm64-v8a
   sdkmanager --sdk_root="$ANDROID_HOME" platform-tools emulator 'platforms;android-29' 'system-images;android-29;default;arm64-v8a'
   avdmanager create avd -n sfa-it-29 -k 'system-images;android-29;default;arm64-v8a' -d pixel_5
   ```
   Имя AVD другое — задай `MOBILE_IT_AVD` в `.env` раннера (шаг 5).
4. Под `octosfa-ci`: клон репозитория для проверки, в его `apps/mobile` — `fvm install`; `colima start --cpu 4 --memory 6` и автозапуск colima при входе (`brew services start colima`).
5. Раннер: GitHub → репозиторий → Settings → Actions → Runners → New self-hosted runner → macOS, ARM64. Команды со страницы выполни под `octosfa-ci` (в терминале из шага 3) в `~/actions-runner`, в `config.sh` добавь `--labels octosfa-mobile`. `config.sh` запишет PATH терминала в `~/actions-runner/.path` — проверь, что там есть `platform-tools`, `emulator`, `openjdk@17/bin` и `/opt/homebrew/bin`. В `~/actions-runner/.env`:
   ```sh
   ANDROID_HOME=/Users/octosfa-ci/Library/Android/sdk
   JAVA_HOME=/opt/homebrew/opt/openjdk@17
   ANDROID_ADB_SERVER_PORT=5039
   ```
   Затем `./svc.sh install && ./svc.sh start` (служба стартует при входе `octosfa-ci`).
6. Проверка руками под `octosfa-ci` из `apps/mobile` клона: `integration_test/emulator.sh start && adb devices && integration_test/emulator.sh stop` — в списке `emulator-5584`, телефона нет (или он `unauthorized`).
7. Задай переменную `MOBILE_IT_RUNNER` (таблица выше) и перезапусти CI любого PR, который меняет `apps/mobile`.

**Установка на Manjaro (один раз).** Linux проще Mac: эмулятор x86_64 с KVM — тот же образ, что на раннере GitHub, а служба раннера работает без входа пользователя.
1. Под своим пользователем: `chmod 700 ~`; `sudo pacman -S --needed git curl jq unzip xz zip icu jdk17-openjdk docker rootlesskit slirp4netns`; из AUR (например, `yay`) — `docker-rootless-extras`. Проверь, что KVM есть: `ls -l /dev/kvm`. Сон и гибернацию выключи: DE по умолчанию усыпляет и настольный компьютер после простоя, и раннер окажется офлайн. `sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target` (или в настройках питания DE).
2. Пользователь раннера: `sudo useradd -m -G kvm -s /bin/bash octosfa-ci && sudo loginctl enable-linger octosfa-ci`. В группы `docker`, `wheel` и `adbusers` его **не** добавлять: группа `docker` равна root на машине, `adbusers` дала бы доступ к телефону по USB. Docker у раннера — rootless, свой: ему нужен диапазон в `/etc/subuid` и `/etc/subgid`. `useradd` в Manjaro выдаёт его сам (`SUB_UID_COUNT` в `/etc/login.defs`), проверь: `grep octosfa-ci /etc/subuid /etc/subgid`; если пусто — `sudo usermod --add-subuids 231072-296607 --add-subgids 231072-296607 octosfa-ci`.
3. Под `octosfa-ci` (`sudo machinectl shell octosfa-ci@` — нужен сеанс systemd для rootless Docker): `systemctl --user enable --now docker.socket` (юнит из `docker-rootless-extras`; `dockerd-rootless-setuptool.sh` этот пакет не ставит). Окружение в `~/.bash_profile`:
   ```sh
   cat >> ~/.bash_profile <<'ENV'
   export ANDROID_HOME="$HOME/Android/Sdk"
   export JAVA_HOME=/usr/lib/jvm/java-17-openjdk
   export ANDROID_ADB_SERVER_PORT=5039
   export XDG_RUNTIME_DIR="/run/user/$(id -u)"
   export DOCKER_HOST="unix://$XDG_RUNTIME_DIR/docker.sock"
   export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$JAVA_HOME/bin:$HOME/fvm/bin:$HOME/.pub-cache/bin:$PATH"
   ENV
   source ~/.bash_profile
   ```
4. SDK у раннера свой, а не общий с владельцем: иначе код из CI мог бы подменить твои `adb` и `emulator`. Если SDK у тебя уже есть, скопируй его без `system-images` (из своего пользователя, путь — твой `$ANDROID_HOME`): `sudo mkdir -p /home/octosfa-ci/Android/Sdk && for d in "$ANDROID_HOME"/*; do [ "${d##*/}" = system-images ] || sudo cp -a "$d" /home/octosfa-ci/Android/Sdk/; done && sudo chown -R octosfa-ci: /home/octosfa-ci/Android`. Если нет — под `octosfa-ci` скачай command-line tools (архив внутри содержит каталог `cmdline-tools`, его надо переименовать в `latest`):
   ```sh
   mkdir -p "$ANDROID_HOME/cmdline-tools" && cd "$ANDROID_HOME/cmdline-tools"
   curl -fsSLO https://dl.google.com/android/repository/commandlinetools-linux-<версия>_latest.zip   # версия — на developer.android.com/studio
   unzip -q commandlinetools-linux-*_latest.zip && mv cmdline-tools latest && rm commandlinetools-linux-*_latest.zip
   ```
   Затем под `octosfa-ci` — образ и AVD Android 10 (API 29), x86_64, как на раннере GitHub:
   ```sh
   yes | sdkmanager --licenses
   sdkmanager platform-tools emulator 'platforms;android-29' 'system-images;android-29;default;x86_64'
   echo no | avdmanager create avd -n sfa-it-29 -k 'system-images;android-29;default;x86_64' -d pixel_5
   ```
5. Под `octosfa-ci`: fvm (`curl -fsSL https://fvm.app/install.sh | bash` — ставит в `~/fvm/bin`, без `sudo`), клон репозитория для проверки и в его `apps/mobile` — `fvm install`.
6. Раннер: GitHub → Settings → Actions → Runners → New self-hosted runner → Linux, x64. Команды со страницы — под `octosfa-ci` в `~/actions-runner`, в `config.sh` добавь `--labels octosfa-mobile`. Проверь, что в `~/actions-runner/.path` есть каталоги из PATH шага 3. В `~/actions-runner/.env`:
   ```sh
   ANDROID_HOME=/home/octosfa-ci/Android/Sdk
   JAVA_HOME=/usr/lib/jvm/java-17-openjdk
   ANDROID_ADB_SERVER_PORT=5039
   DOCKER_HOST=unix:///run/user/<uid>/docker.sock
   ```
   `<uid>` — вывод `id -u octosfa-ci`.
   Затем из своего пользователя (домашний каталог `octosfa-ci` закрыт, `cd` без `sudo` не пройдёт): `sudo sh -c 'cd /home/octosfa-ci/actions-runner && ./svc.sh install octosfa-ci && ./svc.sh start'` (служба systemd, стартует при загрузке, вход не нужен).
7. Проверка под `octosfa-ci` из `apps/mobile` клона: `integration_test/emulator.sh start && adb devices && integration_test/emulator.sh stop` — в списке `emulator-5584`, телефона нет; `docker run --rm hello-world` работает.
8. Задай переменную `MOBILE_IT_RUNNER` (таблица выше) и перезапусти CI любого PR, который меняет `apps/mobile`.

**Отличия от раннера GitHub.** На Mac образ API и Postgres — arm64, а не amd64, как на staging, и эмулятор — arm64; на Manjaro всё x86_64, как на GitHub. Один раннер выполняет один джоб за раз: с одной машиной `mobile-it` двух PR идут по очереди, с двумя — параллельно. Обновление Flutter в `.fvmrc` ставится шагом `fvm install` самого джоба.

## Раннеры ts и dart

Джобы `ts` (TypeScript: линтер, типы, тесты с Testcontainers) и `dart` (формат, analyze, тесты мобилки) могут идти на той же машине Manjaro, что и `mobile-it` (ADR-0037). Там тёплые кэши (pnpm store, pub cache, Flutter через fvm, образы Docker) и процессор быстрее облачного: это два самых долгих джоба на критическом пути CI. Куда идут, решает переменная репозитория `CI_RUNNER`:

| Значение | Где идут `ts` и `dart` |
|---|---|
| не задана или пустая | `ubuntu-latest`, как раньше |
| `["self-hosted","Linux","X64","octosfa-ci"]` | Manjaro, если раннер с этими метками в сети, иначе GitHub |

`e2e`, `migrations`, `staging`, `security`, `changes`, `CI result` и workflows `deploy-staging.yml`, `deploy-production.yml` остаются на GitHub: `e2e` ставит системные пакеты Playwright через `apt` и `sudo`, `staging` занимает фиксированные порты и имена контейнеров, деплой staging получает SSH-ключ сервера, остальные короче минуты.

**Безопасность** — как у раннера `mobile-it` выше: тот же пользователь `octosfa-ci` без `sudo` и групп `docker`/`wheel`/`adbusers`, rootless Docker, закрытый домашний каталог владельца. Новых секретов эти джобы не получают; на машине выполняется тот же код веток, что уже выполняет `mobile-it`.

**Параллельность** ([ADR-0075](../docs/adr/0075-one-ci-runner-on-owner-machine.md)). Один раннер — один джоб за раз. На машине один экземпляр с меткой `octosfa-ci`: `ts` и `dart` всех PR ждут его по очереди (в GitHub — «Queued»), рядом с ним идёт только эмуляторный джоб раннера `octosfa-mobile`. Два экземпляра `octosfa-ci` перегружали процессор: тесты админки в `ts` падали по таймауту 15 с, пока рядом шли `dart` и эмулятор. `concurrency` GitHub для очереди не годится: в группе ждёт только один прогон, следующий его отменяет.

**Установка (один раз, после раздела «Установка на Manjaro» выше).**
1. Токен для проверки, в сети ли машина: GitHub → Settings (твой профиль) → Developer settings → Fine-grained tokens → Generate new token. Resource owner — `champion-automatica`, Repository access — только `octosfa`, Permissions → Repository → **Administration: Read-only**, больше ничего; срок — год (напоминание в календарь). Сохрани в репозитории: Settings → Secrets and variables → Actions → New repository secret `RUNNER_STATUS_TOKEN`. Токен читает настройки репозитория и список раннеров, менять ничего не может; его, как и конфиг Firebase, видит код любой ветки этого репозитория. Истёк — CI пишет предупреждение `cannot read self-hosted runners` и идёт на GitHub.
2. Под `octosfa-ci` (`sudo machinectl shell octosfa-ci@`) один экземпляр: GitHub → Settings → Actions → Runners → New self-hosted runner → Linux, x64; каталог `~/actions-runner-ci-1`, в `config.sh` добавь `--name manjaro-ci-1 --labels octosfa-ci`. `.env` и `.path` — как у раннера `mobile-it` (шаг 6 выше; Android-переменные не мешают). Затем из своего пользователя: `sudo sh -c 'cd /home/octosfa-ci/actions-runner-ci-1 && ./svc.sh install octosfa-ci && ./svc.sh start'`.
   Был второй экземпляр (`manjaro-ci-2`, до ADR-0075) — сними его, когда он не выполняет джоб: `sudo sh -c 'cd /home/octosfa-ci/actions-runner-ci-2 && ./svc.sh stop && ./svc.sh uninstall'`, затем GitHub → Settings → Actions → Runners → `manjaro-ci-2` → Remove. Каталог можно оставить для отката.
3. Проверка под `octosfa-ci`: `docker run --rm hello-world`, `fvm --version`. Node ставит сам джоб (`setup-node`, кэш в `~/actions-runner-ci-*/_work/_tool`), pnpm — corepack.
4. Задай переменную `CI_RUNNER` (таблица выше) и перезапусти CI любого PR, который меняет TS- и Dart-код. В логе джоба `changes`, шаг «Runners», видно, куда пошёл каждый джоб.

**Если Testcontainers не стартует на rootless Docker** (ошибка про Ryuk или сокет): добавь в `.env` экземпляров `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/run/user/<uid>/docker.sock` и перезапусти службы. Пока не починено — очисти `CI_RUNNER`.

**Откат:** очистить переменную `CI_RUNNER` — `ts` и `dart` снова на GitHub со следующего прогона.
