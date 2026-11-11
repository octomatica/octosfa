# packages/config — @sfa/config

Zod-схемы конфигурации визита, вычислитель условий, валидатор ответов ([RFC-2](../../docs/rfc/0002-visit-config.md)); контракт отчётов ([RFC-5](../../docs/rfc/0005-reporting.md)). Используется API и админкой. Dart-аналог — `apps/mobile/packages/sfa_config`.

**Статус:** схема конфигурации (1.1): `parseVisitConfig` — проверка документа по JSON Schema с заполнением значений по умолчанию, типы `VisitConfig`, `MAX_SCHEMA_VERSION`. Валидатор ответов (1.2, 2.2): `validateAnswers` — все типы, условия видимости и блоки `per_product`, `withoutHidden` — ответы без скрытых вопросов ([ADR-0016](../../docs/adr/0016-answer-validation-codes.md), [ADR-0025](../../docs/adr/0025-answer-validation-all-types.md)). Проверки публикации (1.4, 2.3, [ADR-0026](../../docs/adr/0026-publication-checks.md)): `checkPublication` — схема, `schema_version`, уникальность ключей, тип ключа против прошлых версий, условия и ссылки по справочникам проекта; ограничение среза 1 снято в 2.15. Вычислитель условий (2.1, [ADR-0024](../../docs/adr/0024-condition-evaluation.md)): `templateApplies`, `productSnapshot`, `computeVisibility`. Атрибуты контекста визита (2.7, [ADR-0027](../../docs/adr/0027-visit-snapshot-and-context.md) п. 1): `conditionAttributes`. Контракт отчётов (5.3, [ADR-0063](../../docs/adr/0063-report-definition-contract.md)): `parseReportDefinition`, `parseReportTemplate`, `instantiateReportTemplate`, таблицы `REPORT_SYSTEM_FIELDS`, `REPORT_AGGS`, `REPORT_PARAMS`. Расчёты заказа (O.3, [ADR-0129](../../docs/adr/0129-order-calculations.md)): `resolvePriceList`, `applyContractRules`, `orderTotals`, `parseDiscount`, `deliveryWindow`, `checkDeliveryDate`, `zonedDate`.

| Путь | Что |
|---|---|
| `src/generated/visit-config.ts` | **Сгенерировано** из `contracts/visit-config.schema.json` (json-schema-to-typescript): типы и схема константой. Руками не правится |
| `src/visit-config.ts` | Zod-схема `z.fromJSONSchema` из этой константы и `parseVisitConfig`; ошибки `anyOf` (тип вопроса, условие) — по ветке, которую имел в виду автор, неизвестный тип — списком допустимых |
| `src/generated/visit-answers.ts` | **Сгенерировано** из `contracts/visit-answers.schema.json`: `Answer`, `AnswerError`, `AnswerErrorCode` (ADR-0016, ADR-0017, ADR-0025) и схема константой. Вход и выход `validateAnswers` — эти типы |
| `src/visit-answers.ts` | Zod-схемы `answerSchema`, `answerErrorSchema` из этой константы (их же API кладёт в `mobile.yaml`) и `ANSWER_ERROR_CODES` |
| `src/answers.ts` | `validateAnswers(template, answers, context)`, `withoutHidden`; контекст — атрибуты точки, снимки SKU блоков `per_product` и дата визита для относительных границ дат (без даты такая граница — исключение) |
| `src/decimal.ts` | точные десятичные (ADR-0024 п. 5) для условий и валидатора; `decimal` и `isExistingDate` (из `answers.ts`) экспортируются, чтобы редактор условий админки проверял литералы теми же правилами |
| `src/conditions.ts` | вычислитель условий: `templateApplies` (`applies_to`), `productSnapshot` (снимок SKU по `product_filter`), `computeVisibility` (видимость за один проход, ключи `visibilityKey`), `conditionAttributes` (какие атрибуты точки и SKU читают условия `visible_if` — их телефон кладёт в `context` визита); фикстуры `contracts/fixtures/conditions/`, `contracts/fixtures/attributes/` |
| `src/publish.ts` | `checkPublication(document, previous, { catalog })` — проверки RFC-2 «при публикации», ошибки `{path, code, message}`, коды `PUBLISH_ISSUE_CODES`; публикуются все типы вопросов, блоки `per_product` и условия (ограничение среза 1, ADR-0015, снято в 2.15). Только сервер: мобилка не публикует, поэтому фикстуры `contracts/fixtures/publish/` проходит только этот пакет |
| `src/publish-texts.ts` | тексты ошибок публикации на `en` и `ru` (ADR-0094 п. 7): проверки отдают код, путь и значения, текст строит `publishTexts(locale)`; `checkPublication`, `conditionIssues` и `parseVisitConfig` принимают `locale` (по умолчанию `en`), тексты Zod на русском — встроенная локаль Zod |
| `src/publish-conditions.ts` | условия и ссылки (ADR-0024, ADR-0026): где какой источник, `q` только назад и не в чужой блок `per_product`, оператор и литерал по типу, имена атрибутов и списков по `Catalog` (стандартные поля — `STANDARD_OUTLET_ATTRIBUTES`, `STANDARD_PRODUCT_ATTRIBUTES`), существующие даты в границах; `conditionIssues` и таблица операторов (`CONDITION_OPERATORS`) экспортируются для редактора условий админки (2.10) |
| `src/changes.ts` | `configChanges(previous, next)` — сводка изменений между версиями (2.8, [ADR-0028](../../docs/adr/0028-config-draft.md) п. 8): шаблоны, блоки и вопросы по ключу, `added`/`removed`/`changed` с изменёнными полями (`order`, `block` — перенос вопроса) и условиями отдельно. Только сервер и админка |
| `src/generated/report-definition.ts` | **Сгенерировано** из `contracts/report-definition.schema.json`: `ReportDefinition` (ветки по `view`), `ReportTemplate` и схема константой. Руками не правится; из `index.ts` экспортируется поимённо (часть имён — с префиксом `Report`, чтобы не столкнуться с типами конфига) |
| `src/generated/report-templates.ts` | **Сгенерировано** из `contracts/report-templates/*.json` (ADR-0066 п. 1): шаблоны стандартных отчётов дословно, константа `reportTemplatesJson`. Руками не правится |
| `src/generated/report-template-texts.ts` | **Сгенерировано** из `contracts/report-templates/i18n/*.json` (ADR-0094 п. 8): тексты шаблонов по языку, ключу шаблона и пути, константа `reportTemplateTextsJson`. Руками не правится |
| `src/generated/chat-realtime.ts` | **Сгенерировано** из `contracts/chat-realtime.schema.json` (ADR-0103): кадры WebSocket мессенджера (`ClientFrame`, `ServerFrame` и их ветки) и схема константой. Руками не правится; `src/chat-realtime.ts` строит из неё `clientFrameSchema`, `serverFrameSchema` и `CLOSE_REASONS`, фикстуры — `contracts/fixtures/realtime/` |
| `src/generated/push.ts` | **Сгенерировано** из `contracts/push.schema.json` (ADR-0118): данные push (`Push` и четыре варианта) и схема константой. Руками не правится; `src/push.ts` строит из неё `pushDataSchema` и `PUSH_CHANNELS`, фикстуры — `contracts/fixtures/push/` |
| `src/reports.ts` | `standardReportTemplates()` — шаблоны разобранные, по `order` (5.5); Zod-схемы `reportDefinitionSchema`, `reportTemplateSchema`; `parseReportDefinition` (схема + `schema_version`, `sort` по существующей метрике, `baseline` только с `deviation_pct`, без плейсхолдеров), `parseReportTemplate` (плюс объявленные и использованные параметры), `instantiateReportTemplate` (подстановка привязок проекта, необязательные без привязки выбрасываются); системные поля, агрегаты по типу вопроса, смысл параметров. Фикстуры `contracts/fixtures/reports/`, `contracts/fixtures/report-templates/` и шаблоны `contracts/report-templates/` — только этот пакет |
| `src/report-texts.ts` | тексты отчётов по языку (`en`, `ru`; ADR-0094 п. 8): `reportTemplateTexts` (пути всех текстов шаблона), `reportTemplateTitle`, `localizedReportViews` (сохранённые виды стандартного отчёта — перевод по месту вида и английскому тексту, текст не из шаблона остаётся), `reportFieldLabel` (подписи системных полей) |
| `src/orders.ts` | расчёты заказа (O.3, [ADR-0129](../../docs/adr/0129-order-calculations.md)): `resolvePriceList` (спека §8), `applyContractRules` (§7.3), `orderTotals` (§11: точные дроби `BigInt`, округление до знаков валюты `currencyDigits`), `parseDiscount` (§11.3), `deliveryWindow`, `checkDeliveryDate`, `zonedDate` («сегодня» в поясе проекта, §7.4); фикстуры `contracts/fixtures/orders/` — и в `sfa_config` |
| `scripts/generate.mjs` | генератор |

## Правила

- Схемы генерируются из `contracts/visit-config.schema.json`, `contracts/visit-answers.schema.json` и `contracts/report-definition.schema.json`, не пишутся руками (значение без типа в схеме — `unknown`, см. `anyAsUnknown` в генераторе): `pnpm --filter @sfa/config generate` и коммит результата (CI: `scripts/ci/contracts-check.sh`).
- `z.fromJSONSchema` в Zod помечен как «semi-experimental»: Zod закреплён точной версией, обновлять его — только вместе с прогоном фикстур `contracts/fixtures/schema`.
- Поведение конфигурации визита обязано совпадать с `sfa_config` (отчёты — только TS): любое изменение логики сопровождается фикстурами в `contracts/fixtures/`, которые проходят и в TS, и в Dart.
- Покрытие не ниже 95%.
- Чистая логика: без БД, сети и Node-специфичных API — пакет работает и в браузере.
- Импорты внутри пакета — с расширением `.ts`: API запускает исходники Node напрямую (type stripping), без сборщика.
- Изменение схемы конфигурации — чувствительное.

## Команды

```sh
pnpm --filter @sfa/config generate    # типы и схемы из contracts/{visit-config,visit-answers,report-definition}.schema.json, шаблоны contracts/report-templates/ и их тексты i18n/
pnpm --filter @sfa/config lint        # Biome: форматирование + линтер (без записи)
pnpm --filter @sfa/config format      # применить форматирование
pnpm --filter @sfa/config typecheck   # tsc --noEmit, strict (общий tsconfig.base.json)
pnpm --filter @sfa/config test        # Vitest + отчёт coverage/lcov.info (порог — по строкам изменений, в CI)
```
