# packages/api-client — @sfa/api-client

TS-клиент админского API, сгенерированный из `contracts/openapi/admin.yaml`.

**Статус:** пусто.

## Правила

- Код только генерируется; руками не правится. CI проверяет, что повторная генерация не даёт диффа.
- Нужен новый метод — меняй API и перегенерируй OpenAPI, а не этот пакет.

## Команды

```sh
pnpm --filter @sfa/api-client lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/api-client format      # применить форматирование
pnpm --filter @sfa/api-client typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/api-client test        # Vitest + отчёт coverage/lcov.info (порог — по строкам изменений, в CI)
```

Команда генерации появится в задаче 0.5.
