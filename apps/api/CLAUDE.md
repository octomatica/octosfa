# apps/api — @sfa/api

Fastify-API, модульный монолит ([RFC-3](../../docs/rfc/0003-architecture-and-process.md)). Протокол синхронизации — [RFC-1](../../docs/rfc/0001-offline-sync.md).

**Статус:** каркас (0.5), аутентификация (0.6, [ADR-0002](../../docs/adr/0002-user-authentication.md), решения реализации — [ADR-0009](../../docs/adr/0009-auth-implementation-decisions.md)): вход, refresh с ротацией (прощение повтора после потерянного ответа — [ADR-0014](../../docs/adr/0014-refresh-retry-window.md)), устройства, роли, служебные команды; клиенты и проекты (0.10, [ADR-0003](../../docs/adr/0003-tenant-project-fields-and-timezones.md)); служебная команда «добавить пользователя в проект» (0.13, [ADR-0004](../../docs/adr/0004-slice-0-users-and-demo-data.md)); публикация шаблона визита (1.4); точки: импорт CSV/XLSX и назначение полевых сотрудников (1.5, ADR-0003, [ADR-0015](../../docs/adr/0015-slice-1-scope.md) В2); приём визита `PUT /visits/{uuid}` ([ADR-0017](../../docs/adr/0017-visit-upload-contract.md)), загрузка его фото ([ADR-0018](../../docs/adr/0018-photo-upload-responses.md)) и чтение визитов для админки (1.7); визиты в админке (1.11): список проекта с фильтрами по местной дате и автору, карточка с ответами по блокам и ссылками на фото; мобильный pull и скачивание конфига ([ADR-0019](../../docs/adr/0019-sync-pull-contract.md), 1.6); SKU, списки SKU и матрица импортом файла, ассортимент точки (2.5, [ADR-0030](../../docs/adr/0030-product-and-list-import.md)); черновик шаблона визита, публикация из него и сводка изменений (2.8, [ADR-0028](../../docs/adr/0028-config-draft.md)); приём визита со снимком SKU и контекстом условий (2.7, [ADR-0027](../../docs/adr/0027-visit-snapshot-and-context.md)).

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
| `src/modules/projects/` | Клиенты и проекты (admin API): `routes.ts` (HTTP), `service.ts`, `access.ts` (кто что видит — первый рубеж), `repository.ts` (`tenant`/`project`/`project_membership` под `sfa_app` с контекстом клиента), `platform/store.ts` (операции поверх клиентов под `sfa_platform`), `timezone.ts` (проверка пояса IANA) |
| `src/modules/catalog/` | Точки (admin API, 1.5): `routes.ts` (HTTP), `service.ts`, `access.ts` (Platform admin и Project admin проекта; наблюдатель и супервайзер — 403), `table.ts` (CSV/XLSX → строки), `outlet-rows.ts` (известные столбцы, атрибуты, ошибки строк), `merge.ts` (что строка меняет в точке), `timezone.ts` (пояс по координатам), `repository.ts` (`outlet`, `outlet_attribute`, `assignment` под `sfa_app` с контекстом проекта) |
| `src/modules/catalog/` (2.5) | SKU, списки и ассортимент (ADR-0030): `product-routes.ts` (HTTP), `product-service.ts`, `product-rows.ts` (файл SKU: столбцы, атрибуты, ошибки, что строка меняет), `list-rows.ts` (файл статического списка и правил матрицы), `product-repository.ts` (`product`, `product_attribute`, `product_list*`, `outlet_assortment` под `sfa_app`), `assortment.ts` (пересчёт ассортимента матриц одним SQL-запросом), `rows.ts` (общие коды ошибок строк, заголовки, `active`) |
| `src/modules/config/` | Версии конфигурации визита и черновик (admin API, 1.4, 2.8): `routes.ts` (`/projects/{projectId}/config-versions…`, `…/config-draft`, `…/config-draft/{revert,publish}`), `service.ts` (ревизии черновика, отмена, публикация черновика: проверки `checkPublication` из `@sfa/config` со справочниками `configCatalog`, номер версии, ссылка проекта на текущую, сводка `configChanges`), `repository.ts` (`config_version`, `config_draft` под `sfa_app` с контекстом проекта) |
| `src/modules/visits/` | Визиты и фото (RFC-1 «Синхронизация вверх», «Фото»): `routes.ts` (мобильные `PUT /visits/{uuid}`, `upload-url`, `complete`), `upload.ts` (приём визита), `accept.ts` (чистые части приёма: нормализация UUID, канонический JSON и хеш, местная дата, ключ фото, проверка контекста визита `checkContext`, хранимые ответы `storedAnswers`, сверка фото с ответами и SKU фото `photoProducts`), `service.ts` (фото), `repository.ts` (`visit`/`answer`/`photo` под `sfa_app` с контекстом проекта; чтение для админки — `reader` в `index.ts`), `storage.ts` (S3: presigned PUT на 15 минут с подписанным `content-type: image/jpeg` и, если размер известен, `content-length`; HEAD, DeleteObject, presigned GET на 15 минут для админки), `admin.ts` + `admin-routes.ts` (admin API визитов, 1.11: кто видит, курсор, карточка с шаблоном версии визита) |
| `src/modules/sync/` | Синхронизация вниз (RFC-1, ADR-0019): `routes.ts` (мобильные `POST /sync/pull`, `GET /config/{version}`; ETag и `If-None-Match`), `service.ts` (снимок pull: `repeatable read` + `read only`, страница 500, `scope_changed`, версия потока `OUTLETS_STREAM_VERSION`), `cursor.ts` (base64url `{v, seq, scope}`), `device-time.ts` (заголовок `X-Device-Time`: обязательный для визита, необязательный для pull и конфига) |
| `scripts/create-platform-admin.ts`, `scripts/reset-password.ts`, `scripts/add-project-member.ts` | Служебные команды оператора (обёртки над `commands.ts`) |
| `scripts/generate-demo-data.ts` | Точки демо-набора `demo/outlets.{csv,xlsx}` с фиксированным seed (`pnpm --filter @sfa/api demo:generate`, 1.12); импорт и публикацию демо-набора проверяет `src/demo-data.test.ts` ([demo/README.md](../../demo/README.md)) |
| `scripts/check-photo-storage.ts` | HEAD бакета фото теми же `S3_*`, что у API; шаг `storage-check` деплоя staging ([infra/CLAUDE.md](../../infra/CLAUDE.md#staging)) |
| `Dockerfile` | Образ для окружений (0.9): исходники TS запускаются Node напрямую, без сборки; тот же образ выполняет миграции (`node packages/db/scripts/migrate.ts`) и служебные команды. Пользователь `node`, без root. Сборка из корня: `docker build -f apps/api/Dockerfile -t octosfa-api .` |
| `test/` | Помощники тестов: `LogSink` (pino в память), `global-setup.ts` + `db.ts` (Testcontainers: мигрированный шаблон, своя база на файл), `auth-fixture.ts` (пользователи всех ролей, API с подвижными часами; `access` — подмена правил `projects` для проверки одного RLS; `storage`, `start` — хранилище фото и начало часов), `minio.ts` (MinIO в контейнере, образ из `infra/compose.yaml`), `visits-fixture.ts` (принятые визиты с фото в двух клиентах) |
| `src/modules/catalog/visit-outlets.ts`, `src/modules/catalog/visit-products.ts`, `src/modules/catalog/sync-outlets.ts`, `src/modules/config/documents.ts` | Чтение для других модулей внутри их транзакции (`visitOutlets`: пояс точки и «назначена ли сейчас или раньше», `describe` — код, название, адрес и пояс точек для админки; `visitProducts`: какие SKU снимка есть в проекте, деактивированные тоже; `syncOutlets`: страница точек сотрудника по `change_seq` и отпечаток области; `configDocuments`: документ опубликованной версии, версия с id строки, номер текущей) |
| `src/modules/catalog/publication-catalog.ts` | `configCatalog` для `config`: ключи активных `outlet_attribute`, `product_attribute` и `product_list` проекта — справочники проверок публикации (ADR-0026 п. 3) |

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
- Пул `sfa_platform` открывает только модуль `auth` (`openAuthDatabase`); `main.ts` получает его оттуда и передаёт платформенной части `projects`. Импортировать `@sfa/db/platform` могут только `modules/auth/**` и `modules/projects/platform/**` (правило Biome). Таблицы `device`, `auth_session`, `refresh_token` и запись в `user` — только через `modules/auth/store.ts`; `tenant`, `project` и запись в `project_membership` — только через `modules/projects`.
- `projects`: список и создание клиентов — `sfa_platform`; всё внутри клиента — `sfa_app` с контекстом клиента. Platform admin видит всех; Project admin, наблюдатель и супервайзер — только проекты своих членств. Чужой или невидимый клиент/проект — 404, не своё действие (создание) — 403, занятое название — 409. Название проекта для ответа входа в мобилку `auth` берёт у `projects` (`projectDirectory`), а не из таблицы. Admin-маршруты других модулей под `/projects/{projectId}/…` узнают клиента проекта и роль пользователя через `projects.adminScope` (`undefined` → 404).
- `catalog`: импорт точек ([RFC-0](../../docs/rfc/0000-domain-model.md) §«Справочники проекта», ADR-0003):
  - файл приходит JSON-ом в base64 (`format`: `csv` | `xlsx`, ≤ 10 МБ, ≤ 20 000 строк); CSV — UTF-8, разделитель `,`, `;` или табуляция по строке заголовка; XLSX — первый лист через ExcelJS; все значения читаются как строки (код `00123` не становится числом);
  - известные столбцы — `OUTLET_COLUMNS` в `outlet-rows.ts` (регистр и пробелы в заголовке не важны, перечислены в описании `ImportOutletsRequest` в `admin.yaml`, админка сверяет с ним шаблон); остальные столбцы — атрибуты: ключ и название `outlet_attribute` = заголовок;
  - upsert по `external_code`: столбца нет в файле — значение не меняется, пустая ячейка — очищает (пустой атрибут удаляется у точки); точка без изменений не записывается, чтобы не трогать `change_seq` (RFC-1); `active` = `false` деактивирует;
  - пояс: из файла (форма IANA `hasIanaShape` и `pg_timezone_names`, как у проекта); нет столбца `timezone` и координаты не менялись — сохранённый пояс остаётся; иначе по координатам (`@photostructure/tz-lookup`, офлайн, неточен у границ на несколько км), иначе пояс проекта;
  - строка с ошибкой пропускается целиком, остальные пишутся одной транзакцией; два импорта одного проекта идут по очереди (`lockChangeSeq` — та же блокировка, что у назначений, ADR-0019 п. 1).
- `catalog`: SKU и списки ([ADR-0030](../../docs/adr/0030-product-and-list-import.md)) — файлы читаются так же, как файл точек:
  - SKU: известные столбцы `PRODUCT_COLUMNS` (`product-rows.ts`), остальные — атрибуты (`product_attribute`); upsert по `external_code`, те же правила «нет столбца — не менять, пустая ячейка — очистить», SKU без изменений не пишется;
  - список создаётся пустым (ключ как ключ конфига, занятый — 409), вид не меняется; файл списка заменяет его целиком: статический — столбец `product_code`, ушедшие SKU деактивируются; матрица — `product_code`, `outlet_code` или атрибуты точки (`city`, `region`, `chain`, `channel` и активные `outlet_attribute`), пустая ячейка — «любое», правила удаляются и вставляются заново; заполненная ячейка неизвестного столбца — ошибка строки `unknown_attribute`;
  - `outlet_assortment` — только для списков `matrix`, только активные точки и SKU; пересчитывается `recomputeAssortment` в транзакции импорта правил (один список), SKU и точек (все матрицы проекта, если строки изменились) после `lockChangeSeq`; неизменные пары не пишутся, ушедшие деактивируются. На время запроса пересчёта выключены nested loops: статистика сразу после импорта устаревшая, и планировщик выбирал перебор пар;
  - ассортимент точки для админки: статический список — его активные SKU, матрица — сохранённый ассортимент.
- `catalog`: назначения (ADR-0015 В2) — только на полевых сотрудников проекта (список берётся у `projects` через `ProjectLookup`) и только на активные точки проекта (решение владельца 2026-10-18), иначе 400 и ничего не меняется; фильтр «без сотрудника» показывает только активные точки. Снятие деактивирует все активные назначения точек (`active = false`, строка остаётся для `change_seq`); повторное назначение включает ту же строку. На точку можно назначить нескольких сотрудников.
- `config` ([ADR-0028](../../docs/adr/0028-config-draft.md)): черновик читают, сохраняют, отменяют и публикуют Platform admin и Project admin проекта (остальные роли админки — 403 и на чтение черновика, историю версий видят). Прямой публикации документа нет: файл ложится в черновик (`PUT …/config-draft`, любой объект JSON, схема не проверяется), публикуется сохранённый черновик (`POST …/config-draft/publish`). Каждая запись присылает `revision`, с которой черновик прочитан; другая — 409 `ConfigDraftConflict` (`code`: `draft_conflict`, черновик как есть), ничего не меняется. Строки черновика нет — черновик равен текущей версии (ничего не опубликовано — `document: null`), ревизия 0; строка не удаляется. Отмена — документ текущей версии в черновик, без версий — 409 `nothing_published`. Записи черновика и публикации одного проекта идут по очереди: строка `project` блокируется (`currentConfigVersion.get(…, { lock: true })` из `projects`). `config_version` и `published_at` ставит сервер; хранится документ с заполненными значениями по умолчанию, он же становится черновиком (ревизия +1). Проверки — `checkPublication` со справочниками `configCatalog` (`slice1` по умолчанию до 2.15); отказ — 422 `PublishRejected` (`{path, code, message}`, коды `PUBLISH_ISSUE_CODES`), версия и черновик не меняются. Ответ публикации — версия, `previous_version` и `changes` (`configChanges` против прошлой текущей версии; у первой — `null`). CORS админки разрешает `PUT` (по умолчанию `@fastify/cors` — только GET, HEAD, POST).
- Мобильный маршрут проекта проверяет членство через `mobileContext(user, projectId)` из `modules/auth/index.ts` (`undefined` → 403): только проект своего мобильного членства и мобильный токен. Заголовок `X-Device-Time` — из `modules/sync/index.ts` (`requiredDeviceTime`, `optionalDeviceTime`, `noteDeviceTime`), не своя копия.
- `sync` ([ADR-0019](../../docs/adr/0019-sync-pull-contract.md)): pull читает записи, отпечаток области и `config_version` в одной транзакции `repeatable read` + `read only`. Поток `outlets` — точки с активным назначением сотрудника по возрастанию `change_seq` (деактивированные — с `active = false`), до 500 за страницу (`PAGE_SIZE`). Курсор — base64url `{v, seq, scope}`, не подписан; не разбирается, другая `v` или другой отпечаток (`max(change_seq)` назначений сотрудника) — `scope_changed` с пустой страницей и `next_cursor: null`, а не 400. `streams` запроса — `additionalProperties: false`: неизвестный поток — 400; новый поток — новое свойство `nullish` в запросе и ответе (необязательный `$ref` генератор Dart делает обязательным). Новое поле записи или правило области — повысить версию потока (`OUTLETS_STREAM_VERSION`). Супервайзер в срезе 1 получает пустой поток (его область — срез 4). `GET /config/{version}` — любая опубликованная версия проекта, иначе 404; ETag — `"<id строки>"`, `If-None-Match` с ним (список, `W/`) или `*` — 304 без тела; `Cache-Control: private, max-age=31536000, immutable`. `X-Device-Time` здесь необязателен: верный — в лог только `clock_skew_ms` и `user_id`, неверный — запись без значения, запрос не отклоняется.
- Писатели `outlet` и `assignment` (импорт, назначение, снятие) первым действием транзакции берут `lockChangeSeq` из `@sfa/db` (ADR-0019 п. 1): назначение ждёт конца импорта того же проекта. Новый писатель синхронизируемой таблицы — так же.
- Ожидаемые отказы `auth` отвечают `ErrorResponse` (`statusCode`, `error`, `message`) и не раскрывают, существует ли email. В логи — события `auth.*` с `user_id`/`session_id`, без email, паролей и токенов.
- Пути с refresh-токеном (`refresh`, `logout`) блокируют сначала строку `auth_session`, потом токены (`lockRefreshToken` в `store.ts`); несколько сессий сразу — в порядке `id` (`revokeSessions`). Новый путь с refresh-токеном — тот же порядок, иначе возможны взаимные блокировки и разветвление цепочки (ADR-0014).
- Лимит попыток входа — в памяти процесса: один процесс API на окружение. Несколько процессов — сначала общий счётчик (Valkey).
- Фото (`visits`): мобильный маршрут — только проект своего мобильного членства (иначе 403), фото — только своего визита (иначе 404 `photo_not_found`, как и фото непринятого визита). Ответы и отказы — [ADR-0018](../../docs/adr/0018-photo-upload-responses.md): `upload-url` отвечает `PhotoUploadUrl` с обязательным `uploaded` — `false` со ссылкой (`url`, `headers`, `expires_at`), `true` без ссылки, если фото уже загружено (ответ `complete` потерян; загруженный файл не перезаписывается). `complete`: файла нет — 409 `not_uploaded`, другой размер — 409 `size_mismatch` (клиент загружает заново), уже загружено с другим размером или SHA-256 — 409 `conflict`; повтор с тем же размером и SHA-256 — 200 с прежним ответом. Отказы — `PhotoRejected` с `code`, как `VisitRejected`; 403 и 503 (нет хранилища) — `ErrorResponse` без `code`. Новое значение в enum `code` существующего ответа oasdiff считает ломающим (`response-property-enum-value-added`, красный CI): новый отказ — отдельная схема ответа со своим `code`. Исключение — коды `AnswerErrorCode` в `errors` отказа визита: старая сборка читает неизвестный код как `$unknown`, поэтому новые коды добавляются точными строками в `scripts/ci/oasdiff-ignore.txt` ([ADR-0025](../../docs/adr/0025-answer-validation-all-types.md) п. 9). Ссылка на загрузку подписывает `content-type`, файл через API не идёт; `complete` сверяет размер по HEAD, SHA-256 сохраняет (хранилище его не проверяет). `expires_at` = время загрузки + `photo_retention_months` проекта (`projectSettings` модуля `projects`). Ссылки presigned — временные учётные данные: не логировать.
- Размер фото (`visits`, [ADR-0020](../../docs/adr/0020-photo-size-limit.md)): предел `PHOTO_MAX_BYTES` = 2 МБ (`service.ts`). `upload-url` принимает необязательное тело `{ size_bytes, sha256 }` (схема `PhotoUploadCompleteInput`, как у `complete`; не по схеме — 400): больше предела — 422 `PhotoTooLarge` (`code`: `too_large`); иначе ссылка подписывает и `content-length` = `size_bytes` и возвращает его в `headers` — хранилище примет только файл ровно этой длины. Без тела — ссылка как в 1.7, без длины. Порядок `upload-url`: 403, 503, 404, `uploaded: true` (что бы ни было в теле), затем размер. `complete`: HEAD показал объект больше предела — объект удаляется (DeleteObject; в B2 версии убирает правило бакета «Keep only the last version»), 422 `too_large`; проверка идёт после `not_uploaded` и до `size_mismatch`, чтобы большой объект не оставался в бакете, пока клиент загружает заново. `x-amz-checksum-sha256` не подписывается, пока на staging не подтверждено, что B2 его проверяет (ADR-0020 п. 2): до тех пор файл той же длины по живой ссылке можно подменить. Необязательное тело в Zod — `.nullish()` (Fastify проверяет запрос без тела как `null`), в документе оно — необязательное тело (`requestBody.required: false`, `optionalBodies` в `app.ts`).
- Визиты в админке (`visits`, 1.11): `GET /projects/{projectId}/visits` (фильтры `from`/`to` — местная дата точки, ADR-0003, включительно, `from` > `to` — 400; `user_id`; `limit` ≤ 200; непрозрачный `cursor` из `next_cursor` предыдущей страницы, чужой — 400), `GET …/visits/{visitId}` (карточка), `GET …/visit-authors` (полевые сотрудники и супервайзеры проекта для фильтра — `projectLookup.mobileMembers`). Видят Platform admin и Project admin проекта (`VISIT_VIEWER_ROLES`); наблюдатель — 403 до среза 5 (доступ клиента по плану MVP, RFC-5 скрывает от клиента поля вроде ФИО), супервайзер — 403 до оргструктуры среза 4 (RFC-0: только своя команда); невидимый проект или визит — 404. Клиент и роль — `projects.adminScope`, точки — `visitOutlets.describe`, имена авторов — `mobileMembers` (не член проекта — «Former member»). Карточка отдаёт шаблон версии визита (`template_key`; не найден — `null`), ответы как есть и фото со статусом `uploaded`/`pending`; ссылка `url` — presigned GET на 15 минут только у загруженного фото и только при настроенном хранилище (иначе `null`, карточка всё равно 200). Ссылки не логировать.
- Первичный ключ `photo` — `(local_date, id)` по всем проектам: одинаковый UUID фото на ту же дату в двух проектах невозможен (23505 на невидимую под RLS строку), так же как `visit.id` уникален глобально. Приём визита отвечает на это 409 `conflict`.
- Приём визита (ADR-0017): одна транзакция `sfa_app` с контекстом проекта. Сначала повтор (визит с этим UUID есть: тот же хеш — 200 с `pending`-фото, `revision` больше — 422 `correction_not_supported`, иначе 409), потом проверки нового в порядке `upload.ts`. Хеш — SHA-256 канонического JSON разобранного тела (в нижнем регистре только идентификаторы — `outlet_id`, `photos[].id` и эти же UUID в ответах, SKU ответов (`product` вида UUID) и снимков `context`; прочие строки как есть; ключи отсортированы, массивы в присланном порядке; `context: null` — как без него, поэтому визит без `context` имеет прежний хеш), заголовки не входят. Заголовок `X-Device-Time` обязателен (RFC 3339 с поясом). Местная дата и месяц ключа фото — по поясу точки. Отказы — `VisitRejected` с `code` (и `errors` у `invalid_answers`); тело не по схеме — 400. Новый код отказа — только добавлением, в `REJECTION_CODES` и `mobile.yaml`.
- Контекст визита ([ADR-0027](../../docs/adr/0027-visit-snapshot-and-context.md)): необязательное `context` (`VisitContext`: `outlet` — атрибуты точки, `snapshots` — `{block, products: [{id, attrs}]}` по блокам `per_product`). Ответы проверяются по нему, а не по текущим справочникам: сервер не сверяет снимок с ассортиментом и атрибуты с текущими значениями. До `validateAnswers` — `checkContext`: блок снимка не `per_product` шаблона — `unknown_key`, второй снимок блока или SKU дважды в снимке — `duplicate`, SKU не из проекта (`visitProducts` модуля `catalog`, деактивированные — из проекта) или блок `per_product` без снимка — `unknown_product`; всё — 422 `invalid_answers` с `errors`, новых кодов нет. Валидатор получает атрибуты, снимки и `local_date` визита (относительные границы дат). Хранится очищенный список (`withoutHidden`) без «нет ответа» (пустой список, пустой текст), `answer.product_id` — SKU ответа; `photo.product_id` — SKU ответа, где стоит UUID фото (один UUID в двух ответах, в том числе по разным SKU, — `invalid_photos`); сверка фото идёт по хранимым ответам. `visit.context` — контекст как прислан (UUID в нижнем регистре), без него — `null`. Фото из галереи приходят без `location`.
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
NEW_PASSWORD=… pnpm --filter @sfa/api auth:add-project-member \
  --email <email> --name <имя> --role <роль> --tenant <клиент> --project <проект>   # или --project <id проекта>
```

`auth:add-project-member` ([ADR-0004](../../docs/adr/0004-slice-0-users-and-demo-data.md), S0-T1) — добавить пользователя в существующий проект:
- Нужны `DATABASE_URL_PLATFORM` и `DATABASE_URL_APP`: учётная запись и чтение членств — `sfa_platform` (права ADR-0009), само членство пишется под `sfa_app` с контекстом клиента проекта. Новых прав у `sfa_platform` нет.
- Роли: `project_admin`, `observer`, `supervisor`, `field_worker`. Platform admin — не роль проекта, для него `auth:create-platform-admin`.
- Проект — по названиям клиента и проекта (без учёта регистра) или по id.
- Пользователя с таким email нет — создаётся глобальная учётная запись; пароль — `NEW_PASSWORD` или stdin, нужен только в этом случае. Существующий пользователь сохраняет имя и пароль (сменить пароль — `auth:reset-password`).
- Идемпотентна: то же членство повторно — «nothing changed», код 0. Другая роль в том же проекте — отказ, роль не меняется.
- RFC-0: полевой сотрудник и супервайзер — ровно в одном проекте, по всем клиентам. Отказ, если такой пользователь уже состоит в другом проекте или если в другой проект добавляют полевого сотрудника/супервайзера. Две параллельные команды для одного email могут обойти проверку; тогда вход в мобилку откажет (ADR-0009 п. 4) — запускайте по одной.
- Вывод — email, название проекта, роль; пароль не печатается и не логируется.

### Подготовка staging к приёмке S0-2 и S0-3

На сервере под `deploy` ([infra/CLAUDE.md](../../infra/CLAUDE.md#staging), «Служебное на сервере»). Команда выполняется в работающем контейнере API: у него уже есть `DATABASE_URL_APP` и `DATABASE_URL_PLATFORM`, `.env` открывать не нужно.

1. В админке staging под Platform admin создайте клиентов «Demo» и «Other», в каждом — проект: «Demo Merch» у «Demo», «Other Merch» у «Other» (S0-1).
2. Добавьте пользователей. Пароль вводится без эха и уходит в stdin команды; в истории shell и в `ps` его нет:

   ```sh
   export DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock
   add_member() {  # add_member <email> <имя> <роль> <клиент> <проект>
     local pw; read -rsp "Пароль для $1 (для существующего — Enter): " pw; echo
     printf '%s\n' "$pw" | docker exec -i octosfa-staging-api-1 node apps/api/scripts/add-project-member.ts \
       --email "$1" --name "$2" --role "$3" --tenant "$4" --project "$5"
     unset pw
   }
   add_member pa.demo@example.com "Demo Admin" project_admin Demo "Demo Merch"   # клиент A, S0-2
   add_member merch@example.com   "Demo Merch" field_worker  Demo "Demo Merch"   # S0-3
   add_member pa.other@example.com "Other Admin" project_admin Other "Other Merch" # клиент B, для проверки «наоборот»
   ```

   Email — любые ваши; повторный запуск ничего не меняет.
3. S0-2: войдите в админку как Project admin клиента «Demo» — видны только проекты «Demo»; как Project admin клиента «Other» — только «Other Merch». Затем запрос проекта «Other Merch» по id под токеном Project admin «Demo» должен дать 404. Platform admin не нужен: id проекта приходит в ответе входа Project admin «Other» (`user.memberships`). Нужны `curl` и `jq` (проверено и на сервере под `deploy`). Пароли передаются через stdin, в историю shell не попадают:

   ```sh
   API=https://api.staging.sfa.octomatica.io/api/admin/v1
   login_json() {  # login_json <email> → весь ответ входа; при ошибке — её текст в stderr
     local pw out; read -rsp "Пароль для $1: " pw; echo >&2   # не в stdout: функция внутри $(…)
     out=$(printf '{"email":"%s","password":"%s"}' "$1" "$pw" |
       curl -s "$API/auth/login" -H 'content-type: application/json' --data @-)
     unset pw
     jq -e .access_token >/dev/null <<<"$out" || { echo "вход $1 не удался: $out" >&2; return 1; }
     printf '%s' "$out"
   }
   PROJECT=$(login_json pa.other@example.com | jq -r '.user.memberships[0].project_id')   # «Other Merch»
   PA=$(login_json pa.demo@example.com | jq -r .access_token)                            # Project admin «Demo»
   curl -s -o /dev/null -w '%{http_code}\n' "$API/projects/$PROJECT" -H "authorization: Bearer $PA"   # 404
   ```

   Пароль с `"` или `\` в JSON так не передать — для приёмки берите пароли без них. Вторая половина S0-2 («прямой SQL под сессией пользователя не возвращает строк клиента B») проверяется автоматически интеграционными тестами 0.10 (`src/modules/projects/projects.test.ts`).
4. S0-3: войдите в тестовую сборку мобилки как полевой сотрудник «Demo Merch» — на экране название проекта.

Переменные окружения:

| Переменная | По умолчанию | Что |
|---|---|---|
| `DATABASE_URL_APP` | обязательна | роль `sfa_app` |
| `DATABASE_URL_PLATFORM` | обязательна | роль `sfa_platform`: модуль `auth` и платформенная часть `projects` |
| `JWT_SECRET` | обязательна | ключ HS256 access-токенов, ≥ 32 символов |
| `ADMIN_ORIGIN` | — | единственный origin для CORS админки (`https://admin…`); не задан — CORS выключен |
| `LOGIN_LIMIT_PER_EMAIL`, `LOGIN_LIMIT_PER_IP`, `LOGIN_LIMIT_WINDOW_SECONDS` | `5`, `20`, `900` | неудачных входов за окно до 429 |
| `REFRESH_RETRY_WINDOW_SECONDS` | `86400` | окно прощения повтора использованного refresh-токена после потерянного ответа ([ADR-0014](../../docs/adr/0014-refresh-retry-window.md)); `0` — выключено, любой повтор отзывает сессии (ADR-0002) |
| `TRUST_PROXY` | `false` | `true` за обратным прокси: IP клиента из `X-Forwarded-For` |
| `SENTRY_DSN` | — | Sentry API; не задан — отчёты об ошибках выключены (локально, тесты) |
| `SENTRY_ENVIRONMENT` | `local` | окружение в Sentry (`staging`) |
| `SENTRY_RELEASE` | — | версия кода; в образе — sha коммита (`--build-arg SENTRY_RELEASE`) |
| `S3_BUCKET_PHOTOS`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | — | хранилище фото: все три или ни одной; нет — маршруты фото отвечают 503. Staging — B2 ([infra/CLAUDE.md](../../infra/CLAUDE.md#staging)). Ключ — секрет |
| `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE` | AWS региона, `us-east-1`, `false` | MinIO локально: `http://localhost:9000`, `true`; B2 — endpoint региона бакета. Адрес в ссылке на загрузку должен быть доступен телефону |
| `HOST`, `PORT`, `LOG_LEVEL` | `0.0.0.0`, `3000`, `info` | `PORT=0` — случайный свободный порт (тесты) |

Проверка совместимости локально (нужен [oasdiff](https://github.com/oasdiff/oasdiff), `brew install oasdiff`):

```sh
scripts/ci/openapi-compat.sh main                       # из корня репозитория
pnpm test:scripts                                       # фикстуры «до/после» scripts/ci/fixtures/openapi-compat
```
