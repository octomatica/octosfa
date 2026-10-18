# Общие фикстуры

Поведение конфигурации визита задаётся фикстурами, а не кодом ([RFC-2 §«Общие тест-фикстуры»](../../docs/rfc/0002-visit-config.md#общие-тест-фикстуры)). Одни и те же файлы читают тесты `@sfa/config` (TS) и `sfa_config` (Dart); расхождение — красный CI.

| Каталог | Что |
| --- | --- |
| `configs/` | готовые документы конфигурации; на них ссылаются фикстуры (`standard_visit.json` — пример из RFC-2, `slice1_visit.json` — визит среза 1) |
| `schema/` | документ и ожидаемый результат проверки схемой |
| `answers/` | ответы визита и ожидаемые ошибки валидатора ([ADR-0016](../../docs/adr/0016-answer-validation-codes.md)) |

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
- `answers` — ответы `{key, product?, value}` в порядке поступления.
- `errors` — результат `validateAnswers` целиком и по порядку: коды и порядок — [ADR-0016](../../docs/adr/0016-answer-validation-codes.md).

Новый случай — новый файл; имя говорит, что проверяется (`photo-too-few`, `valid-everything`).
