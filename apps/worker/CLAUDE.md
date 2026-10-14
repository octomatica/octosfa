# apps/worker — @sfa/worker

Фоновые задачи на BullMQ + Valkey ([RFC-3](../../docs/rfc/0003-architecture-and-process.md)): витрины (`marts`, [RFC-5](../../docs/rfc/0005-reporting.md)), превью фото (`photos`, sharp → B2), выгрузки (`exports`, ExcelJS), сроки хранения (`retention`).

**Статус:** пусто.

## Правила

- Делит код и базу с API через `packages/*`; от `apps/*` не зависит.
- Задачи идемпотентны и могут быть пересозданы из БД: у Valkey нет восстановления на момент времени.
- Удаление данных и сроки хранения — чувствительные изменения.

## Команды

```sh
pnpm --filter @sfa/worker lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/worker format      # применить форматирование
pnpm --filter @sfa/worker typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/worker test        # Vitest + отчёт coverage/lcov.info (порог — по строкам изменений, в CI)
```
