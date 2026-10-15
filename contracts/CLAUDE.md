# contracts

Контракты между частями системы ([RFC-3](../docs/rfc/0003-architecture-and-process.md)):

- `visit-config.schema.json` — JSON Schema конфигурации визита ([RFC-2](../docs/rfc/0002-visit-config.md)); из неё генерируются Zod (TS) и Dart-модели;
- `openapi/` — `mobile.yaml`, `admin.yaml`; генерируются из API (`pnpm --filter @sfa/api openapi`) и коммитятся, из них — TS- и Dart-клиенты;
- `fixtures/` — общие фикстуры условий и валидации; проходят и в `@sfa/config`, и в `sfa_config`.

## Правила

- OpenAPI здесь руками не правится — только перегенерация из API.
- Ломающее изменение мобильного API — красный CI (`scripts/ci/openapi-compat.sh`: oasdiff против базового коммита, правила — в `apps/api/CLAUDE.md`).
- Изменения схемы конфигурации и мобильного OpenAPI — чувствительные.
