import type { z } from "zod";
import { ru as zodRu } from "zod/locales";

// Texts of publication issues by language (ADR-0094 п. 7): the checks decide the code, the path and
// the values; the text is built here for the language the caller passes (the API — the language of
// the request). English is the source; `ru` has the same shape, `tsc` checks it.

/** Languages of the texts of {@link PublishIssue}. */
export type PublishLocale = "en" | "ru";

/** Type of a value a condition compares: a question type, or an attribute (a string). */
export type ValueKind = string;

/** What a key is: `block`, or the type of a question. */
export type KeyKindName = string;

/** Where a condition stands. */
export type PlaceName = "applies_to" | "product_filter" | "block" | "question";

/** Whose namespace a repeated key is in. */
export type KeyScope = "template" | "template_member" | "option";

/** What a literal must be, when it does not fit. */
export type LiteralNeed =
  | { kind: "boolean" | "decimal" | "date" | "string" }
  | { kind: "option"; options: readonly string[] };

const json = (value: unknown) => JSON.stringify(value);

const en = {
  duplicateKey: (key: string, scope: KeyScope, first: string) =>
    `Key "${key}" is already used by ${
      scope === "template"
        ? "another template"
        : scope === "option"
          ? "another option of this question"
          : "a block or question of this template"
    } at ${first}`,
  keyTypeChanged: (key: string, before: KeyKindName, version: number) =>
    `Key "${key}" was ${enKind(before)} in version ${version}; a key never changes its type, use a new key`,
  keyTypeMismatch: (key: string, first: KeyKindName, path: string) =>
    `Key "${key}" is ${enKind(first)} at ${path}; the same key in another template must be the same type`,
  schemaVersion: (version: number, max: number) =>
    `schema_version ${version} is not supported: the highest is ${max}`,
  takesNoValue: (op: string) => `${op} takes no value`,
  operatorNotAllowed: (op: string, kind: ValueKind, allowed: readonly string[]) =>
    `${op} does not apply to ${enValue(kind)}: use ${allowed.join(", ")}`,
  needsList: (op: string) => `${op} takes a non-empty list of values`,
  itemDoesNotFit: (item: unknown, index: number, kind: ValueKind, need: LiteralNeed) =>
    `Value ${json(item)} at ${index} does not fit ${enValue(kind)}: expected ${enNeed(need)}`,
  needsValue: (op: string) => `${op} needs a value`,
  oneValue: (op: string, inOrNin: boolean) =>
    `${op} takes one value, not a list${inOrNin ? ": use in or nin" : ""}`,
  valueDoesNotFit: (value: unknown, kind: ValueKind, need: LiteralNeed) =>
    `Value ${json(value)} does not fit ${enValue(kind)}: expected ${enNeed(need)}`,
  readsNoAnswers: (place: PlaceName) => `${enPlace(place)} cannot read answers: use attr`,
  isBlock: (key: string) => `"${key}" is a block, a condition reads only questions`,
  noQuestion: (key: string) => `No question "${key}" in this template`,
  perProduct: (key: string) =>
    `"${key}" is in a block per product: only questions of that block can read it`,
  notAbove: (key: string) =>
    `"${key}" is not above this condition: a condition reads only earlier questions`,
  noOutletAttribute: (name: string) => `No outlet attribute "${name}" in the project`,
  readsNoSkuAttributes: (place: PlaceName) =>
    `${enPlace(place)} cannot read SKU attributes: only product_filter and questions of a block per product can`,
  noSkuAttribute: (name: string) => `No SKU attribute "${name}" in the project`,
  noProductList: (name: string) => `No product list "${name}" in the project`,
  notExistingDate: (bound: string) => `${bound} is not an existing date`,
  oneOf: (values: readonly unknown[]) =>
    `Invalid option: expected one of ${values.map(json).join("|")}`,
};

function enKind(kind: KeyKindName) {
  return kind === "block" ? "a block" : `a ${kind} question`;
}

function enValue(kind: ValueKind) {
  return kind === "attribute" ? "an attribute (a string)" : `a ${kind} question`;
}

function enPlace(place: PlaceName) {
  if (place === "block") return "a block condition";
  if (place === "question") return "a question condition";
  return place;
}

function enNeed(need: LiteralNeed) {
  switch (need.kind) {
    case "boolean":
      return "true or false";
    case "decimal":
      return "a number or a decimal string";
    case "date":
      return "an existing date YYYY-MM-DD";
    case "option":
      return `an option key of the question (${need.options.join(", ")})`;
    default:
      return "a string";
  }
}

export type PublishTexts = typeof en;

/** Question types as the builder of the admin names them in Russian. */
const RU_TYPES: Record<string, string> = {
  boolean: "«да/нет»",
  number: "«число»",
  money: "«деньги»",
  date: "«дата»",
  text: "«текст»",
  select: "«выбор»",
  multiselect: "«множественный выбор»",
  photo: "«фото»",
  daterange: "«период»",
};

const ruType = (type: string) => RU_TYPES[type] ?? `«${type}»`;

function ruKind(kind: KeyKindName) {
  return kind === "block" ? "блоком" : `вопросом типа ${ruType(kind)}`;
}

function ruValue(kind: ValueKind) {
  return kind === "attribute" ? "атрибуту (строке)" : `вопросу типа ${ruType(kind)}`;
}

function ruPlace(place: PlaceName) {
  if (place === "block") return "Условие блока";
  if (place === "question") return "Условие вопроса";
  return place;
}

function ruNeed(need: LiteralNeed) {
  switch (need.kind) {
    case "boolean":
      return "true или false";
    case "decimal":
      return "число или десятичная строка";
    case "date":
      return "существующая дата ГГГГ-ММ-ДД";
    case "option":
      return `ключ варианта вопроса (${need.options.join(", ")})`;
    default:
      return "строка";
  }
}

const ru: PublishTexts = {
  duplicateKey: (key, scope, first) =>
    `Ключ "${key}" уже занят: ${
      scope === "template"
        ? "другой шаблон"
        : scope === "option"
          ? "другой вариант этого вопроса"
          : "блок или вопрос этого шаблона"
    } в ${first}`,
  keyTypeChanged: (key, before, version) =>
    `Ключ "${key}" был ${ruKind(before)} в версии ${version}; тип ключа не меняется, возьмите новый ключ`,
  keyTypeMismatch: (key, first, path) =>
    `Ключ "${key}" в ${path} — ${first === "block" ? "блок" : `вопрос типа ${ruType(first)}`}; тот же ключ в другом шаблоне должен быть того же типа`,
  schemaVersion: (version, max) =>
    `schema_version ${version} не поддерживается: самая новая — ${max}`,
  takesNoValue: (op) => `${op} не принимает значение`,
  operatorNotAllowed: (op, kind, allowed) =>
    `${op} не подходит к ${ruValue(kind)}: используйте ${allowed.join(", ")}`,
  needsList: (op) => `${op} принимает непустой список значений`,
  itemDoesNotFit: (item, index, kind, need) =>
    `Значение ${json(item)} на месте ${index} не подходит к ${ruValue(kind)}: ожидается ${ruNeed(need)}`,
  needsValue: (op) => `${op} требует значение`,
  oneValue: (op, inOrNin) =>
    `${op} принимает одно значение, не список${inOrNin ? ": используйте in или nin" : ""}`,
  valueDoesNotFit: (value, kind, need) =>
    `Значение ${json(value)} не подходит к ${ruValue(kind)}: ожидается ${ruNeed(need)}`,
  readsNoAnswers: (place) => `${ruPlace(place)} не читает ответы: используйте attr`,
  isBlock: (key) => `"${key}" — блок, условие читает только вопросы`,
  noQuestion: (key) => `В этом шаблоне нет вопроса "${key}"`,
  perProduct: (key) => `"${key}" — в блоке по SKU: его читают только вопросы этого блока`,
  notAbove: (key) => `"${key}" не выше этого условия: условие читает только предыдущие вопросы`,
  noOutletAttribute: (name) => `В проекте нет атрибута точки "${name}"`,
  readsNoSkuAttributes: (place) =>
    `${ruPlace(place)} не читает атрибуты SKU: их читают только product_filter и вопросы блока по SKU`,
  noSkuAttribute: (name) => `В проекте нет атрибута SKU "${name}"`,
  noProductList: (name) => `В проекте нет списка SKU "${name}"`,
  notExistingDate: (bound) => `${bound} — несуществующая дата`,
  oneOf: (values) => `Неверный вариант: ожидалось одно из ${values.map(json).join("|")}`,
};

const TEXTS: Record<PublishLocale, PublishTexts> = { en, ru };

/** Texts of publication issues in `locale`. */
export const publishTexts = (locale: PublishLocale = "en"): PublishTexts => TEXTS[locale];

/** Zod's own texts of a schema issue in `locale`; `undefined` — Zod's default (English). */
export const zodErrors = (locale: PublishLocale = "en"): z.core.$ZodErrorMap | undefined =>
  locale === "ru" ? zodRu().localeError : undefined;
