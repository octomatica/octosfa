# apps/worker — @sfa/worker

Фоновые задачи ([RFC-3](../../docs/rfc/0003-architecture-and-process.md)): витрины отчётов ([RFC-5](../../docs/rfc/0005-reporting.md), [ADR-0062](../../docs/adr/0062-report-marts-and-outbox.md), [ADR-0064](../../docs/adr/0064-mart-worker.md)); дальше — превью фото (5.6) и выгрузки (5.9) на BullMQ + Valkey, сроки хранения.

**Статус:** витрины из `rpt_outbox` (5.2). BullMQ и Valkey воркер пока не использует.

## Что внутри

| Путь | Что |
|---|---|
| `bin/worker.ts`, `src/main.ts` | процесс: конфигурация (`src/config.ts`), пул `sfa_app`, health-check (`src/health.ts`, `GET /health` на `127.0.0.1:HEALTH_PORT`), цикл с первичным наполнением |
| `src/marts/worker.ts` | цикл: `LISTEN rpt_outbox` + опрос раз в `POLL_SECONDS` (5 с); первичное наполнение в первом раунде; раунды, пока есть что делать; сбой проекта не останавливает остальные; лог и Sentry по сбоям |
| `src/marts/outbox.ts` | пачка событий проекта: блокировка проекта, `FOR UPDATE SKIP LOCKED`, слияние по виду, точка сохранения на группу, повтор сломанного события с паузой |
| `src/marts/refresh.ts` | SQL обработчиков: что каждое событие перечитывает из рабочих таблиц и пишет в `rpt` (ADR-0064 п. 3); последние цены точек `refreshLastPrices` (ADR-0068) |
| `src/marts/rebuild.ts`, `src/rebuild-cli.ts`, `bin/rebuild-reports.ts` | `rebuild-reports` по дням; контексты проектов; признак «витрины не наполнялись» |
| `src/errors.ts`, `src/logger.ts` | Sentry (теги `job`, `tenant`, `project`, `service=worker`), pino |
| `test/` | Testcontainers: один Postgres на прогон, своя база на файл; `createWorld` и `add*` пишут рабочие строки владельцем, как их оставил бы API |

## Правила

- Делит код и базу с API через `packages/*`; от `apps/*` не зависит. Образ — общий с API (`apps/api/Dockerfile`), команда `node apps/worker/bin/worker.ts`.
- Пишет витрины только ролью `sfa_app` с контекстом проекта (`withContext`), как API. Без контекста — только функции `rpt_outbox_pending_projects` и `rpt_project_contexts` (идентификаторы).
- Источник правды — `rpt_outbox` и рабочие таблицы, не Valkey. Обработчик идемпотентен: перечитывает текущее состояние и заменяет строки витрины целиком; повтор, порядок и лишнее событие ничего не ломают.
- Строки визита в витринах удаляются и вставляются под блокировкой проекта (`projectLock`): без неё два воркера оставили бы дубли в `fact_answer`. Новый писатель витрин берёт её же.
- `rpt.last_price` — синхронизируемая витрина (`change_seq`, поток `last_prices`, [ADR-0068](../../docs/adr/0068-last-prices-stream.md)): пишется только при изменении строки, под блокировкой `change_seq` проекта, взятой после блокировки витрин (писатели API блокировку витрин не берут). При старте воркер наполняет её у проектов, где её ещё нет.
- Новый вид события — обработчик в `apply` (`outbox.ts`), строка в таблице ADR-0064 п. 3, тест в `outbox.test.ts`; изменение формата витрины — миграция + `rebuild-reports --all` после выкатки.
- В лог — идентификаторы, счётчики и SQLSTATE; никаких значений ответов, имён и строк подключения.
- Задачи идемпотентны и могут быть пересозданы из БД: у Valkey нет восстановления на момент времени.
- Удаление данных и сроки хранения — чувствительные изменения.

## Переменные

| Имя | Что |
|---|---|
| `DATABASE_URL_APP` | `sfa_app`, обязательна, секрет |
| `HEALTH_PORT` | порт health-check на `127.0.0.1`, по умолчанию 3001 |
| `POLL_SECONDS` | опрос очереди без `NOTIFY`, по умолчанию 5 |
| `LOG_LEVEL` | по умолчанию `info` |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` | как у API; без DSN Sentry выключен |

## Команды

```sh
pnpm --filter @sfa/worker start            # воркер (env из корневого .env)
pnpm --filter @sfa/worker rebuild-reports -- --project <id> [--from YYYY-MM-DD]   # или --all
pnpm --filter @sfa/worker lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/worker format      # применить форматирование
pnpm --filter @sfa/worker typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/worker test        # Vitest + Testcontainers (нужен Docker) + coverage/lcov.info
```
