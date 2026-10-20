# packages/db — @sfa/db

Drizzle-схема, SQL-миграции (drizzle-kit), роли и RLS-политики ([RFC-0](../../docs/rfc/0000-domain-model.md) §«Тенантность и доступ», [RFC-3](../../docs/rfc/0003-architecture-and-process.md), [ADR-0001](../../docs/adr/0001-rls-session-context.md), [ADR-0003](../../docs/adr/0003-tenant-project-fields-and-timezones.md), [ADR-0007](../../docs/adr/0007-schema-owner-role.md), [ADR-0008](../../docs/adr/0008-membership-tenant-level.md)).

## Что внутри

| Путь | Что |
|---|---|
| `src/schema.ts` | Таблицы Drizzle: `tenant`, `project`, `user` (глобальный, без `tenant_id`), `project_membership`; таблицы `auth` (глобальные): `device`, `auth_session`, `refresh_token`, `db_key_copy` (зашифрованная копия ключа БД телефона, 3.9 — [ADR-0042](../../docs/adr/0042-db-key-copy.md)); среза 1 (уровень проекта): `outlet`, `outlet_attribute`, `assignment`, `config_version`, `visit`, `answer`, `photo`; среза 2 (уровень проекта): `product`, `product_attribute`, `product_list`, `product_list_item` (состав `static`), `product_list_rule` (правила `matrix`), `outlet_assortment` (вычисленный ассортимент «список × точка → SKU», только списки `matrix` — ADR-0030 п. 5), `config_draft` (черновик, один на проект); среза 3 (уровень проекта, [ADR-0036](../../docs/adr/0036-visit-plan-link-and-slice-3-tables.md)): `cancel_reason` (справочник причин отмены), `visit_plan_rule` (правило плана), `visit_plan` (плановый визит на дату); задачи 3.4 ([ADR-0040](../../docs/adr/0040-visit-upload-v2.md)): `visit_rejection` (журнал отказов приёма визита) |
| `drizzle/` | Миграции. Таблицы — генерирует drizzle-kit из схемы; роли, `GRANT`, RLS — рукописные (`*_rls.sql`) |
| `src/app.ts` | `createAppDatabase` — пул `sfa_app`; запросы только через `withContext(ctx, fn, options?)` (`options` — уровень изоляции и `read only`, например снимок pull); `ping(timeoutMs)` для health-check. Второй аргумент `createAppDatabase`/`createPlatformDatabase` — `{ onError }`: соединение, разорванное сервером (лог; процесс не падает) |
| `src/platform.ts` | `createPlatformDatabase` — пул `sfa_platform`, экспорт только `@sfa/db/platform` |
| `src/migrate.ts`, `scripts/migrate.ts` | Применение миграций и паролей ролей; `ensureMonthPartitions` — партиции `answer`/`photo` на 12 месяцев вперёд при каждом `db:migrate` |
| `src/gate.ts`, `scripts/migration-gate.ts`, `gate/seed.sql` | Гейт 6: миграции PR поверх схемы `main` с данными ([ADR-0005](../../docs/adr/0005-unowned-rfc-3-items.md)) |
| `src/testing.ts` | `startContainer` — запуск контейнера Testcontainers с повтором, если порт хоста занят (rootless Docker на машине владельца, ADR-0037); экспорт `@sfa/db/testing`, только для тестов `@sfa/db` и `@sfa/api` |
| `test/` | Testcontainers: один Postgres на прогон, своя база на тестовый файл; всё под `sfa_owner`, суперпользователь только создаёт базы |

## Правила

- **Новая таблица с данными клиента — сразу с RLS + FORCE, политиками `USING` и `WITH CHECK`, строками обоих клиентов в `gate/seed.sql` и записью в списке прав `src/platform.test.ts`.** Табличные тесты `src/isolation.test.ts` и `src/platform.test.ts` падают, если что-то из этого забыто.
- Уровни контекста (ADR-0001): данные проекта — совпадают `tenant_id` и `project_id` (`sfa_current_project_id()`); таблицы уровня клиента (`project`, `project_membership` — ADR-0008) — только `tenant_id`, они перечислены в `TENANT_LEVEL_TABLES` теста изоляции; любая другая таблица с `tenant_id` обязана иметь `project_id` и скрывать строки чужого проекта. Таблица без `tenant_id` — только явно глобальная (`GLOBAL_TABLES`) со своим тестом видимости; таблицы `auth` (`AUTH_TABLES`) роли `sfa_app` недоступны вовсе.
- Контекст — только через `withContext` (`set_config(..., true)` = `SET LOCAL`). Нет контекста — нет строк.
- `sfa_platform`: только перечисленные в ADR-0001 и [ADR-0009](../../docs/adr/0009-auth-implementation-decisions.md) таблицы и действия. Права по столбцам (`GRANT UPDATE (col)`) перечислены в `EXPECTED_COLUMNS` теста `src/platform.test.ts`. Drizzle `insert` перечисляет все столбцы, поэтому вставка в таблицу с правами по столбцам — сырым SQL. Импортируют её пул только `apps/api/src/modules/auth/**` и `apps/api/src/modules/projects/platform/**` — правило `noRestrictedImports` в корневом `biome.json`. Расширение — PR с меткой `sensitive`.
- `sfa_app` и `sfa_platform` без `SUPERUSER` и `BYPASSRLS` (миграция падает, если существующая роль иначе); создаются без пароля (`NOLOGIN`), пароль — из секрета окружения при `db:migrate`, на сервер уходит только SCRAM-хеш.
- Миграции — ролью-владельцем `sfa_owner`: `NOSUPERUSER`, `BYPASSRLS`, `CREATEROLE` (ADR-0007), поэтому миграции с переносом данных видят все строки. Приложение ей не пользуется; её учётные данные — отдельный секрет только для шага миграций.
- `change_seq` (RFC-1): у синхронизируемых таблиц (`outlet`, `assignment`, `product`, `product_list`, `product_list_item`, `outlet_assortment`, `visit_plan`) — триггер `sfa_set_change_seq`, значение из общей последовательности `change_seq` при вставке и при изменении строки; обновление без изменений значение не меняет. Новая синхронизируемая таблица — тот же триггер (и столбец `project_id`).
- Порядок `change_seq` ([ADR-0019](../../docs/adr/0019-sync-pull-contract.md) п. 1): перед `nextval` триггер берёт `pg_advisory_xact_lock` по ключу `change_seq:<project_id>` (миграция 0011), поэтому внутри проекта номера идут в порядке фиксации и курсор pull не пропускает строк. Писатель синхронизируемых таблиц вызывает `lockChangeSeq(tx, projectId)` первым действием транзакции (до чтений, от которых зависит запись, и до других блокировок); ключ — `changeSeqLockKey`, триггер — страховка. Записи одного проекта ждут друг друга, разных — нет.
- `config_version` неизменяема: у `sfa_app` только `SELECT`/`INSERT`, триггер `sfa_reject_change` запрещает `UPDATE`/`DELETE`/`TRUNCATE` всем, включая владельца.
- `user.deactivated_at` и `device.revoked_at` (миграция 0019, [ADR-0038](../../docs/adr/0038-user-deactivation-and-device-revocation.md)) — деактивация пользователя и отзыв устройства; пустое значение — активен. `sfa_platform` может менять только эти столбцы из новых.
- `db_key_copy` (миграция 0022, ADR-0042): одна копия на пару «БД телефона × пользователь» (`db_key_copy_db_user_unique`); `nonce` — 12 байт, `ciphertext` — 48 (ключ + тег GCM), проверки в схеме. Только `sfa_platform`: `SELECT`, `INSERT`, `DELETE` и `UPDATE` лишь `device_id`, `nonce`, `ciphertext`, `seen_at`, `updated_at` — `db_id` и `user_id` строки не меняются.
- `project.mark_rest_on_shelf` (миграция 0016, [ADR-0031](../../docs/adr/0031-product-sync-streams.md) п. 8) — флаг проекта для устройства «Отметить остальные: есть на полке», по умолчанию `false`; отдаётся в каждом pull.
- Визит и SKU ([ADR-0027](../../docs/adr/0027-visit-snapshot-and-context.md), миграция 0015): `visit.context` — контекст условий как прислан телефоном (`null` у визита без него); `answer.product_id` и `photo.product_id` — SKU ответа блока `per_product` (FK на `product` того же проекта, `null` в обычном блоке). Уникальность ответа — `(visit_id, question_key, product_id, local_date)` с `NULLS NOT DISTINCT`: ответ обычного блока по-прежнему один на вопрос.
- `answer` и `photo` партиционированы по месяцу `local_date` (RFC-0 «Масштаб»). drizzle партиции не описывает: `PARTITION BY` дописан в сгенерированную миграцию руками, партиции создаёт `sfa_create_month_partitions` (только владелец) с RLS + FORCE, прав на партиции у ролей приложения нет — только через родителя. Первичный и уникальные ключи таких таблиц включают `local_date`. Строки вне созданных месяцев попадают в `*_default`.
- План и отмена (миграции 0017–0018, [ADR-0036](../../docs/adr/0036-visit-plan-link-and-slice-3-tables.md)): `visit_plan` — одна строка на «сотрудник × точка × дата», синхронизируется (`change_seq`); правила плана и причины отмены не синхронизируются и не удаляются (деактивация). `visit.visit_plan_id` ставит сервер (`UPDATE (visit_plan_id)` у `sfa_app`; права исправления — ниже). У отменённого визита причина и `cancelled_at` обязательны, у остальных пусты (`CHECK`); причина — ключ с FK на справочник своего проекта. Стандартные причины новому проекту добавляет триггер `project_default_cancel_reasons` (`SECURITY DEFINER`, поэтому `sfa_platform` прав на `cancel_reason` не получает). Дни недели правила — ISO 1–7 по возрастанию, пусто — разовый визит на `valid_from`.
- Приём визита v2 (миграция 0020, [ADR-0040](../../docs/adr/0040-visit-upload-v2.md)): исправление визита — у `sfa_app` `UPDATE` столбцов содержимого `visit` (`revision`, `content_hash`, `finished_*`, `duration_seconds`, `context`, `corrected_at`, `updated_at`), `DELETE` на `answer`, `UPDATE (question_key, product_id, removed_at)` на `photo`; визиты и фото по-прежнему не удаляются. `photo.removed_at` — фото нет в последней ревизии визита (файл живёт до `expires_at`). `visit_rejection` — журнал отказов `PUT /visits` уровня проекта (только `SELECT`/`INSERT`), тело визита не хранится. `lockChangeSeqShared` — та же блокировка `change_seq:<project_id>`, разделяемая: приём визита ждёт писателя `visit_plan` и наоборот, приёмы друг друга не ждут.
- Настройки проекта для устройства: `project.edit_window_hours` (0–23, по умолчанию 0) и `project.sync_reminder_time` (по умолчанию 19:00).
- Атрибуты SKU (`product.attributes`) и условия правил матрицы (`product_list_rule.outlet_match`) — объекты со строковыми значениями (ADR-0026, проверка `CHECK`). Правило матрицы — либо `outlet_id`, либо равенства по полям точки (пустой объект — любая точка). Правила при повторном импорте удаляются и пишутся заново (из таблиц среза 2 `DELETE` у `sfa_app` только на них): устройство их не получает, визиты на них не ссылаются; всё синхронизируемое деактивируется.
- Минимальная версия приложения (миграция 0021, [ADR-0044](../../docs/adr/0044-minimum-app-version.md)): `device.max_schema_version` (nullable) — наибольшая `schema_version`, которую понимает приложение устройства; `null` — сборка до 3.8 (понимает 1). У `sfa_platform` — `UPDATE` этого столбца.
- Миграции обратно совместимы с предыдущей версией API: expand → migrate → contract. Применённые в `main` миграции не меняются — только новая миграция (гейт 6 это проверяет).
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
DATABASE_URL=<sfa_owner, ПУСТАЯ база> pnpm --filter @sfa/db db:gate --base <checkout main>/packages/db
```

Приложение подключается `DATABASE_URL_APP` (`sfa_app`) и `DATABASE_URL_PLATFORM` (`sfa_platform`), см. `.env.example`. Операторы `drizzle-orm` (`eq`, `and`, `sql`…) для `apps/*` реэкспортирует `@sfa/db`: один экземпляр drizzle на монорепо.
