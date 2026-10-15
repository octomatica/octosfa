# apps/api — @sfa/api

Fastify-API, модульный монолит ([RFC-3](../../docs/rfc/0003-architecture-and-process.md)). Протокол синхронизации — [RFC-1](../../docs/rfc/0001-offline-sync.md).

**Статус:** каркас (задача 0.5): конфигурация, логи, health-check, генерация OpenAPI. Маршрутов API ещё нет — аутентификация в 0.6.

## Что внутри

| Путь | Что |
|---|---|
| `src/config.ts` | Переменные окружения → `AppConfig` (Zod). Ошибка называет переменные, но не печатает значения |
| `src/logger.ts` | pino, JSON; `REDACT_PATHS` — пароли, токены, `Authorization`, cookie до 3 уровней вложенности |
| `src/app.ts` | `buildApp` — Fastify + Zod type provider, `request_id`, обработчик ошибок, поверхности `SURFACES` (`/api/mobile/v1`, `/api/admin/v1`) |
| `src/health.ts` | `GET /health`: 200 если Postgres отвечает (`AppDatabase.ping`, ≤ 2 с), иначе 503. Не входит в OpenAPI |
| `src/main.ts`, `bin/server.ts` | Запуск: конфигурация → пул `sfa_app` → `listen`; `bin/server.ts` — точка входа процесса (сигналы, код выхода) |
| `src/openapi.ts`, `scripts/openapi.ts` | Генерация `contracts/openapi/{mobile,admin}.yaml` (OpenAPI 3.0.3) |
| `src/modules/<имя>/index.ts` | Публичный сервис модуля; пока пустые |
| `test/` | Помощники тестов (`LogSink` — pino в память) |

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
- Логи — pino, JSON, с `request_id` (тот же — в заголовке ответа `x-request-id`; безопасный входящий `x-request-id` сохраняется). Тела запросов и заголовки Fastify не логирует; не логируй их сам, `REDACT_PATHS` — страховка, а не разрешение. Новое секретное поле — добавь ключ в `SECRET_KEYS`.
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
```

Переменные окружения: `DATABASE_URL_APP` (обязательна, роль `sfa_app`), `HOST` (`0.0.0.0`), `PORT` (`3000`; `0` — случайный свободный порт, для тестов), `LOG_LEVEL` (`info`).

Проверка совместимости локально (нужен [oasdiff](https://github.com/oasdiff/oasdiff), `brew install oasdiff`):

```sh
scripts/ci/openapi-compat.sh main                       # из корня репозитория
pnpm test:scripts                                       # фикстуры «до/после» scripts/ci/fixtures/openapi-compat
```
