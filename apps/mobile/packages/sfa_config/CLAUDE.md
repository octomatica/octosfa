# sfa_config

Dart-аналог `@sfa/config` ([RFC-2](../../../../docs/rfc/0002-visit-config.md)): модели конфигурации визита, вычислитель условий, валидатор ответов.

**Статус:** модели конфигурации (1.1): `parseVisitConfig`, sealed-классы `Question`, `Repeat`, `Condition`, `maxSchemaVersion`. Валидатор ответов (1.2, 2.2): `validateAnswers` и `withoutHidden` — все типы, условия видимости, блоки `per_product` ([ADR-0016](../../../../docs/adr/0016-answer-validation-codes.md), [ADR-0025](../../../../docs/adr/0025-answer-validation-all-types.md)). Прогресс визита по блокам для экрана (1.9; 2.12 — без скрытых вопросов и блоков, `per_product` по SKU снимка): `visitProgress`. Границы дат для пикеров (2.12): `dateBound`. Вычислитель условий (2.1, [ADR-0024](../../../../docs/adr/0024-condition-evaluation.md)): `templateApplies`, `productSnapshot`, `computeVisibility`. Атрибуты контекста визита (2.7, [ADR-0027](../../../../docs/adr/0027-visit-snapshot-and-context.md) п. 1): `conditionAttributes`. Геозона начала визита (3.7, [ADR-0045](../../../../docs/adr/0045-mobile-plan-my-day-and-geofence.md)): `geofence`, `geofenceRadius`, `distanceMeters`, `gpsRequired`. Расчёты заказа (O.3, [ADR-0129](../../../../docs/adr/0129-order-calculations.md)): `resolvePriceList`, `applyContractRules`, `orderTotals`, `parseDiscount`, `deliveryWindow`, `checkDeliveryDate`.

| Путь | Что |
|---|---|
| `lib/src/generated/visit_config.g.dart`, `lib/src/generated/visit_answers.g.dart` | **Сгенерировано** из `contracts/visit-config.schema.json` и `contracts/visit-answers.schema.json` генератором `tool/generate.dart` (`Answer`, `AnswerError`, `AnswerErrorCode` — вход и выход валидатора ответов, ADR-0017; значение без типа — `Object?`). Руками не правится |
| `lib/src/generated/chat_realtime.g.dart` | **Сгенерировано** из `contracts/chat-realtime.schema.json` (ADR-0103): кадры WebSocket мессенджера — `ClientFrame` (`AuthFrame`, `PingFrame`), `ServerFrame` (`ReadyFrame`, `PongFrame` и четыре события), `CloseReason`. Неизвестный `type` — `FormatException`, приложение пропускает кадр. Фикстуры `contracts/fixtures/realtime/`. Руками не правится |
| `lib/src/generated/push.g.dart` | **Сгенерировано** из `contracts/push.schema.json` (ADR-0118): данные push — `PushData` (`TaskAssignedPush`, `ChatMessagePush`, `ChatAnnouncementPush`, `SyncPush`) и `PushChannel`. Неизвестный `type` — `FormatException`, приложение пропускает push. Фикстуры `contracts/fixtures/push/`. Руками не правится |
| `lib/src/answers.dart` | `validateAnswers`, `withoutHidden`, `AnswerContext` (атрибуты точки, снимки SKU, дата визита — местная дата начала в поясе точки); `isBlockStarted` — правило «блок начат» валидатора; `dateBound` — дата границы `min`/`max` (относительной — от даты визита) |
| `lib/src/decimal.dart` | точные десятичные (ADR-0024 п. 5) для условий и валидатора; из библиотеки не экспортируется |
| `lib/src/conditions.dart` | вычислитель условий: `templateApplies`, `productSnapshot`, `computeVisibility`, `visibilityKey`, `Product`, `conditionAttributes` (атрибуты точки и SKU для `context` визита) — как в `@sfa/config`; фикстуры `contracts/fixtures/conditions/`, `contracts/fixtures/attributes/` |
| `lib/src/progress.dart` | `visitProgress` — прогресс визита по блокам для экрана обзора (RFC-4), выводится из `validateAnswers` и `computeVisibility`: скрытые вопросы не считаются, скрытый блок не нужен (`visible`), блок `per_product` считает SKU снимка. Только мобилка: в админке экрана визита нет, аналога в `@sfa/config` нет (1.9) |
| `lib/src/geofence.dart` | геозона начала визита: радиус «точка → шаблон → 150 м», расстояние гаверсинусом, `gps.required` — как `geofence` в `apps/api` (ADR-0040 п. 5), тех же случаев тест; в `@sfa/config` аналога нет — сервер считает в модуле `visits` |
| `lib/src/orders.dart` | расчёты заказа (O.3, [ADR-0129](../../../../docs/adr/0129-order-calculations.md)): `resolvePriceList`, `applyContractRules`, `orderTotals`, `parseDiscount`, `deliveryWindow`, `checkDeliveryDate`, `currencyDigits` — как в `@sfa/config`; «сегодня» проекта приходит на вход (приложение берёт `localDate`), фикстуры `contracts/fixtures/orders/` |
| `tool/generate.dart` | генератор: понимает только подмножество JSON Schema, которое использует контракт; падает на конструкции, которую не может отобразить в типы (`oneOf`, `allOf`…), а ключевые слова проверки (`pattern`, `minimum`…) пропускает: их проверяет сервер |

## Правила

- Чистый Dart, без Flutter: тесты гоняются `fvm dart test` (SDK из `apps/mobile/.fvmrc`).
- Модели генерируются из `contracts/visit-config.schema.json` и `contracts/visit-answers.schema.json`: `fvm dart run tool/generate.dart` и коммит результата (CI: `scripts/ci/sfa-config-codegen-check.sh`).
- Чтение конфига не строже сервера: неизвестные поля пропускаются (RFC-2 «Эволюция схемы»), строгая проверка схемы — при публикации на сервере.
- Поведение обязано совпадать с `@sfa/config`: общие фикстуры `contracts/fixtures/` проходят и здесь, и в TS.
- Покрытие не ниже 95%.

## Команды

```sh
fvm dart pub get
fvm dart run tool/generate.dart           # модели из contracts/visit-{config,answers}.schema.json
fvm dart format --set-exit-if-changed .   # форматирование (в CI красное при диффе)
fvm dart analyze
fvm dart test --coverage-path=coverage/lcov.info
```
