# packages/config — @sfa/config

Zod-схемы конфигурации визита, вычислитель условий, валидатор ответов ([RFC-2](../../docs/rfc/0002-visit-config.md)). Используется API и админкой. Dart-аналог — `apps/mobile/packages/sfa_config`.

**Статус:** пусто.

## Правила

- Схемы генерируются из `contracts/visit-config.schema.json`, не пишутся руками.
- Поведение обязано совпадать с `sfa_config`: любое изменение логики сопровождается фикстурами в `contracts/fixtures/`, которые проходят и в TS, и в Dart.
- Покрытие не ниже 95%.
- Чистая логика: без БД, сети и Node-специфичных API — пакет работает и в браузере.
- Изменение схемы конфигурации — чувствительное.

## Команды

```sh
pnpm --filter @sfa/config lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/config format      # применить форматирование
pnpm --filter @sfa/config typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/config test        # Vitest + отчёт coverage/lcov.info (порог — по строкам изменений, в CI)
```
