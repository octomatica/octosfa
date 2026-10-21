# packages/api-client — @sfa/api-client

TS-клиент админского API, сгенерированный из `contracts/openapi/admin.yaml`.

**Статус:** генерация настроена (задача 0.5); в `admin.yaml` — вход, обновление и выход админки (0.6), клиенты и проекты (0.10), шаблон визита (1.4), точки и назначения (1.5), визиты проекта (1.11), SKU, списки и ассортимент точки (2.5), настройки проекта для устройства (2.6), черновик, публикация и сводка изменений (2.8), план визитов — правила, импорт, план на день (3.2), создание и правка точки (3.5), визиты среза 3, причины отмены и настройки проекта (3.6), предупреждение публикации об устаревших устройствах (3.8), пользователи проекта — список, создание, правка, сброс пароля, деактивация, устройства (4.2), импорт пользователей (4.3), журнал отклонённых выгрузок (4.5), задачи — список, постановка, изменение и отмена (4.6), точки и исполнители для постановки (4.9).

- `src/generated/admin.ts` — типы из `admin.yaml` ([openapi-typescript](https://openapi-ts.dev)), только генерация.
- `src/index.ts` — `createAdminClient(options)`: [openapi-fetch](https://openapi-ts.dev/openapi-fetch/) над сгенерированными типами. Единственный рукописный файл, контракт не дублирует.
- openapi-typescript работает через JS API TypeScript, которого нет в нативном TypeScript 7 рабочего пространства. Корневой `.pnpmfile.cjs` даёт ему свой TypeScript 5 как обычную зависимость; проверка типов пакетов остаётся на TypeScript 7.

## Правила

- Код только генерируется; руками не правится. CI проверяет, что повторная генерация не даёт диффа.
- Нужен новый метод — меняй API и перегенерируй OpenAPI, а не этот пакет.

## Команды

```sh
pnpm --filter @sfa/api-client lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/api-client format      # применить форматирование
pnpm --filter @sfa/api-client typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/api-client test        # Vitest + отчёт coverage/lcov.info (порог — по строкам изменений, в CI)

pnpm --filter @sfa/api-client generate    # src/generated/admin.ts из contracts/openapi/admin.yaml
```

Сначала `pnpm --filter @sfa/api openapi`, потом `generate`. CI повторяет обе команды и падает на любом диффе (`scripts/ci/contracts-check.sh`).
