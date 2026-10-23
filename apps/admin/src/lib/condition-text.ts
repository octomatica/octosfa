// A condition in words for the condition editor of the visit builder (task 2.10, RFC-4
// «Редактор условий»): «Show if On shelf? = No and format in (super, hyper)». Questions are named by
// their label, options by their label, outlet and SKU attributes by key.
import type { Condition, Literal, Op, Template } from "@sfa/config";
import { t } from "@/i18n";

/** Labels of the questions of a template and of their options, by key. */
export type ConditionNames = {
  questions: ReadonlyMap<string, { label: string; options: ReadonlyMap<string, string> }>;
};

/** Names of the questions of `template`; none — every source is named by its key. */
export function conditionNames(template: Template | undefined): ConditionNames {
  const questions = new Map<string, { label: string; options: Map<string, string> }>();
  for (const block of template?.blocks ?? []) {
    for (const q of block.questions) {
      // The first one wins, as in the evaluator and the publication checks.
      if (questions.has(q.key)) continue;
      const options = new Map<string, string>();
      if (q.type === "select" || q.type === "multiselect") {
        for (const o of q.options) options.set(o.key, o.label);
      }
      questions.set(q.key, { label: q.label, options });
    }
  }
  return { questions };
}

/** A piece of the text: a source name and a value are shown emphasized («Show if *On shelf?* = No»). */
export type TextPart = { text: string; kind: "plain" | "source" | "value" };

/** Where a condition stands, for the leading words of {@link describePlace}. */
export type PlaceKind = "visible_if" | "applies_to" | "product_filter";

/** How each operator reads, in the text and in the operator field of the editor. */
export const OP_TEXT: Record<Op, string> = {
  eq: "=",
  neq: "≠",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  get in() {
    return t().builder.ops.in;
  },
  get nin() {
    return t().builder.ops.nin;
  },
  get contains() {
    return t().builder.ops.contains;
  },
  get answered() {
    return t().builder.ops.answered;
  },
  get not_answered() {
    return t().builder.ops.not_answered;
  },
};

/** A value that is not filled in yet. */
const MISSING = "?";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const plain = (text: string): TextPart => ({ text, kind: "plain" });

/** How one value of the source reads: an option by its label, a boolean answer as Yes/No. */
function valueText(names: ConditionNames, question: string | undefined, value: unknown): string {
  const q = question === undefined ? undefined : names.questions.get(question);
  if (q !== undefined) {
    if (typeof value === "boolean") return value ? t().builder.yes : t().builder.no;
    if (typeof value === "string") return q.options.get(value) ?? value;
  }
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : MISSING;
}

function compareParts(
  names: ConditionNames,
  source: { name: string; question?: string },
  op: Op,
  value: Literal | undefined,
): TextPart[] {
  const parts: TextPart[] = [{ text: source.name, kind: "source" }, plain(` ${OP_TEXT[op]}`)];
  if (op === "answered" || op === "not_answered") return parts;
  if (op === "in" || op === "nin") {
    const items = Array.isArray(value) && value.length > 0 ? value : [undefined];
    parts.push(plain(" ("));
    items.forEach((item, i) => {
      if (i > 0) parts.push(plain(", "));
      parts.push({ text: valueText(names, source.question, item), kind: "value" });
    });
    parts.push(plain(")"));
    return parts;
  }
  parts.push(plain(" "), { text: valueText(names, source.question, value), kind: "value" });
  return parts;
}

const unrecognized = (): TextPart[] => [plain(t().builder.unrecognized)];

/** Whether a condition reads as more than one comparison, so that it needs parentheses inside another. */
const isCompound = (c: unknown): boolean =>
  isRecord(c) &&
  ((Array.isArray(c.all) && c.all.length > 1) || (Array.isArray(c.any) && c.any.length > 1));

function parts(condition: unknown, names: ConditionNames): TextPart[] {
  if (!isRecord(condition)) return unrecognized();
  for (const mode of ["all", "any"] as const) {
    const items = condition[mode];
    if (items === undefined) continue;
    if (!Array.isArray(items) || items.length === 0) return unrecognized();
    const out: TextPart[] = [];
    items.forEach((item, i) => {
      if (i > 0) out.push(plain(mode === "all" ? t().builder.and : t().builder.or));
      const inner = parts(item, names);
      if (isCompound(item)) out.push(plain("("), ...inner, plain(")"));
      else out.push(...inner);
    });
    return out;
  }
  if ("not" in condition) {
    return [plain(t().builder.not), ...parts(condition.not, names), plain(")")];
  }
  const op = condition.op as Op;
  if (typeof op !== "string" || !Object.hasOwn(OP_TEXT, op)) return unrecognized();
  const value = condition.value as Literal | undefined;
  if (typeof condition.q === "string") {
    const label = names.questions.get(condition.q)?.label ?? condition.q;
    return compareParts(names, { name: label, question: condition.q }, op, value);
  }
  for (const key of ["attr", "product_attr"] as const) {
    const name = condition[key];
    if (typeof name === "string") return compareParts(names, { name }, op, value);
  }
  return unrecognized();
}

/** A condition in words, by parts; nested groups of more than one item are in parentheses. */
export function describeCondition(condition: Condition, names: ConditionNames): TextPart[] {
  return parts(condition, names);
}

/** The line under the editor: «Show if …»; no condition — what that means at this place. */
export function describePlace(
  place: PlaceKind,
  condition: Condition | undefined,
  names: ConditionNames,
): TextPart[] {
  const [lead, none] = t().builder.lead[place];
  return condition === undefined
    ? [plain(none)]
    : [plain(lead), ...describeCondition(condition, names)];
}

/** {@link TextPart}s as one string. */
export const joinParts = (text: readonly TextPart[]): string => text.map((p) => p.text).join("");

/** {@link describeCondition} as one string. */
export const conditionText = (condition: Condition, names: ConditionNames): string =>
  joinParts(describeCondition(condition, names));
