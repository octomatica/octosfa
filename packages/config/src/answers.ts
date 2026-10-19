import {
  type Attributes,
  computeVisibility,
  isNoAnswer,
  type Product,
  visibilityKey,
} from "./conditions.ts";
import { compareDecimals, decimal, decimalString } from "./decimal.ts";
import type { Answer, AnswerError, AnswerErrorCode } from "./generated/visit-answers.ts";
import type {
  Block,
  DateQuestion,
  DaterangeQuestion,
  MoneyQuestion,
  MultiselectQuestion,
  NumberQuestion,
  PhotoQuestion,
  Question,
  Template,
  TextQuestion,
  VisitConfig,
} from "./generated/visit-config.ts";

// Answer validation (RFC-2 «Валидация», steps 1–5; ADR-0016, ADR-0025). sfa_config implements
// the same algorithm; both run the shared fixtures in contracts/fixtures/answers/.

// `Answer`, `AnswerError` and `AnswerErrorCode` are generated from
// contracts/visit-answers.schema.json, the schema the mobile API uses too (ADR-0017). A missing
// product and `"product": null` both mean no SKU.
export type { Answer, AnswerError, AnswerErrorCode };

/** What the answers of a visit are checked against besides the template (ADR-0025 п. 1). */
export type AnswerContext = {
  /** Attributes of the visit outlet; none by default. */
  outlet?: Attributes;
  /**
   * SKU of each per_product block by block key, fixed at the visit start. A template with a
   * per_product block throws without its snapshot: an empty one is `[]`.
   */
  snapshots?: Readonly<Record<string, readonly Product[]>>;
  /**
   * Local date of the visit start in the outlet time zone, `YYYY-MM-DD`. Relative date bounds
   * (`"-30d"`) count from it; checking an answer against such a bound throws without it.
   */
  date?: string;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Dates are compared as days since 1970-01-01 of the proleptic Gregorian calendar.
const isoDate = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const relativeDate = /^([+-])([0-9]+)d$/;

function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Day number of an existing date `YYYY-MM-DD`; `undefined` for anything else. */
function day(value: unknown): number | undefined {
  const m = typeof value === "string" ? isoDate.exec(value) : null;
  if (m === null) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const length = mo === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(mo) ? 30 : 31;
  if (mo < 1 || mo > 12 || d < 1 || d > length) return undefined;
  return daysFromCivil(y, mo, d);
}

/** Whether `value` is an existing date `YYYY-MM-DD` (publication rejects `"2026-02-31"`). */
export const isExistingDate = (value: unknown): boolean => day(value) !== undefined;

/** Day number of a bound: absolute, or relative to the visit date (ADR-0025 п. 2). */
function bound(value: string, visitDate: string | undefined): number {
  const relative = relativeDate.exec(value);
  if (relative === null) {
    const d = day(value);
    if (d === undefined) throw new Error(`date bound ${value} is not a date`);
    return d;
  }
  const visit = day(visitDate);
  if (visit === undefined) throw new Error(`date bound ${value} needs the visit date`);
  // Beyond 10^8 days every bound is past any date of four-digit years.
  const digits = (relative[2] ?? "").replace(/^0+/, "");
  const n = digits.length > 8 ? 1e8 : Number(digits);
  return relative[1] === "-" ? visit - n : visit + n;
}

function decimalError(value: unknown, min?: unknown, max?: unknown): AnswerErrorCode | undefined {
  const v = decimal(value);
  if (v === undefined) return "invalid_value";
  const lo = min === undefined ? undefined : decimal(min);
  const hi = max === undefined ? undefined : decimal(max);
  if (lo !== undefined && compareDecimals(v, lo) < 0) return "too_small";
  if (hi !== undefined && compareDecimals(v, hi) > 0) return "too_large";
  return undefined;
}

function numberError(q: NumberQuestion, value: unknown): AnswerErrorCode | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return "invalid_value";
  const d = decimal(value);
  if (q.integer === true && d !== undefined && d.point < d.digits.length) return "invalid_value";
  return decimalError(value, q.min, q.max);
}

function moneyError(q: MoneyQuestion, value: unknown): AnswerErrorCode | undefined {
  if (typeof value !== "string" || !decimalString.test(value)) return "invalid_value";
  return decimalError(value, q.min, q.max);
}

function textError(q: TextQuestion, value: unknown): AnswerErrorCode | undefined {
  if (typeof value !== "string") return "invalid_value";
  if (q.max_length !== undefined && [...value].length > q.max_length) return "too_long";
  return undefined;
}

function multiselectError(q: MultiselectQuestion, value: unknown): AnswerErrorCode | undefined {
  if (!Array.isArray(value)) return "invalid_value";
  const keys = new Set(q.options.map((o) => o.key));
  if (!value.every((v) => typeof v === "string" && keys.has(v))) return "invalid_value";
  if (new Set(value).size !== value.length) return "invalid_value";
  if (q.min_selected !== undefined && value.length < q.min_selected) return "too_few";
  if (q.max_selected !== undefined && value.length > q.max_selected) return "too_many";
  return undefined;
}

function photoError(q: PhotoQuestion, value: unknown): AnswerErrorCode | undefined {
  if (!Array.isArray(value)) return "invalid_value";
  const ids = value.map((id) => (typeof id === "string" ? id.toLowerCase() : id));
  if (!ids.every((id) => typeof id === "string" && uuid.test(id))) return "invalid_value";
  if (new Set(ids).size !== ids.length) return "invalid_value";
  if (q.min_count !== undefined && ids.length < q.min_count) return "too_few";
  if (q.max_count !== undefined && ids.length > q.max_count) return "too_many";
  return undefined;
}

function dateError(q: DateQuestion, value: unknown, visit?: string): AnswerErrorCode | undefined {
  const d = day(value);
  if (d === undefined) return "invalid_value";
  if (q.min !== undefined && d < bound(q.min, visit)) return "too_small";
  if (q.max !== undefined && d > bound(q.max, visit)) return "too_large";
  return undefined;
}

function daterangeError(
  q: DaterangeQuestion,
  value: unknown,
  visit?: string,
): AnswerErrorCode | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "invalid_value";
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes("from") || !keys.includes("to")) return "invalid_value";
  const { from, to } = value as { from: unknown; to: unknown };
  const f = day(from);
  const t = day(to);
  if (f === undefined || t === undefined) return "invalid_value";
  if (f > t) return "invalid_range";
  if (q.min !== undefined && f < bound(q.min, visit)) return "too_small";
  if (q.max !== undefined && t > bound(q.max, visit)) return "too_large";
  if (q.max_days !== undefined && t - f + 1 > q.max_days) return "period_too_long";
  return undefined;
}

/** The first failed check of a value by its type (ADR-0025 п. 6). */
function valueError(q: Question, value: unknown, visit?: string): AnswerErrorCode | undefined {
  switch (q.type) {
    case "boolean":
      return typeof value === "boolean" ? undefined : "invalid_value";
    case "number":
      return numberError(q, value);
    case "money":
      return moneyError(q, value);
    case "text":
      return textError(q, value);
    case "select":
      return typeof value === "string" && q.options.some((o) => o.key === value)
        ? undefined
        : "invalid_value";
    case "multiselect":
      return multiselectError(q, value);
    case "photo":
      return photoError(q, value);
    case "date":
      return dateError(q, value, visit);
    case "daterange":
      return daterangeError(q, value, visit);
  }
}

/** What became of one answer (ADR-0025 п. 4). */
type Outcome =
  | { kind: "unknown_key" | "hidden" }
  | { kind: "unknown_product" | "none" | "duplicate"; question: Question }
  | { kind: "answer"; question: Question; code: AnswerErrorCode | undefined };

type Checked = {
  outcomes: Outcome[];
  /** `key` of a single block or `key@sku` of a per_product block, once an answer starts it. */
  started: Set<string>;
  /** `visibilityKey` of each answered question. */
  answered: Set<string>;
  visible: Record<string, boolean>;
  snapshots: Readonly<Record<string, readonly Product[]>>;
};

function check(template: Template, answers: readonly Answer[], context: AnswerContext): Checked {
  const snapshots = context.snapshots ?? {};
  for (const block of template.blocks) {
    if (block.repeat.mode === "per_product" && snapshots[block.key] === undefined) {
      throw new Error(`block ${block.key} needs its SKU snapshot`);
    }
  }
  const visible = computeVisibility(template, {
    outlet: context.outlet ?? {},
    snapshots,
    answers,
  });
  const owner = new Map<string, { question: Question; block: Block }>();
  for (const block of template.blocks) {
    for (const question of block.questions) owner.set(question.key, { question, block });
  }

  const started = new Set<string>();
  const answered = new Set<string>();
  const outcomes = answers.map((a): Outcome => {
    const ref = owner.get(a.key);
    if (ref === undefined) return { kind: "unknown_key" };
    const { question, block } = ref;
    const product = a.product ?? null;
    if (block.repeat.mode === "single") {
      if (product !== null) return { kind: "unknown_product", question };
    } else if (product === null || !(snapshots[block.key] ?? []).some((p) => p.id === product)) {
      return { kind: "unknown_product", question };
    }
    const at = visibilityKey(a.key, product);
    if (visible[at] !== true) return { kind: "hidden" };
    if (isNoAnswer(question, a.value)) return { kind: "none", question };
    started.add(visibilityKey(block.key, product));
    if (answered.has(at)) return { kind: "duplicate", question };
    answered.add(at);
    return { kind: "answer", question, code: valueError(question, a.value, context.date) };
  });
  return { outcomes, started, answered, visible, snapshots };
}

/**
 * Errors in the answers to one template, ordered as in ADR-0025 п. 8. Empty when the visit is
 * valid. Answers to hidden questions are ignored ({@link withoutHidden}).
 */
export function validateAnswers(
  template: Template,
  answers: readonly Answer[],
  context: AnswerContext = {},
): AnswerError[] {
  const { outcomes, started, answered, visible, snapshots } = check(template, answers, context);
  const errors: AnswerError[] = [];
  const error = (key: string, product: string | null | undefined, code: AnswerErrorCode) => {
    errors.push(product == null ? { key, code } : { key, product, code });
  };

  for (const block of template.blocks) {
    // A single block has one «SKU»: none.
    const products =
      block.repeat.mode === "single" ? [null] : (snapshots[block.key] ?? []).map((p) => p.id);
    for (const p of products) {
      if (visible[block.key] === true && block.required === true) {
        if (!started.has(visibilityKey(block.key, p))) error(block.key, p, "required");
      }
    }
    for (const q of block.questions) {
      outcomes.forEach((o, i) => {
        if (!("question" in o) || o.question !== q) return;
        const a = answers[i] as Answer;
        if (o.kind === "unknown_product") error(q.key, a.product, "unknown_product");
        else if (o.kind === "duplicate") error(q.key, a.product, "duplicate");
        else if (o.kind === "answer" && o.code !== undefined) error(q.key, a.product, o.code);
      });
      if (q.required !== true) continue;
      for (const p of products) {
        const at = visibilityKey(q.key, p);
        if (started.has(visibilityKey(block.key, p)) && visible[at] === true && !answered.has(at)) {
          error(q.key, p, "required");
        }
      }
    }
  }

  outcomes.forEach((o, i) => {
    const a = answers[i] as Answer;
    if (o.kind === "unknown_key") error(a.key, a.product, "unknown_key");
  });
  return errors;
}

/**
 * The answers without those to hidden questions, in their order (RFC-2 «Валидация», step 2): the
 * device sends them and the server stores them.
 */
export function withoutHidden(
  template: Template,
  answers: readonly Answer[],
  context: AnswerContext = {},
): Answer[] {
  const { outcomes } = check(template, answers, context);
  return answers.filter((_, i) => outcomes[i]?.kind !== "hidden");
}

export type UnsupportedFeature = {
  path: string;
  feature: "question_type" | "per_product" | "visible_if" | "applies_to" | "allow_gallery";
};

/**
 * What a config uses beyond slice 1: publishing rejects it, since the app cannot render it yet
 * (ADR-0015). Empty when the config is publishable in slice 1.
 */
export function slice1Unsupported(config: VisitConfig): UnsupportedFeature[] {
  const found: UnsupportedFeature[] = [];
  config.templates.forEach((t, ti) => {
    const tp = `templates.${ti}`;
    if (t.applies_to !== undefined) found.push({ path: `${tp}.applies_to`, feature: "applies_to" });
    t.blocks.forEach((b, bi) => {
      const bp = `${tp}.blocks.${bi}`;
      if (b.repeat.mode !== "single") found.push({ path: `${bp}.repeat`, feature: "per_product" });
      if (b.visible_if !== undefined)
        found.push({ path: `${bp}.visible_if`, feature: "visible_if" });
      b.questions.forEach((q, qi) => {
        const qp = `${bp}.questions.${qi}`;
        if (q.type !== "boolean" && q.type !== "photo") {
          found.push({ path: `${qp}.type`, feature: "question_type" });
        }
        if (q.visible_if !== undefined)
          found.push({ path: `${qp}.visible_if`, feature: "visible_if" });
        if (q.type === "photo" && q.allow_gallery === true) {
          found.push({ path: `${qp}.allow_gallery`, feature: "allow_gallery" });
        }
      });
    });
  });
  return found;
}
