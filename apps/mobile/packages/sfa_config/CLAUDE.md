# sfa_config

Dart-аналог `@sfa/config` ([RFC-2](../../../../docs/rfc/0002-visit-config.md)): модели конфигурации визита, вычислитель условий, валидатор ответов.

**Статус:** пусто.

## Правила

- Чистый Dart, без Flutter: тесты гоняются `dart test`.
- Модели генерируются из `contracts/visit-config.schema.json`.
- Поведение обязано совпадать с `@sfa/config`: общие фикстуры `contracts/fixtures/` проходят и здесь, и в TS.
- Покрытие не ниже 95%.

## Команды

```sh
dart pub get
dart analyze
dart test
```
