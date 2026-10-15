# packages/db — @sfa/db

Drizzle-схема, SQL-миграции (drizzle-kit), роли и RLS-политики ([RFC-0](../../docs/rfc/0000-domain-model.md) §«Тенантность и доступ», [RFC-3](../../docs/rfc/0003-architecture-and-process.md), [ADR-0001](../../docs/adr/0001-rls-session-context.md), [ADR-0003](../../docs/adr/0003-tenant-project-fields-and-timezones.md)).

## Что внутри

| Путь | Что |
|---|---|
| `src/schema.ts` | Таблицы Drizzle: `tenant`, `project`, `user` (глобальный, без `tenant_id`), `project_membership` |
| `drizzle/` | Миграции. Таблицы — генерирует drizzle-kit из схемы; роли, `GRANT`, RLS — рукописные (`*_rls.sql`) |
| `src/app.ts` | `createAppDatabase` — пул `sfa_app`; запросы только через `withContext(ctx, fn)` |
| `src/platform.ts` | `createPlatformDatabase` — пул `sfa_platform`, экспорт только `@sfa/db/platform` |
| `src/migrate.ts`, `scripts/migrate.ts` | Применение миграций и паролей ролей |
| `src/gate.ts`, `scripts/migration-gate.ts`, `gate/seed.sql` | Гейт 6: миграции PR поверх схемы `main` с данными ([ADR-0005](../../docs/adr/0005-unowned-rfc-3-items.md)) |
| `test/` | Testcontainers: один Postgres на прогон, своя база на тестовый файл |

## Правила

- **Новая таблица с данными клиента — сразу с RLS + FORCE, политиками `USING` и `WITH CHECK`, строками обоих клиентов в `gate/seed.sql` и записью в списке прав `src/platform.test.ts`.** Табличные тесты `src/isolation.test.ts` и `src/platform.test.ts` падают, если что-то из этого забыто.
- Уровни контекста (ADR-0001): данные проекта — совпадают `tenant_id` и `project_id` (`sfa_current_project_id()`); таблицы уровня клиента (`project`, `project_membership`) — только `tenant_id`. Таблица без `tenant_id` — только явно глобальная (`GLOBAL_TABLES` в тесте изоляции) со своим тестом видимости.
- Контекст — только через `withContext` (`set_config(..., true)` = `SET LOCAL`). Нет контекста — нет строк.
- `sfa_platform`: только перечисленные в ADR-0001 таблицы и действия. Импортируют её пул только `apps/api/src/modules/auth/**` и `apps/api/src/modules/projects/platform/**` — правило `noRestrictedImports` в корневом `biome.json`. Расширение — PR с меткой `sensitive`.
- Обе роли без `SUPERUSER` и `BYPASSRLS`; создаются миграцией без пароля (`NOLOGIN`), пароль — из секрета окружения при `db:migrate`. Миграции — ролью-владельцем схемы, приложение ей не пользуется.
- Миграции обратно совместимы с предыдущей версией API: expand → migrate → contract. Применённые в `main` миграции не меняются — только новая миграция (гейт 6 это проверяет).
- Владелец схемы тоже под FORCE RLS: миграция, переносящая данные, увидит строки, только если у владельца есть `BYPASSRLS` или она временно выставит контекст. Решать в задаче, где такая миграция появится.
- Чувствительно: миграции, меняющие или удаляющие данные; роли, `GRANT`, RLS-политики.

## Команды

```sh
pnpm --filter @sfa/db lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/db format      # применить форматирование
pnpm --filter @sfa/db typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/db test        # Vitest + Testcontainers (нужен Docker) + coverage/lcov.info

pnpm --filter @sfa/db db:generate --name <name>            # миграция из изменений src/schema.ts
pnpm --filter @sfa/db db:generate --custom --name <name>   # пустая рукописная миграция (RLS, GRANT)
pnpm --filter @sfa/db db:migrate  # миграции; env: DATABASE_URL (владелец), SFA_APP_DB_PASSWORD,
                                  # SFA_PLATFORM_DB_PASSWORD; локально читает корневой .env
DATABASE_URL=<владелец ПУСТОЙ базы> pnpm --filter @sfa/db db:gate --base <checkout main>/packages/db
```

Приложение подключается `DATABASE_URL_APP` (`sfa_app`) и `DATABASE_URL_PLATFORM` (`sfa_platform`), см. `.env.example`.
