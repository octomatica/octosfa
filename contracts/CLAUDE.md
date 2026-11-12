# contracts

Контракты между частями системы ([RFC-3](../docs/rfc/0003-architecture-and-process.md)):

- `visit-config.schema.json` — JSON Schema конфигурации визита ([RFC-2](../docs/rfc/0002-visit-config.md)). Из неё генерируются TS-типы и константа со схемой в `@sfa/config` (`pnpm --filter @sfa/config generate`; Zod-схема строится из неё же через `z.fromJSONSchema`) и Dart-модели в `sfa_config` (`dart run tool/generate.dart`). Генератор Dart понимает только используемое подмножество JSON Schema и падает на новой конструкции — её надо добавить в генератор;
- `visit-answers.schema.json` — ответы визита и ошибки их проверки (`Answer`, `AnswerError`, `AnswerErrorCode`; ADR-0016, ADR-0017). Генерируется теми же генераторами в `@sfa/config` и `sfa_config`; в `mobile.yaml` попадает через Zod-схему API (встроенно: внешние `$ref` проверка совместимости не разрешает). Коды ошибок только добавляются;
- `report-definition.schema.json` — определение отчёта `ReportDefinition` и шаблон стандартного отчёта `ReportTemplate` ([RFC-5](../docs/rfc/0005-reporting.md), [ADR-0063](../docs/adr/0063-report-definition-contract.md)); TS-типы и Zod-схемы — в `@sfa/config` тем же генератором, Dart-моделей нет (мобилке отчёты не нужны);
- `order-webhook.schema.json` — тело вебхука заказа ([ADR-0134](../docs/adr/0134-order-connectors-webhook.md) п. 6): `OrderWebhookBody` (`event: order.accepted`, `sent_at`, `order` со строками), заголовки и подпись `X-Sfa-Signature` — в описании схемы. TS-типы и `orderWebhookSchema` — в `@sfa/config` (воркер проверяет тело до отправки); Dart-классов нет. Получатели — системы клиентов: поля только добавляются;
- `push.schema.json` — данные push-уведомления FCM ([ADR-0118](../docs/adr/0118-push-events.md)): `PushData` (`task.assigned`, `chat.message`, `chat.announcement`, `sync`; значения — строки) и `PushChannel` (каналы Android). TS-типы и `pushDataSchema` — в `@sfa/config`, Dart-классы — в `sfa_config`; фикстуры `fixtures/push/`. Виды и каналы только добавляются;
- `chat-realtime.schema.json` — кадры WebSocket мессенджера `…/realtime` ([ADR-0103](../docs/adr/0103-chat-realtime.md)): `ClientFrame` (`auth`, `ping`), `ServerFrame` (`ready`, `pong`, `message.created`, `message.deleted`, `chat.read`, `chat.changed`), `CloseReason`. TS-типы и Zod-схемы — в `@sfa/config`, Dart-классы — в `sfa_config`; маршрут вне OpenAPI. Типы событий и причины закрытия только добавляются;
- `report-templates/` — 8 стандартных отчётов RFC-5 (восьмой — «Ответы», `answers.json`, ADR-0087) и «Заказы» RFC-7 (`orders.json`, ADR-0140; в списке проекта — только при включённых заказах) с параметрами `{{availability}}`, `{{price}}`, `{{rrp}}`, `{{promo}}`; проект получает их через `instantiateReportTemplate` (ADR-0063 п. 5). Тексты на других языках — `report-templates/i18n/<язык>.json` (ADR-0094 п. 8): по ключу шаблона путь текста (`title`, `views.0.metrics.1.label`) и перевод; новый текст шаблона — сразу с переводом, тест `@sfa/config` требует каждый. Правка шаблона меняет стандартные отчёты всех проектов;
- `openapi/` — `mobile.yaml`, `admin.yaml`; генерируются из API (`pnpm --filter @sfa/api openapi`) и коммитятся, из них — TS- и Dart-клиенты;
- `fixtures/` — общие фикстуры схемы, условий и валидации; проходят и в `@sfa/config`, и в `sfa_config` (формат — [fixtures/README.md](fixtures/README.md)).

## Правила

- OpenAPI здесь руками не правится — только перегенерация из API.
- Ломающее изменение мобильного API — красный CI (`scripts/ci/openapi-compat.sh`: oasdiff против базового коммита, правила — в `apps/api/CLAUDE.md`).
- Схема и сгенерированное из неё руками не правятся отдельно: правка схемы → оба генератора → коммит результата (CI: `scripts/ci/contracts-check.sh`, `scripts/ci/sfa-config-codegen-check.sh`).
- Новый тип вопроса, оператор или режим `repeat` — `schema_version` +1 (RFC-2 «Эволюция схемы»), вместе с `MAX_SCHEMA_VERSION` / `maxSchemaVersion` в обоих пакетах.
- Изменения схемы конфигурации и мобильного OpenAPI — чувствительные.
