# sfa_config

Dart-аналог `@sfa/config` ([RFC-2](../../../../docs/rfc/0002-visit-config.md)): модели конфигурации визита, вычислитель условий, валидатор ответов.

**Статус:** модели конфигурации (1.1): `parseVisitConfig`, sealed-классы `Question`, `Repeat`, `Condition`, `maxSchemaVersion`. Валидатор ответов среза 1 (1.2): `validateAnswers` для `boolean` и `photo` ([ADR-0016](../../../../docs/adr/0016-answer-validation-codes.md)). Прогресс визита по блокам для экрана (1.9): `visitProgress`. Вычислитель условий (2.1, [ADR-0024](../../../../docs/adr/0024-condition-evaluation.md)): `templateApplies`, `productSnapshot`, `computeVisibility`. Остальные типы в валидаторе — срез 2.

| Путь | Что |
|---|---|
| `lib/src/generated/visit_config.g.dart`, `lib/src/generated/visit_answers.g.dart` | **Сгенерировано** из `contracts/visit-config.schema.json` и `contracts/visit-answers.schema.json` генератором `tool/generate.dart` (`Answer`, `AnswerError`, `AnswerErrorCode` — вход и выход валидатора ответов, ADR-0017; значение без типа — `Object?`). Руками не правится |
| `lib/src/answers.dart` | `validateAnswers`, `Answer`, `AnswerError`; `isBlockStarted` — правило «блок начат» валидатора |
| `lib/src/conditions.dart` | вычислитель условий: `templateApplies`, `productSnapshot`, `computeVisibility`, `visibilityKey`, `Product` — как в `@sfa/config`; фикстуры `contracts/fixtures/conditions/` |
| `lib/src/progress.dart` | `visitProgress` — прогресс визита по блокам для экрана обзора (RFC-4), выводится из `validateAnswers`. Только мобилка: в админке экрана визита нет, аналога в `@sfa/config` нет (1.9) |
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
