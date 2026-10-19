import type { Answer } from "./generated/visit-answers.ts";
import type {
  Block,
  Condition,
  Literal,
  Op,
  Question,
  RepeatPerProduct,
  Template,
} from "./generated/visit-config.ts";

// Condition evaluator (RFC-2 «Язык условий»): template applicability, the SKU snapshot of a
// per_product block and visibility of blocks and questions in one top-down pass. sfa_config
// implements the same algorithm; both run the shared fixtures in contracts/fixtures/conditions/.

/** Outlet or SKU attributes by name, as imported. A missing attribute and `null` have no value. */
export type Attributes = Readonly<Record<string, unknown>>;

/** A SKU of the outlet assortment or of a visit snapshot. */
export type Product = { id: string; attrs: Attributes };

export type VisibilityInput = {
  /** Attributes of the visit outlet. */
  outlet: Attributes;
  /** SKU of each per_product block by block key, fixed at the visit start ({@link productSnapshot}). */
  snapshots: Readonly<Record<string, readonly Product[]>>;
  answers: readonly Answer[];
};

/**
 * Visibility by {@link visibilityKey}: every block, every question of a single block, and every
 * question of a per_product block for each SKU of its snapshot.
 */
export type Visibility = Record<string, boolean>;

/** `key` for a block or a question of a single block, `key@sku` for a question of a per_product block. */
export const visibilityKey = (key: string, product?: string | null): string =>
  product == null ? key : `${key}@${product}`;

/**
 * How a value compares. A question compares by its type; an attribute has no declared type and
 * compares by its JSON value: a number as `number`, a string as `text`, an array as `multiselect`.
 */
type Kind = "boolean" | "decimal" | "date" | "string" | "set" | "none";

/** A value a condition reads; `undefined` when there is none (no answer, hidden, no attribute). */
type Value = { kind: Kind; value: unknown } | undefined;

type Scope = {
  outlet: Attributes;
  product?: Product | undefined;
  question: (key: string) => Value;
};

const noQuestions = (): Value => undefined;

const questionKind = (q: Question): Kind => {
  switch (q.type) {
    case "boolean":
      return "boolean";
    case "number":
    case "money":
      return "decimal";
    case "date":
      return "date";
    case "text":
    case "select":
      return "string";
    case "multiselect":
      return "set";
    default:
      return "none";
  }
};

function attribute(attrs: Attributes, name: string): Value {
  const value = Object.hasOwn(attrs, name) ? attrs[name] : undefined;
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean") return { kind: "boolean", value };
  if (typeof value === "number") return { kind: "decimal", value };
  if (typeof value === "string") return { kind: "string", value };
  if (Array.isArray(value)) return { kind: "set", value };
  return { kind: "none", value };
}

/** An empty photo list is no answer (ADR-0016). */
const isNoAnswer = (q: Question, value: unknown): boolean =>
  q.type === "photo" && Array.isArray(value) && value.length === 0;

// Decimals compare exactly (RFC-2, semantics 5): a JSON number by its shortest decimal form, a
// string in the format of `Decimal` of the contract. Normalized to digits without leading and
// trailing zeros and the position of the decimal point in them.
type Decimal = { negative: boolean; digits: string; point: number };

const decimalString = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?$/;
const numberString = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:e([+-]?[0-9]+))?$/;

function decimal(value: unknown): Decimal | undefined {
  let m: RegExpExecArray | null = null;
  if (typeof value === "string") m = decimalString.exec(value);
  else if (typeof value === "number" && Number.isFinite(value))
    m = numberString.exec(String(value));
  if (m === null) return undefined;
  const [, sign, whole = "", frac = "", exp = "0"] = m;
  const all = whole + frac;
  const lead = all.length - all.replace(/^0+/, "").length;
  const digits = all.slice(lead).replace(/0+$/, "");
  if (digits === "") return { negative: false, digits: "", point: 0 };
  return { negative: sign === "-", digits, point: whole.length + Number(exp) - lead };
}

function compareDecimals(a: Decimal, b: Decimal): number {
  if (a.negative !== b.negative) return a.negative ? -1 : 1;
  const sign = a.negative ? -1 : 1;
  if (a.digits === "" || b.digits === "") {
    return a.digits === b.digits ? 0 : (a.digits === "" ? -1 : 1) * sign;
  }
  if (a.point !== b.point) return (a.point < b.point ? -1 : 1) * sign;
  const length = Math.max(a.digits.length, b.digits.length);
  const x = a.digits.padEnd(length, "0");
  const y = b.digits.padEnd(length, "0");
  return x === y ? 0 : (x < y ? -1 : 1) * sign;
}

/** Order of a value and a literal; `undefined` when they do not compare. */
function order(kind: Kind, value: unknown, literal: unknown): number | undefined {
  switch (kind) {
    case "boolean":
      return typeof value === "boolean" && typeof literal === "boolean"
        ? Number(value) - Number(literal)
        : undefined;
    case "decimal": {
      const a = decimal(value);
      const b = decimal(literal);
      return a === undefined || b === undefined ? undefined : compareDecimals(a, b);
    }
    case "date":
    case "string":
      if (typeof value !== "string" || typeof literal !== "string") return undefined;
      return value === literal ? 0 : value < literal ? -1 : 1;
    default:
      return undefined;
  }
}

const isOrdered = (kind: Kind) => kind === "decimal" || kind === "date";

function compare(op: Op, source: Value, literal: Literal | undefined): boolean {
  // With no value only not_answered is true (RFC-2, semantics 2).
  if (source === undefined) return op === "not_answered";
  const { kind, value } = source;
  switch (op) {
    case "answered":
      return true;
    case "not_answered":
      return false;
    case "eq":
      return order(kind, value, literal) === 0;
    case "neq": {
      const o = order(kind, value, literal);
      return o !== undefined && o !== 0;
    }
    case "in":
    case "nin": {
      if (!Array.isArray(literal)) return false;
      const orders = literal.map((l) => order(kind, value, l));
      if (orders.includes(undefined)) return false;
      return op === "in" ? orders.includes(0) : !orders.includes(0);
    }
    case "contains":
      return kind === "set" && Array.isArray(value) && typeof literal === "string"
        ? value.includes(literal)
        : false;
    default: {
      if (!isOrdered(kind)) return false;
      const o = order(kind, value, literal);
      if (o === undefined) return false;
      if (op === "gt") return o > 0;
      if (op === "gte") return o >= 0;
      if (op === "lt") return o < 0;
      return o <= 0;
    }
  }
}

function evaluate(condition: Condition | undefined, scope: Scope): boolean {
  if (condition === undefined) return true;
  if ("all" in condition) return condition.all.every((c) => evaluate(c, scope));
  if ("any" in condition) return condition.any.some((c) => evaluate(c, scope));
  if ("not" in condition) return !evaluate(condition.not, scope);
  if ("q" in condition) return compare(condition.op, scope.question(condition.q), condition.value);
  if ("attr" in condition) {
    return compare(condition.op, attribute(scope.outlet, condition.attr), condition.value);
  }
  const product = scope.product;
  const value =
    product === undefined ? undefined : attribute(product.attrs, condition.product_attr);
  return compare(condition.op, value, condition.value);
}

/** Whether a visit by this template can start at the outlet (`applies_to`; none — everywhere). */
export function templateApplies(template: Template, outlet: Attributes): boolean {
  return evaluate(template.applies_to, { outlet, question: noQuestions });
}

/**
 * SKU of a per_product block for a visit: the outlet assortment of its product list filtered by
 * `product_filter`, in assortment order (RFC-2 «Фильтр SKU»).
 */
export function productSnapshot(
  repeat: RepeatPerProduct,
  outlet: Attributes,
  assortment: readonly Product[],
): Product[] {
  return assortment.filter((product) =>
    evaluate(repeat.product_filter, { outlet, product, question: noQuestions }),
  );
}

/**
 * Visibility of blocks and questions of a template in one top-down pass (RFC-2 «Язык условий»).
 * A condition sees only questions above it: a hidden or unanswered one has no value. Inside a
 * per_product block a question of the same block gives its answer for the same SKU; a question of
 * a per_product block has no value anywhere else.
 */
export function computeVisibility(template: Template, input: VisibilityInput): Visibility {
  const byKey = new Map<string, Answer[]>();
  for (const a of input.answers) {
    const same = byKey.get(a.key);
    if (same === undefined) byKey.set(a.key, [a]);
    else same.push(a);
  }
  // The first answer counts, as in validateAnswers: later ones are duplicates.
  const answer = (q: Question, product: string | null): Value => {
    for (const a of byKey.get(q.key) ?? []) {
      if ((a.product ?? null) === product && !isNoAnswer(q, a.value)) {
        return { kind: questionKind(q), value: a.value };
      }
    }
    return undefined;
  };

  const visible: Visibility = {};
  const above = new Map<string, { question: Question; block: Block }>();
  const scope = (block?: Block, product?: Product): Scope => ({
    outlet: input.outlet,
    product,
    question: (key) => {
      const ref = above.get(key);
      if (ref === undefined) return undefined;
      if (ref.block.repeat.mode === "single") {
        return visible[key] === true ? answer(ref.question, null) : undefined;
      }
      if (ref.block !== block || product === undefined) return undefined;
      return visible[visibilityKey(key, product.id)] === true
        ? answer(ref.question, product.id)
        : undefined;
    },
  });

  for (const block of template.blocks) {
    const shown = evaluate(block.visible_if, scope());
    visible[block.key] = shown;
    const products =
      block.repeat.mode === "single" ? undefined : (input.snapshots[block.key] ?? []);
    for (const q of block.questions) {
      if (products === undefined) {
        visible[q.key] = shown && evaluate(q.visible_if, scope(block));
      } else {
        for (const p of products) {
          visible[visibilityKey(q.key, p.id)] = shown && evaluate(q.visible_if, scope(block, p));
        }
      }
      above.set(q.key, { question: q, block });
    }
  }
  return visible;
}
