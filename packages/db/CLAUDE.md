# packages/db — @sfa/db

Drizzle-схема, SQL-миграции (drizzle-kit), RLS-политики ([RFC-0](../../docs/rfc/0000-domain-model.md), [RFC-3](../../docs/rfc/0003-architecture-and-process.md)).

**Статус:** пусто. Первые таблицы и RLS — задача 0.4.

## Правила

- RLS включается с `FORCE`; приложение подключается отдельной ролью без суперпользователя.
- Миграции обратно совместимы с предыдущей версией API: expand → migrate → contract.
- Изоляция клиентов покрыта тестом: запрос под чужим клиентом не видит данных.
- Чувствительно: миграции, меняющие или удаляющие данные; RLS-политики.

## Команды

```sh
pnpm --filter @sfa/db lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/db format      # применить форматирование
pnpm --filter @sfa/db typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/db test        # Vitest + отчёт coverage/lcov.info (порог — по строкам изменений, в CI)
```

Тесты с реальным Postgres (Vitest + Testcontainers) появятся в задаче 0.4.
