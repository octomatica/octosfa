import { isExistingDate } from "./answers.ts";
import { decimal } from "./decimal.ts";
import type {
  Condition,
  Literal,
  Op,
  Question,
  Template,
  VisitConfig,
} from "./generated/visit-config.ts";
import type { PublishIssue } from "./publish.ts";

// Publication checks of conditions and references (RFC-2 «Валидация», при публикации; ADR-0024,
// ADR-0026): where each source may stand, `q` only backwards and never into another per_product
// block, operators and literals by the type of the value, names of the project catalog, existing
// dates in date bounds.

/**
 * Names of the project catalog a config may refer to (ADR-0026). Extra attributes only: the
 * standard fields of an outlet and a SKU are always there ({@link STANDARD_OUTLET_ATTRIBUTES}).
 */
export type Catalog = {
  /** Keys of the active `outlet_attribute` of the project. */
  outletAttributes: readonly string[];
  /** Keys of the active `product_attribute` of the project. */
  productAttributes: readonly string[];
  /** Keys of the active product lists of the project. */
  productLists: readonly string[];
};

/** Fields of every outlet a condition reads by `attr`, besides the extra attributes (ADR-0026). */
export const STANDARD_OUTLET_ATTRIBUTES = ["city", "region", "chain", "channel"] as const;

/** Fields of every SKU a condition reads by `product_attr`, besides the extra attributes (ADR-0026). */
export const STANDARD_PRODUCT_ATTRIBUTES = ["brand", "category"] as const;

type QuestionType = Question["type"];

const EQUALITY: readonly Op[] = ["eq", "neq", "in", "nin"];
const ORDERED: readonly Op[] = [...EQUALITY, "gt", "gte", "lt", "lte"];

/**
 * Operators by the type of the value besides `answered`/`not_answered` (ADR-0024 п. 2–3); the
 * condition editor of the admin offers the same ones.
 */
export const OPERATORS: Readonly<Record<QuestionType | "attribute", readonly Op[]>> = {
  boolean: EQUALITY,
  number: ORDERED,
  money: ORDERED,
  date: ORDERED,
  text: EQUALITY,
  select: EQUALITY,
  multiselect: ["contains"],
  photo: [],
  daterange: [],
  // Outlet and SKU attributes are strings (mobile.yaml `Outlet.attributes`, ADR-0026).
  attribute: EQUALITY,
};

/** Where a condition stands: what it may read. */
type Place =
  | { kind: "applies_to" }
  | { kind: "product_filter" }
  /** `visible_if` of block `block`; questions of earlier blocks are above it. */
  | { kind: "block"; block: number }
  /** `visible_if` of question `question` of block `block`. */
  | { kind: "question"; block: number; question: number; perProduct: boolean };

/** A question of the template by key, with its position. */
type Ref = { question: Question; block: number; index: number; perProduct: boolean };

const isAbove = (ref: Ref, place: Place): boolean => {
  if (place.kind === "block") return ref.block < place.block;
  if (place.kind === "question") {
    return ref.block < place.block || (ref.block === place.block && ref.index < place.question);
  }
  return false;
};

const show = (value: unknown) => JSON.stringify(value);

/** What the literal of a value of this type must be; `undefined` when `literal` fits. */
function scalarProblem(
  type: QuestionType | "attribute",
  q: Question | undefined,
  literal: unknown,
) {
  switch (type) {
    case "boolean":
      return typeof literal === "boolean" ? undefined : "true or false";
    case "number":
    case "money":
      return decimal(literal) !== undefined ? undefined : "a number or a decimal string";
    case "date":
      return isExistingDate(literal) ? undefined : "an existing date YYYY-MM-DD";
    case "select":
    case "multiselect": {
      const options = q !== undefined && "options" in q ? q.options.map((o) => o.key) : [];
      return typeof literal === "string" && options.includes(literal)
        ? undefined
        : `an option key of the question (${options.join(", ")})`;
    }
    default:
      return typeof literal === "string" ? undefined : "a string";
  }
}

/** Issue of the operator and the literal of a comparison of a value of this type. */
function compareIssue(
  path: string,
  op: Op,
  value: Literal | undefined,
  type: QuestionType | "attribute",
  q: Question | undefined,
): PublishIssue | undefined {
  const what = type === "attribute" ? "an attribute (a string)" : `a ${type} question`;
  if (op === "answered" || op === "not_answered") {
    return value === undefined
      ? undefined
      : { path: `${path}.value`, code: "invalid_literal", message: `${op} takes no value` };
  }
  if (!OPERATORS[type].includes(op)) {
    const allowed = [...OPERATORS[type], "answered", "not_answered"].join(", ");
    return {
      path: `${path}.op`,
      code: "operator_not_allowed",
      message: `${op} does not apply to ${what}: use ${allowed}`,
    };
  }
  const literal = (message: string): PublishIssue => ({
    path: `${path}.value`,
    code: "invalid_literal",
    message,
  });
  if (op === "in" || op === "nin") {
    if (!Array.isArray(value) || value.length === 0) {
      return literal(`${op} takes a non-empty list of values`);
    }
    for (const [i, item] of value.entries()) {
      const problem = scalarProblem(type, q, item);
      if (problem !== undefined) {
        return literal(`Value ${show(item)} at ${i} does not fit ${what}: expected ${problem}`);
      }
    }
    return undefined;
  }
  if (value === undefined) return literal(`${op} needs a value`);
  if (Array.isArray(value)) {
    const hint = OPERATORS[type].includes("in") ? ": use in or nin" : "";
    return literal(`${op} takes one value, not a list${hint}`);
  }
  const problem = scalarProblem(type, q, value);
  return problem === undefined
    ? undefined
    : literal(`Value ${show(value)} does not fit ${what}: expected ${problem}`);
}

const PLACE_NAME: Record<Place["kind"], string> = {
  applies_to: "applies_to",
  product_filter: "product_filter",
  block: "a block condition",
  question: "a question condition",
};

function templateIssues(
  template: Template,
  tp: string,
  catalog: Catalog | undefined,
): PublishIssue[] {
  const issues: PublishIssue[] = [];
  const questions = new Map<string, Ref>();
  const blocks = new Set<string>();
  template.blocks.forEach((b, block) => {
    blocks.add(b.key);
    b.questions.forEach((question, index) => {
      // The first one wins: duplicates are reported by `duplicates`.
      if (!questions.has(question.key)) {
        questions.set(question.key, {
          question,
          block,
          index,
          perProduct: b.repeat.mode === "per_product",
        });
      }
    });
  });
  const outletAttributes = new Set<string>([
    ...STANDARD_OUTLET_ATTRIBUTES,
    ...(catalog?.outletAttributes ?? []),
  ]);
  const productAttributes = new Set<string>([
    ...STANDARD_PRODUCT_ATTRIBUTES,
    ...(catalog?.productAttributes ?? []),
  ]);

  const walk = (condition: Condition, path: string, place: Place) => {
    if ("all" in condition) {
      for (const [i, c] of condition.all.entries()) walk(c, `${path}.all.${i}`, place);
      return;
    }
    if ("any" in condition) {
      for (const [i, c] of condition.any.entries()) walk(c, `${path}.any.${i}`, place);
      return;
    }
    if ("not" in condition) {
      walk(condition.not, `${path}.not`, place);
      return;
    }
    const add = (issue: PublishIssue | undefined) => {
      if (issue !== undefined) issues.push(issue);
    };
    if ("q" in condition) {
      const at = `${path}.q`;
      if (place.kind === "applies_to" || place.kind === "product_filter") {
        add({
          path: at,
          code: "source_not_allowed",
          message: `${PLACE_NAME[place.kind]} cannot read answers: use attr`,
        });
        return;
      }
      const ref = questions.get(condition.q);
      if (ref === undefined) {
        add({
          path: at,
          code: "unknown_question",
          message: blocks.has(condition.q)
            ? `"${condition.q}" is a block, a condition reads only questions`
            : `No question "${condition.q}" in this template`,
        });
        return;
      }
      const sameBlock = place.kind === "question" && ref.block === place.block;
      if (ref.perProduct && !sameBlock) {
        add({
          path: at,
          code: "per_product_reference",
          message: `"${condition.q}" is in a block per product: only questions of that block can read it`,
        });
        return;
      }
      if (!isAbove(ref, place)) {
        add({
          path: at,
          code: "forward_reference",
          message: `"${condition.q}" is not above this condition: a condition reads only earlier questions`,
        });
        return;
      }
      add(compareIssue(path, condition.op, condition.value, ref.question.type, ref.question));
      return;
    }
    if ("attr" in condition) {
      if (catalog !== undefined && !outletAttributes.has(condition.attr)) {
        add({
          path: `${path}.attr`,
          code: "unknown_attribute",
          message: `No outlet attribute "${condition.attr}" in the project`,
        });
        return;
      }
      add(compareIssue(path, condition.op, condition.value, "attribute", undefined));
      return;
    }
    const inProductScope =
      place.kind === "product_filter" || (place.kind === "question" && place.perProduct);
    if (!inProductScope) {
      add({
        path: `${path}.product_attr`,
        code: "source_not_allowed",
        message: `${PLACE_NAME[place.kind]} cannot read SKU attributes: only product_filter and questions of a block per product can`,
      });
      return;
    }
    if (catalog !== undefined && !productAttributes.has(condition.product_attr)) {
      add({
        path: `${path}.product_attr`,
        code: "unknown_product_attribute",
        message: `No SKU attribute "${condition.product_attr}" in the project`,
      });
      return;
    }
    add(compareIssue(path, condition.op, condition.value, "attribute", undefined));
  };

  if (template.applies_to !== undefined) {
    walk(template.applies_to, `${tp}.applies_to`, { kind: "applies_to" });
  }
  template.blocks.forEach((b, block) => {
    const bp = `${tp}.blocks.${block}`;
    if (b.visible_if !== undefined)
      walk(b.visible_if, `${bp}.visible_if`, { kind: "block", block });
    if (b.repeat.mode === "per_product") {
      const list = b.repeat.product_list;
      if (catalog !== undefined && !catalog.productLists.includes(list)) {
        issues.push({
          path: `${bp}.repeat.product_list`,
          code: "unknown_product_list",
          message: `No product list "${list}" in the project`,
        });
      }
      if (b.repeat.product_filter !== undefined) {
        walk(b.repeat.product_filter, `${bp}.repeat.product_filter`, { kind: "product_filter" });
      }
    }
    b.questions.forEach((q, question) => {
      const qp = `${bp}.questions.${question}`;
      if (q.visible_if !== undefined) {
        walk(q.visible_if, `${qp}.visible_if`, {
          kind: "question",
          block,
          question,
          perProduct: b.repeat.mode === "per_product",
        });
      }
      if (q.type === "date" || q.type === "daterange") {
        for (const side of ["min", "max"] as const) {
          const bound = q[side];
          // A relative bound (`-30d`) has no calendar to break; the schema checks its form.
          if (bound !== undefined && !/^[+-]/.test(bound) && !isExistingDate(bound)) {
            issues.push({
              path: `${qp}.${side}`,
              code: "invalid_date",
              message: `${bound} is not an existing date`,
            });
          }
        }
      }
    });
  });
  return issues;
}

/**
 * Issues of conditions and references of every template, in document order. Without `catalog`
 * names of attributes and product lists are not checked.
 */
export function conditionIssues(config: VisitConfig, catalog: Catalog | undefined): PublishIssue[] {
  return config.templates.flatMap((t, ti) => templateIssues(t, `templates.${ti}`, catalog));
}
