# apps/api — @sfa/api

Fastify-API, модульный монолит ([RFC-3](../../docs/rfc/0003-architecture-and-process.md)). Протокол синхронизации — [RFC-1](../../docs/rfc/0001-offline-sync.md).

**Статус:** пусто. Каркас — задача 0.5, аутентификация — 0.6.

## Правила

- Модули: `auth`, `projects`, `catalog`, `config`, `sync`, `visits`, `tasks`, `reports`. Модуль ходит к другому только через его публичный сервис, не в чужие таблицы.
- Вход валидируется Zod; OpenAPI генерируется из Zod-схем и коммитится в `contracts/openapi/` (`mobile.yaml`, `admin.yaml`).
- Схема БД и миграции живут в `@sfa/db`, логика конфигурации визита — в `@sfa/config`. Не дублируй их здесь.
- Каждое соединение с БД выставляет `tenant_id` и `project_id` сессии (RLS — второй рубеж после проверок в коде).
- Логи — pino, JSON, с `request_id`; без персональных данных и токенов.
- От `apps/*` не зависит.
- Чувствительно: auth, RLS, sync/outbox, мобильный OpenAPI (см. корневой `CLAUDE.md`).

## Команды

```sh
pnpm --filter @sfa/api lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/api format      # применить форматирование
pnpm --filter @sfa/api typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/api test        # Vitest + отчёт coverage/lcov.info (порог — по строкам изменений, в CI)
```

Интеграционные тесты (Vitest + Testcontainers, реальный Postgres) появятся вместе с каркасом (0.5).
