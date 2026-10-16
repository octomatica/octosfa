# apps/api — @sfa/api

Fastify-API, модульный монолит ([RFC-3](../../docs/rfc/0003-architecture-and-process.md)). Протокол синхронизации — [RFC-1](../../docs/rfc/0001-offline-sync.md).

**Статус:** каркас (0.5), аутентификация (0.6, [ADR-0002](../../docs/adr/0002-user-authentication.md), решения реализации — [ADR-0009](../../docs/adr/0009-auth-implementation-decisions.md)): вход, refresh с ротацией, устройства, роли, служебные команды; клиенты и проекты (0.10, [ADR-0003](../../docs/adr/0003-tenant-project-fields-and-timezones.md)).

## Что внутри

| Путь | Что |
|---|---|
| `src/config.ts` | Переменные окружения → `AppConfig` (Zod). Ошибка называет переменные, но не печатает значения |
| `src/logger.ts` | pino, JSON; `REDACT_PATHS` — пароли, токены, `Authorization`, cookie до 3 уровней вложенности |
| `src/app.ts` | `buildApp` — Fastify + Zod type provider, `request_id`, обработчик ошибок, поверхности `SURFACES` (`/api/mobile/v1`, `/api/admin/v1`) |
| `src/errors.ts` | Sentry (0.11): `createErrorReporter` — 5xx из обработчика ошибок с тегами `tenant`/`project` (параметры маршрута или членство пользователя), `user.id`, `request_id`, шаблон маршрута; без заголовков и тел. `scrubEvent` вычищает пароли, токены, `Authorization`, cookie, email и ФИО из любого события. Интеграция Fastify самого Sentry выключена (дублировала бы события без тегов) |
| `src/health.ts` | `GET /health`: 200 если Postgres отвечает (`AppDatabase.ping`, ≤ 2 с), иначе 503. Не входит в OpenAPI |
| `src/main.ts`, `bin/server.ts` | Запуск: конфигурация → пул `sfa_app` → `listen`; `bin/server.ts` — точка входа процесса (сигналы, код выхода) |
| `src/openapi.ts`, `scripts/openapi.ts` | Генерация `contracts/openapi/{mobile,admin}.yaml` (OpenAPI 3.0.3) |
| `src/modules/<имя>/index.ts` | Публичный сервис модуля |
| `src/modules/auth/` | Вход и токены: `routes.ts` (HTTP), `service.ts` (вход, ротация, выход), `store.ts` (таблицы через `sfa_platform`), `tokens.ts` (JWT HS256, `jose`), `password.ts` (argon2id из `node:crypto`), `rate-limit.ts`, `roles.ts` (роль → приложение), `commands.ts` (служебные команды) |
| `src/modules/projects/` | Клиенты и проекты (admin API): `routes.ts` (HTTP), `service.ts`, `access.ts` (кто что видит — первый рубеж), `repository.ts` (`tenant`/`project` под `sfa_app` с контекстом клиента), `platform/store.ts` (операции поверх клиентов под `sfa_platform`), `timezone.ts` (проверка пояса IANA) |
| `scripts/create-platform-admin.ts`, `scripts/reset-password.ts` | Служебные команды оператора (обёртки над `commands.ts`) |
| `Dockerfile` | Образ для окружений (0.9): исходники TS запускаются Node напрямую, без сборки; тот же образ выполняет миграции (`node packages/db/scripts/migrate.ts`) и служебные команды. Пользователь `node`, без root. Сборка из корня: `docker build -f apps/api/Dockerfile -t octosfa-api .` |
| `test/` | Помощники тестов: `LogSink` (pino в память), `global-setup.ts` + `db.ts` (Testcontainers: мигрированный шаблон, своя база на файл), `auth-fixture.ts` (пользователи всех ролей, API с подвижными часами; `access` — подмена правил `projects` для проверки одного RLS) |

## Правила

- Модули: `auth`, `projects`, `catalog`, `config`, `sync`, `visits`, `tasks`, `reports`. Модуль ходит к другому только через его публичный сервис, не в чужие таблицы.
- Модуль импортирует другой модуль только из `modules/<имя>/index.ts` — проверяет `src/modules/boundaries.test.ts`.
- Вход валидируется Zod; OpenAPI генерируется из Zod-схем и коммитится в `contracts/openapi/` (`mobile.yaml`, `admin.yaml`). Маршрут попадает в документ по префиксу: `SURFACES.mobile.prefix` или `SURFACES.admin.prefix`; остальное (health) — ни в один.
- Поменял схему или маршрут — перегенерируй: `pnpm --filter @sfa/api openapi && pnpm --filter @sfa/api-client generate`. Иначе красные `src/openapi.test.ts` и CI (`scripts/ci/contracts-check.sh`).
- `mobile.yaml` нельзя ломать: удалить эндпоинт, удалить или переименовать поле ответа (даже необязательное), сделать поле запроса обязательным, сменить тип — красный CI (`scripts/ci/openapi-compat.sh`, oasdiff против базового коммита). Добавлять эндпоинты и необязательные поля можно. Изменения `admin.yaml` CI только показывает.
- Ошибки 5xx клиент видит только как `{"message":"Internal server error","request_id":…}`; полная ошибка — в логе с тем же `request_id`. Ожидаемый отказ — ошибка с `statusCode` 4xx, её сообщение уходит клиенту как есть: не клади туда данные.
- Именованная схема (`.meta({ id: "Name" })`) попадает в `components/schemas` документа OpenAPI; имена уникальны во всём API.
- Схема БД и миграции живут в `@sfa/db`, логика конфигурации визита — в `@sfa/config`. Не дублируй их здесь.
- Каждое соединение с БД выставляет `tenant_id` и `project_id` сессии (RLS — второй рубеж после проверок в коде).
- Ошибки 5xx уходят в Sentry только через `ErrorReporter` (`deps.errors`); 4xx — нет. Не кладите в событие заголовки, тела и данные пользователя, кроме `id`. Новое секретное поле — добавьте и в `SECRET_KEYS` логгера, и в `SENSITIVE_KEY` `errors.ts`.
- Логи — pino, JSON, с `request_id` (тот же — в заголовке ответа `x-request-id`; безопасный входящий `x-request-id` сохраняется). Тела запросов и заголовки Fastify не логирует; не логируй их сам, `REDACT_PATHS` — страховка, а не разрешение. Новое секретное поле — добавь ключ в `SECRET_KEYS`.
- Защищённый маршрут: `preHandler: auth.guard("mobile" | "admin", { platformAdmin? })`, пользователь — `currentUser(request)` из `modules/auth/index.ts` (id, Platform admin, членства из access-токена). Токен одного приложения в другом не принимается.
- Пул `sfa_platform` открывает только модуль `auth` (`openAuthDatabase`); `main.ts` получает его оттуда и передаёт платформенной части `projects`. Импортировать `@sfa/db/platform` могут только `modules/auth/**` и `modules/projects/platform/**` (правило Biome). Таблицы `device`, `auth_session`, `refresh_token` и запись в `user` — только через `modules/auth/store.ts`; `tenant` и `project` — только через `modules/projects`.
- `projects`: список и создание клиентов — `sfa_platform`; всё внутри клиента — `sfa_app` с контекстом клиента. Platform admin видит всех; Project admin, наблюдатель и супервайзер — только проекты своих членств. Чужой или невидимый клиент/проект — 404, не своё действие (создание) — 403, занятое название — 409. Название проекта для ответа входа в мобилку `auth` берёт у `projects` (`projectDirectory`), а не из таблицы.
- Ожидаемые отказы `auth` отвечают `ErrorResponse` (`statusCode`, `error`, `message`) и не раскрывают, существует ли email. В логи — события `auth.*` с `user_id`/`session_id`, без email, паролей и токенов.
- Лимит попыток входа — в памяти процесса: один процесс API на окружение. Несколько процессов — сначала общий счётчик (Valkey).
- От `apps/*` не зависит.
- Чувствительно: auth, RLS, sync/outbox, мобильный OpenAPI (см. корневой `CLAUDE.md`).

## Команды

```sh
pnpm --filter @sfa/api lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/api format      # применить форматирование
pnpm --filter @sfa/api typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/api test        # Vitest + Testcontainers (нужен Docker) + coverage/lcov.info
pnpm --filter @sfa/api openapi     # contracts/openapi/{mobile,admin}.yaml из Zod-схем
pnpm --filter @sfa/api start       # API против локального окружения (корневой .env; pnpm infra:up и db:migrate до этого)
curl -i localhost:3000/health

# Служебные команды (через sfa_platform, DATABASE_URL_PLATFORM; пароль — только из env или stdin)
pnpm --filter @sfa/api auth:create-platform-admin                   # PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD[, PLATFORM_ADMIN_NAME]; идемпотентна
NEW_PASSWORD=… pnpm --filter @sfa/api auth:reset-password <email>   # или пароль в stdin; отзывает все сессии пользователя
```

Переменные окружения:

| Переменная | По умолчанию | Что |
|---|---|---|
| `DATABASE_URL_APP` | обязательна | роль `sfa_app` |
| `DATABASE_URL_PLATFORM` | обязательна | роль `sfa_platform`: модуль `auth` и платформенная часть `projects` |
| `JWT_SECRET` | обязательна | ключ HS256 access-токенов, ≥ 32 символов |
| `ADMIN_ORIGIN` | — | единственный origin для CORS админки (`https://admin…`); не задан — CORS выключен |
| `LOGIN_LIMIT_PER_EMAIL`, `LOGIN_LIMIT_PER_IP`, `LOGIN_LIMIT_WINDOW_SECONDS` | `5`, `20`, `900` | неудачных входов за окно до 429 |
| `TRUST_PROXY` | `false` | `true` за обратным прокси: IP клиента из `X-Forwarded-For` |
| `SENTRY_DSN` | — | Sentry API; не задан — отчёты об ошибках выключены (локально, тесты) |
| `SENTRY_ENVIRONMENT` | `local` | окружение в Sentry (`staging`) |
| `SENTRY_RELEASE` | — | версия кода; в образе — sha коммита (`--build-arg SENTRY_RELEASE`) |
| `HOST`, `PORT`, `LOG_LEVEL` | `0.0.0.0`, `3000`, `info` | `PORT=0` — случайный свободный порт (тесты) |

Проверка совместимости локально (нужен [oasdiff](https://github.com/oasdiff/oasdiff), `brew install oasdiff`):

```sh
scripts/ci/openapi-compat.sh main                       # из корня репозитория
pnpm test:scripts                                       # фикстуры «до/после» scripts/ci/fixtures/openapi-compat
```
