# Общие фикстуры

Поведение конфигурации визита задаётся фикстурами, а не кодом ([RFC-2 §«Общие тест-фикстуры»](../../docs/rfc/0002-visit-config.md#общие-тест-фикстуры)). Одни и те же файлы читают тесты `@sfa/config` (TS) и `sfa_config` (Dart); расхождение — красный CI.

| Каталог | Что |
| --- | --- |
| `configs/` | готовые документы конфигурации; на них ссылаются фикстуры (`standard_visit.json` — пример из RFC-2, `slice1_visit.json` — визит среза 1, `answer_types.json` — все типы вопросов, блоки `per_product` и скрытые вопросы для проверки ответов) |
| `schema/` | документ и ожидаемый результат проверки схемой |
| `answers/` | ответы визита и ожидаемые ошибки валидатора ([ADR-0016](../../docs/adr/0016-answer-validation-codes.md), [ADR-0025](../../docs/adr/0025-answer-validation-all-types.md)) |
| `conditions/` | условия: применимость шаблона, снимок SKU по `product_filter`, видимость блоков и вопросов ([RFC-2 §«Язык условий»](../../docs/rfc/0002-visit-config.md#язык-условий)) |
| `attributes/` | какие атрибуты точки и SKU читают условия видимости шаблона — их телефон кладёт в контекст визита ([ADR-0027](../../docs/adr/0027-visit-snapshot-and-context.md) п. 1) |
| `reports/` | определения отчётов: проходят ли проверку `parseReportDefinition` ([ADR-0063](../../docs/adr/0063-report-definition-contract.md)); только `@sfa/config` |
| `report-templates/` | шаблоны стандартных отчётов с привязками проекта и ожидаемые определения (`instantiateReportTemplate`); только `@sfa/config` |
| `realtime/` | кадры WebSocket мессенджера: проходит ли кадр схему (`clientFrameSchema`/`serverFrameSchema` в `@sfa/config`) и читает ли его мобилка (`ClientFrame.fromJson`/`ServerFrame.fromJson` в `sfa_config`; [ADR-0103](../../docs/adr/0103-chat-realtime.md)) |
| `push/` | данные push-уведомления: проходят ли схему (`pushDataSchema` в `@sfa/config`; так их проверяют тесты воркера) и читает ли их мобилка (`PushData.fromJson` в `sfa_config`; [ADR-0118](../../docs/adr/0118-push-events.md)) |
| `orders/` | расчёты заказа ([ADR-0129](../../docs/adr/0129-order-calculations.md)): прайс-лист строки (спека §8), правила договора (§7.3), суммы, скидки и НДС (§11), значение скидки (§11.3), окно даты доставки (§7.4) |
| `publish/` | невалидные и валидные конфиги для проверки публикации ([ADR-0026](../../docs/adr/0026-publication-checks.md)); только `@sfa/config`: мобилка не публикует |

## `schema/*.json`

```json
{
  "name": "money bounds are decimal strings, not numbers",
  "document": { "...": "документ целиком" },
  "expect": { "valid": false, "device_parses": false }
}
```

- `document` — документ целиком; вместо него `config` — путь к файлу от этого каталога (`configs/standard_visit.json`; шаблон демо-набора — `../../demo/visit-template.json`).
- `valid` — проходит ли документ JSON Schema (`parseVisitConfig` в `@sfa/config`; так проверяет сервер при публикации).
- `device_parses` — читает ли его мобилка (`parseVisitConfig` в `sfa_config`). Мобилка не повторяет проверки сервера: лишние поля она пропускает (новое необязательное поле старое приложение игнорирует), форматы строк и границы чисел не проверяет. Отклоняет только то, что не может прочитать: нет обязательного поля, неизвестный тип вопроса или оператор, значение не того типа.
- Валидный документ у мобилки ещё проходит `toJson` → `fromJson` без потерь.

Новый случай — новый файл; имя начинается с `valid-` или `invalid-`.

## `answers/*.json`

```json
{
  "name": "a required block without answers gives one error on the block",
  "config": "configs/slice1_visit.json",
  "template": "slice1_visit",
  "answers": [ { "key": "shelf_photo_before", "value": ["0b6f1c1e-6a0e-4c47-9d0a-6f1f8f4d2a01"] } ],
  "expect": { "errors": [ { "key": "checks", "code": "required" } ] }
}
```

- `config` — путь к конфигу от этого каталога, `template` — ключ шаблона в нём.
- `context` (необязательно) — как в `conditions/`: `outlet` — атрибуты точки, `products` — ассортимент, из которого `product_filter` каждого блока `per_product` даёт его снимок; плюс `date` — дата визита `YYYY-MM-DD` для относительных границ дат.
- `answers` — ответы `{key, product?, value}` в порядке поступления.
- `errors` — результат `validateAnswers` целиком и по порядку: коды и порядок — [ADR-0016](../../docs/adr/0016-answer-validation-codes.md), [ADR-0025](../../docs/adr/0025-answer-validation-all-types.md).
- `answers` в `expect` (необязательно) — результат `withoutHidden`: ответы без ответов на скрытые вопросы, по порядку.

Новый случай — новый файл; имя говорит, что проверяется (`photo-too-few`, `valid-everything`).

## `conditions/*.json`

```json
{
  "name": "inside per_product a condition reads the answer for the same SKU",
  "template": { "key": "t", "title": "T", "blocks": ["..."] },
  "context": {
    "outlet": { "format": "super" },
    "products": [ { "id": "sku_1", "attrs": { "brand": "X" } }, "sku_2" ]
  },
  "answers": [ { "key": "on_shelf", "product": "sku_1", "value": true } ],
  "expect": {
    "applies": true,
    "snapshot": { "avail": ["sku_1", "sku_2"] },
    "visible": { "avail": true, "price@sku_1": true, "price@sku_2": false }
  }
}
```

- `template` — шаблон целиком; вместо него `config` — путь к конфигу от этого каталога и `template` — ключ шаблона в нём.
- `context.outlet` — атрибуты точки визита по имени; `context.products` — ассортимент точки: SKU с атрибутами или только код (как в примере RFC-2, без атрибутов). Один ассортимент на все блоки `per_product` фикстуры: `product_list` не учитывается, каждый блок фильтрует его своим `product_filter`. Без `context` — точка без атрибутов и пустой ассортимент.
- `answers` — ответы `{key, product?, value}`, как в `answers/`.
- `expect` — хотя бы одно из трёх, проверяется только указанное:
  - `applies` — `templateApplies`: доступен ли шаблон в точке (`applies_to`);
  - `snapshot` — `productSnapshot`: SKU блока `per_product` после `product_filter`, по порядку;
  - `visible` — `computeVisibility` по снимкам всех блоков `per_product`: ключ блока, ключ вопроса обычного блока, `ключ@sku` — вопрос блока `per_product` по SKU. Перечисленные ключи обязаны быть в результате.

Как сравниваются значения — RFC-2 §«Язык условий» и [ADR-0024](../../docs/adr/0024-condition-evaluation.md), коротко:

- нет значения — нет ответа, вопрос скрыт, стоит ниже условия или в чужом блоке `per_product`, нет атрибута или он `null`: `not_answered` истинно, остальное ложно. Пустой массив фото или `multiselect` и пустая строка `text` — не ответ (ADR-0016, ADR-0025 п. 3); из нескольких ответов берётся первый, как в валидаторе;
- вопрос сравнивается по своему типу: `boolean`; `number` и `money` — точно как десятичные (число JSON или строка-десятичное); `date` — как строка ISO, с порядком; `text`, `select` — строки без порядка; `multiselect` — только `contains`; `photo`, `daterange` — только `answered`/`not_answered`;
- атрибут точки или SKU типа не имеет и сравнивается по значению JSON: число — как `number`, строка — как `text`, `true`/`false` — как `boolean`, массив — как `multiselect` (атрибуты точки в контракте — строки);
- значения, которые не сравниваются (оператор не для этого типа, литерал не того типа, в `in`/`nin` не массив), дают `false` и для `neq`/`nin`; такие конфиги отклоняет проверка публикации (2.3);
- условие блока `per_product` считается один раз, без SKU: `product_attr` в нём значения не имеет; `applies_to` и `product_filter` ответов не видят.

Новый случай — новый файл; имя говорит, что проверяется (`number-gte-boundary`, `per-product-same-sku`).

## `attributes/*.json`

```json
{
  "name": "SKU attributes are collected per per_product block from its questions",
  "template": { "key": "t", "title": "T", "blocks": ["..."] },
  "expect": { "outlet": ["format"], "products": { "avail": ["brand", "segment"] } }
}
```

- `template` — шаблон целиком или, как в `conditions/`, `config` и ключ шаблона.
- `expect` — результат `conditionAttributes` целиком:
  - `outlet` — имена атрибутов точки из `attr` в `visible_if` любых блоков и вопросов;
  - `products` — по каждому блоку `per_product` (и только по нему) имена атрибутов SKU из `product_attr` в `visible_if` его вопросов; блок без таких условий — пустой список.
- Имена без повторов, по возрастанию (порядок кодовых единиц UTF-16, как `sort` в TS и Dart). `applies_to` и `product_filter` не учитываются: они применяются до визита; `product_attr` в условии самого блока или в обычном блоке значения не имеет и тоже не учитывается.

Новый случай — новый файл; имя говорит, что проверяется.

## `publish/*.json`

```json
{
  "name": "a question reads a question below it in the same block",
  "template": { "key": "visit", "title": "Visit", "blocks": ["..."] },
  "catalog": { "outlet_attributes": ["format"], "product_attributes": ["segment"], "product_lists": ["core_assortment"] },
  "expect": { "issues": [ { "path": "templates.0.blocks.0.questions.0.visible_if.q", "code": "forward_reference" } ] }
}
```

- `template` — шаблон целиком; тест кладёт его единственным шаблоном в документ (`schema_version` 1, валюта `EUR`). Вместо него `config` — путь к готовому конфигу от этого каталога.
- `catalog` (необязательно) — справочники проекта: ключи дополнительных атрибутов точки и SKU и списков SKU. Стандартные поля (`city`, `region`, `chain`, `channel`; `brand`, `category`) есть всегда. Без `catalog` имена не проверяются.
- `issues` — результат `checkPublication` без прошлых версий: пути и коды целиком и по порядку. Коды и правила — [ADR-0026](../../docs/adr/0026-publication-checks.md).

Новый случай — новый файл; имя начинается с `valid-` (ошибок нет) или `invalid-`.

## `reports/*.json`

```json
{
  "name": "at most 3 dimensions in rows",
  "definition": { "schema_version": 1, "title": "R", "view": "pivot", "rows": ["..."] },
  "expect": { "valid": false, "path": "rows" }
}
```

- `definition` — определение целиком; `valid` — результат `parseReportDefinition`; `path` (необязательно) — путь, который есть среди ошибок.
- Имя файла начинается с `valid-` или `invalid-`.

## `report-templates/*.json`

```json
{
  "name": "without an RRP attribute the deviation metric is left out",
  "template": "report-templates/prices.json",
  "bindings": { "price": "shelf_price", "rrp": null },
  "expect": { "views": ["..."] }
}
```

- `template` — путь к шаблону от `contracts/`; `bindings` — ключи, выбранные в настройках проекта.
- `expect` — одно из: `views` — определения целиком; `missing` — непривязанные обязательные параметры; `invalid` — пути ошибок определений.

## `realtime/*.json`

```json
{
  "name": "a new message: ids and its number only",
  "side": "server",
  "frame": { "type": "message.created", "chat_id": "…", "message_id": "…", "seq": 7, "author_id": "…" },
  "expect": { "valid": true, "device_parses": true }
}
```

- `side` — чей кадр: `client` (приложение) или `server`.
- `valid` — проходит ли кадр JSON Schema (так проверяет сервер кадры приложения).
- `device_parses` — читает ли его мобилка; прочитанный проходит `toJson` → `fromJson` без потерь. Лишнее поле мобилка пропускает, неизвестный `type` не читает (кадр пропускается).

## `orders/*.json`

```json
{
  "name": "spec §20 no. 9: 100.00, discounts 10% and 5%, quantity 3 at 22% VAT",
  "check": "totals",
  "input": { "currency": "PLN", "vat_rate": "22", "order_discount": "10", "lines": [ { "quantity": 3, "price": "100.00", "discount": "5", "vat_rate": null, "weight_kg": "0" } ] },
  "expect": { "lines": [ { "discounted_unit": "85.50", "sum": "256.50", "vat": "46.25", "weight_kg": "0" } ], "line_count": 1, "total_quantity": 3, "total_sum": "256.50", "total_vat": "46.25", "total_weight_kg": "0" }
}
```

`check` — какая функция проверяется; деньги, ставки, скидки и вес — десятичные строки, `null` — нет значения.

- `price_list` — `resolvePriceList`: `input` — `product`, прямые группы `groups`, прайс-лист черновика `base`, правила договора `rules` (`product` или `group` → `price_list`), прайс-листы с ценой SKU `priced_in`; `expect.price_list` — результат или `null` («NONE»).
- `contract` — `applyContractRules`: `settings` (`allow_price_list_edit`, `allow_warehouse_edit`), `header` (`contract`, `price_list`, `warehouse`), договоры точки `contracts` в порядке выбора, активные прайс-листы и склады каталога, `select` — выбранный договор (без него — данные точки изменились или открыты «Реквизиты»); `expect` — заголовок и `notice` (`no_contracts`, `contract_gone` или `null`).
- `totals` — `orderTotals`: валюта, ставка проекта, скидка на заказ и строки; `expect.lines` — по строке входа, `null` — строка без цены, она вне итогов.
- `discount` — `parseDiscount`: `cases` — ввод и `valid` с канонической `value` (`null` — без скидки).
- `delivery_date` — `deliveryWindow` и `checkDeliveryDate` от `today` с выходными `closed_days`; `now` и `time_zone` дают `today` через `zonedDate` (только `@sfa/config`: приложение считает дату своей `localDate`); `expect.dates` — дата → код отказа или `null`.

Новый случай — новый файл; имя начинается с вида проверки (`price-list-…`, `contract-…`, `totals-…`).
