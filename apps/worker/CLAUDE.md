# apps/worker — @sfa/worker

Фоновые задачи ([RFC-3](../../docs/rfc/0003-architecture-and-process.md)): витрины отчётов ([RFC-5](../../docs/rfc/0005-reporting.md), [ADR-0062](../../docs/adr/0062-report-marts-and-outbox.md), [ADR-0064](../../docs/adr/0064-mart-worker.md)), превью фото на BullMQ + Valkey ([ADR-0067](../../docs/adr/0067-photo-thumbnails-and-photo-report-api.md)), выгрузки в Excel и ZIP ([ADR-0076](../../docs/adr/0076-report-exports.md)), сроки хранения ([ADR-0086](../../docs/adr/0086-photo-retention.md)), алерты ([ADR-0092](../../docs/adr/0092-alerts-in-sentry.md)), push-уведомления ([ADR-0116](../../docs/adr/0116-push-notifications.md), [ADR-0117](../../docs/adr/0117-push-worker.md)), передача заказов коннектору ([ADR-0134](../../docs/adr/0134-order-connectors-webhook.md)).

**Статус:** витрины из `rpt_outbox` (5.2), превью 400 px (5.6), выгрузки (5.9), сроки хранения (7.4, мессенджер — M.6, токены push — P.3, журнал координат — L.4), алерты (7.1), отправка push (P.3, тексты и проверки получателя — P.4, проверка телефона `send-test-push` — P.7), передача заказов вебхуком (O.8).

## Что внутри

| Путь | Что |
|---|---|
| `bin/worker.ts`, `src/main.ts` | процесс: конфигурация (`src/config.ts`), пул `sfa_app`, health-check (`src/health.ts`, `GET /health` на `127.0.0.1:HEALTH_PORT`), цикл с первичным наполнением |
| `src/marts/worker.ts` | цикл: `LISTEN rpt_outbox` + опрос раз в `POLL_SECONDS` (5 с); первичное наполнение в первом раунде; раунды, пока есть что делать; сбой проекта не останавливает остальные; лог и Sentry по сбоям |
| `src/marts/outbox.ts` | пачка событий проекта: блокировка проекта, `FOR UPDATE SKIP LOCKED`, слияние по виду, точка сохранения на группу, повтор сломанного события с паузой |
| `src/marts/refresh.ts` | SQL обработчиков: что каждое событие перечитывает из рабочих таблиц и пишет в `rpt` (ADR-0064 п. 3); последние цены точек `refreshLastPrices` (ADR-0068) |
| `src/marts/rebuild.ts`, `src/rebuild-cli.ts`, `bin/rebuild-reports.ts` | `rebuild-reports` по дням; контексты проектов; признак «витрины не наполнялись» |
| `src/thumbs/` | превью (ADR-0067; фото чатов — ADR-0106 п. 7: событие `chat_photo_uploaded`, задача `chat-{id}`, `makeChatThumbnail` ставит `chat_attachment.thumb_at`): `queue.ts` — очередь `thumbs` (BullMQ, `jobId` = фото) и её обработчик, `job.ts` — задача (строка `fact_photo`, оригинал, SHA-256, sharp, отметка `thumb_at` под `projectLock`), `image.ts` — ключ `_400` и sharp, `files.ts` — хранилище S3 (чтение потоком, загрузка multipart, удаление пачкой `remove`) |
| `src/exports/` | выгрузки (ADR-0076): `queue.ts` — очередь `exports` (`jobId` = выгрузка), диспетчер (опрос `report_export_pending` раз в 2 с) и обработчик; `job.ts` — задача (строка `report_export`, статус, прогресс, пульс, ключ `exports/…`); `query.ts` — сохранённый API запрос под `sfa_app` курсором с `statement_timeout`; `excel.ts` — ExcelJS потоком: лист на каждый вид отчёта (имя дал API; каждый лист — свой курсор, лимит строк и прогресс — на весь файл), затем «Parameters» (имена листов, столбцов и строки параметров написал API на языке запроса; свои тексты — лист «Parameters», строка «Rows», статус визита, «N photos» — воркер пишет на языке `report_export.locale`, ADR-0094 п. 8); `zip.ts` — yazl, имена `дата_точка_вопрос_N.jpg` |
| `src/retention/` | сроки хранения (ADR-0086): раз в `RETENTION_INTERVAL_MINUTES` и при старте по проектам — фото с истёкшим `expires_at` пачками по 200 (сначала `files.remove` оригинала и `_400`, потом `photo.deleted_at` и пересборка `fact_photo` под `projectLock`), фото-примеры задач (под блокировкой `change_seq`), строки `report_export` (30 дней после срока файла) и `visit_rejection` (12 месяцев); мессенджер (M.6, [ADR-0104](../../docs/adr/0104-messenger-retention.md)) — сообщения с истёкшим сроком пачками по 1000 (текст и карточка стираются, `deleted_at`, их файлы истекают сразу), затем фото и файлы чатов пачками по 200 (сначала объект и `_400`, потом `deleted_at`); журнал координат (L.4, [ADR-0124](../../docs/adr/0124-lazy-location-log.md) п. 10) — точки старше `location_retention_days` проекта по времени замера пачками по 5000, и при выключенном журнале |
| `src/alerts/` | алерты (ADR-0092): `thresholds.ts` — пороги Г1 одним запросом на проект под `sfa_app` (`outbox_lag`, `export_stuck`, `photo_pending`, `rejected_share` от 20 загрузок); `alerts.ts` — задача сразу и раз в 5 мин: пересечённый порог — предупреждение в Sentry раз в 6 ч, пока не вернётся в норму (окно — таблица `alert_sent`, [ADR-0123](../../docs/adr/0123-alert-window-in-database.md)); затем check-in монитора `worker`: `ok` или `error`, если цикл витрин или сроков хранения молчит или база не читается |
| `src/push/` | push (ADR-0116, ADR-0117): `outbox.ts` — раздача `push_outbox` (`LISTEN push_outbox` + опрос 30 с; пачка проекта удаляется `DELETE … RETURNING` и в той же транзакции ставится задание на получателя; старше часа — удаляются неотправленными; без отправителя — все удаляются); `queue.ts` — очередь `push` (id `push-{строка}-{получатель}`, у `sync` — `sync-{проект}-{пользователь}-{окно 2 мин}` с запуском в конце окна, завершённые помнятся час), задание: устройства из `push_devices` в контексте проекта, запрос на токен, стирание ушедшего токена, повтор 429/5xx без повторной отправки получившим (`done`), алерт неверного ключа раз в час; `fcm.ts` — клиент FCM HTTP v1 (JWT сервисного аккаунта → токен доступа, кэш, разбор ответов); `message.ts` — данные задания и сборщик сообщения (P.3 — `sync`); `stats.ts` — счётчики, строка `push: stats` раз в 5 мин; `test-push.ts`, `bin/send-test-push.ts` — проверочное уведомление на устройства пользователя (P.7, [ADR-0121](../../docs/adr/0121-push-acceptance.md)) |
| `src/orders/` | передача заказов (O.8, ADR-0134): `connector.ts` — интерфейс коннектора (`send`; `fetchStatus`, `loadDirectories` — сигнатуры) и «Нет»; `webhook.ts` — «Вебхук»: тело по `contracts/order-webhook.schema.json`, подпись `X-Sfa-Signature`, 30 с, без редиректов, отказ специальным адресам в `lookup`; `payload.ts` — тело заказа из рабочих таблиц; `transfer.ts` — попытка: захват по времени задания с арендой 120 с, запись результата только при той же аренде, паузы `RETRY_DELAYS_MINUTES` (10 попыток ≈ 24 ч); `queue.ts` — очередь `order-transfers` (`jobId` = заказ и время), диспетчер (опрос `sales_order_transfer_due` раз в 5 с) и обработчик; `reseal.ts`, `bin/reseal-connector-secrets.ts` — перешифрование секретов текущим ключом |
| `src/errors.ts`, `src/logger.ts` | Sentry (теги `job`, `tenant`, `project`, `service=worker`; `scrubEvent` вычищает email, токены и параметры упавшего запроса Drizzle из текста ошибок, #38), pino (сериализатор `err` тем же `scrubText` и без полей `params`/`detail`, #291) |
| `test/` | Testcontainers: один Postgres на прогон, своя база на файл; `createWorld` и `add*` пишут рабочие строки владельцем, как их оставил бы API; `storage.ts` — MinIO и Valkey для тестов превью |

## Правила

- Делит код и базу с API через `packages/*`; от `apps/*` не зависит. Образ — общий с API (`apps/api/Dockerfile`), команда `node apps/worker/bin/worker.ts`.
- Пишет витрины только ролью `sfa_app` с контекстом проекта (`withContext`), как API. Без контекста — только функции `rpt_outbox_pending_projects` и `rpt_project_contexts` (идентификаторы).
- Источник правды — `rpt_outbox` и рабочие таблицы, не Valkey. Обработчик идемпотентен: перечитывает текущее состояние и заменяет строки витрины целиком; повтор, порядок и лишнее событие ничего не ломают.
- Строки визита в витринах удаляются и вставляются под блокировкой проекта (`projectLock`): без неё два воркера оставили бы дубли в `fact_answer`. Новый писатель витрин берёт её же.
- `rpt.last_price` — синхронизируемая витрина (`change_seq`, поток `last_prices`, [ADR-0068](../../docs/adr/0068-last-prices-stream.md)): пишется только при изменении строки, под блокировкой `change_seq` проекта, взятой после блокировки витрин (писатели API блокировку витрин не берут). При старте воркер наполняет её у проектов, где её ещё нет.
- Новый вид события — обработчик в `apply` (`outbox.ts`), строка в таблице ADR-0064 п. 3, тест в `outbox.test.ts`; изменение формата витрины — миграция + `rebuild-reports --all` после выкатки.
- В лог — идентификаторы, счётчики и SQLSTATE; никаких значений ответов, имён и строк подключения.
- Задачи идемпотентны и могут быть пересозданы из БД: у Valkey нет восстановления на момент времени. Превью ставит в очередь воркер витрин после фиксации пачки с `photo_completed`; потерянные — `rebuild-reports --thumbs`. Выгрузки ставит диспетчер из `report_export` (`queued` и `running` без пульса 15 мин), поэтому потеря Valkey их не теряет.
- Отметки превью (`thumb_at`, `sha256_mismatch`) — знание о хранилище, а не о рабочих таблицах: удаление и вставка строк `fact_photo` переносят их (`replacePhotos`). Новый писатель `fact_photo` — так же.
- Выгрузка выполняет только SQL, который сохранил API (`report_export.job`), под `sfa_app` с контекстом её проекта и только на чтение; свой SQL по параметрам пользователя воркер не строит. Текст и параметры уходят драйверу как есть (`DECLARE … CURSOR FOR`), без разбора `$n`. Отказы по сути (`too_many_rows`, `too_heavy`) не повторяются; прочее — 3 попытки, затем `failed`. Запусков выгрузки не больше `EXPORT_MAX_RUNS` (3) с учётом перезапусков после падения процесса: следующий захват ставит `failed`/`stopped`.
- Файлы выгрузок не удаляет воркер: их удаляет правило жизненного цикла бакета на `exports/` (ADR-0076 п. 9).
- Сроки хранения: сначала файлы в бакете, потом отметка `deleted_at` — сбой между шагами повторяется безопасно, отметки без удалённого файла не бывает. `fact_photo.deleted_at` копируется из `photo.deleted_at`, пересборка визита отметку не теряет. Без хранилища фото не удаляются (предупреждение при старте).
- Push (ADR-0117): токены — только через функции миграции 0043 (`push_devices` в контексте проекта и только членам, `push_token_unregistered`, `push_tokens_expire`), таблицу `device` воркер не читает. Токены и тексты уведомлений не пишутся в журнал, Sentry и тексты ошибок. Неверный ключ (401/403) токены не стирает. Сборщик (`compose.ts`, ADR-0118) перечитывает задачу или сообщение в задании, проверяет получателя (участник чата, роль мессенджера, мессенджер и вид чата включены, не автор), собирает текст на языке устройства (`texts.ts`) и данные по контракту `contracts/push.schema.json` (`@sfa/config`); настройки устройства: `tasks: false` — вместо видимого `sync`, `chat_messages: false` — без сообщений чатов. Новый вид уведомления — значение `push_kind`, вариант контракта, ветка в `compose.ts` и тест в `compose.test.ts`.
- Передача заказов (ADR-0134): расписание — `sales_order.transfer_next_at`, не Valkey; задание BullMQ без своих повторов, следующую попытку ставит запись результата. Писатель `transfer_*` — только при своей аренде (`transfer_next_at` = время захвата); «Повторить» API сбрасывает серию, идущая попытка тогда ничего не пишет. Секрет открывается только в памяти задания: секрет, адрес, тело и ответ получателя не пишутся в журнал, Sentry и `transfer_error`. Новый коннектор — файл в `src/orders/` за интерфейсом `OrderConnector` и значение `order_connector_kind`.
- Удаление данных и сроки хранения — чувствительные изменения.
- Новый долгий цикл процесса добавляется в `loops` задачи алертов (`main.ts`) со своим порогом молчания; новый порог — в `thresholds.ts`, строка в таблице ADR-0092 п. 3 и в [runbook](../../docs/runbooks/worker-failure.md). Монитор cron на бесплатном плане Sentry один — `worker`; отдельные check-in — только вместе с платным планом (ADR-0092 п. 6). Правила писем и проверка доступности — в Sentry, по [runbook](../../docs/runbooks/sentry-alerts.md).

## Переменные

| Имя | Что |
|---|---|
| `DATABASE_URL_APP` | `sfa_app`, обязательна, секрет |
| `HEALTH_PORT` | порт health-check на `127.0.0.1`, по умолчанию 3001 |
| `POLL_SECONDS` | опрос очереди без `NOTIFY`, по умолчанию 5 |
| `LOG_LEVEL` | по умолчанию `info` |
| `REDIS_URL` | Valkey очередей превью, выгрузок и push; без него (или без хранилища) превью и выгрузки выключены (выгрузки ждут в `queued`), витрины работают |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET_PHOTOS`, `S3_FORCE_PATH_STYLE`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | хранилище фото, как у API (ключ — секрет); бакет и ключи — все или ничего |
| `FCM_SERVICE_ACCOUNT_JSON` | JSON ключа сервисного аккаунта Firebase (`project_id`, `client_email`, `private_key`, `token_uri`), секрет; без него или без `REDIS_URL` push выключен (строка `warn` при старте, события `push_outbox` удаляются неотправленными) |
| `CONNECTOR_SECRET_KEY`, `CONNECTOR_SECRET_KEY_PREVIOUS` | ключ секретов вебхуков (32 байта base64, как у API) и прежний — только на время смены ([runbook](../../docs/runbooks/connector-secret.md)), секреты; без ключа или без `REDIS_URL` заказы не передаются (строка `warn` при старте, ждут в `pending`) |
| `CONNECTOR_ALLOW_PRIVATE_ADDRESSES` | `true` — вебхук может идти на loopback и частные адреса (локальная работа, тесты), по умолчанию `false` |
| `RETENTION_INTERVAL_MINUTES` | период задачи сроков хранения, 1–1440, по умолчанию 60 |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` | как у API; без DSN Sentry выключен |

## Команды

```sh
pnpm --filter @sfa/worker start            # воркер (env из корневого .env)
pnpm --filter @sfa/worker rebuild-reports -- --project <id> [--from YYYY-MM-DD]   # или --all
pnpm --filter @sfa/worker rebuild-reports -- --thumbs --all   # поставить недостающие превью (нужен REDIS_URL)
pnpm --filter @sfa/worker send-test-push -- --user <email> [--project <id>]   # проверочный push на телефоны пользователя (нужен FCM_SERVICE_ACCOUNT_JSON); на staging — docker exec в контейнер воркера
pnpm --filter @sfa/worker reseal-connector-secrets   # перешифровать секреты вебхуков текущим ключом после смены CONNECTOR_SECRET_KEY; на staging — docker exec в контейнер воркера
pnpm --filter @sfa/worker lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/worker format      # применить форматирование
pnpm --filter @sfa/worker typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/worker test        # Vitest + Testcontainers: Postgres, MinIO, Valkey (нужен Docker) + coverage/lcov.info
```
