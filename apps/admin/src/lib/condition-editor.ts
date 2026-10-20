// Model of the condition editor of the visit builder (task 2.10, RFC-4 «Редактор условий»): groups
// «All of» / «Any of» with rows «source · operator · value», up to three levels; which sources a
// condition may read at its place, operators and the value field by the type of the source
// (RFC-2 «Где что доступно», ADR-0024, ADR-0026). Pure logic: the screen comes with the builder.
//
// Decisions of this model:
// - The root is always a group. A bare comparison (or `not`) at the root opens as «All of» with one
//   item and `bare: true`; such a root with one row or one read-only item is saved bare again, so
//   `{q,…}` stays `{q,…}` and `{all:[{q,…}]}` stays `{all:[…]}`. A new condition starts bare.
// - What the editor cannot express is kept as a read-only item with its text: `not` (the editor
//   has no negation), a group deeper than {@link MAX_GROUP_DEPTH}, an unrecognized form. It is saved
//   back unchanged; the screen shows it and offers to replace it.
// - A nested group left empty is dropped on save; an empty root means no condition.
import {
  type Catalog,
  CONDITION_OPERATORS,
  type Condition,
  conditionIssues,
  decimal,
  isExistingDate,
  type Literal,
  type Op,
  type PublishIssue,
  type Question,
  STANDARD_OUTLET_ATTRIBUTES,
  STANDARD_PRODUCT_ATTRIBUTES,
  type Template,
  type VisitConfig,
} from "@sfa/config";
import { type ConditionNames, conditionNames, conditionText } from "./condition-text";

/** Levels of groups, the root included (RFC-4: «вложенность до 3»). */
export const MAX_GROUP_DEPTH = 3;

export type GroupMode = "all" | "any";

/** What a row reads: an answer (`q`), an outlet attribute (`attr`) or a SKU attribute (`product_attr`). */
export type Source = { kind: "q" | "attr" | "product_attr"; key: string };

/** A comparison. `value` is the literal as it goes into the document. */
export type ConditionRow = { kind: "row"; source: Source; op: Op; value?: Literal };

/** Why an item is read-only. */
export type ReadOnlyReason = "not" | "too_deep" | "unknown";

/** A part of the condition the editor cannot express; kept as it is. */
export type ReadOnlyItem = {
  kind: "readonly";
  reason: ReadOnlyReason;
  condition: Condition;
  /** The condition in words, to show instead of rows. */
  text: string;
};

export type ConditionGroup = { kind: "group"; mode: GroupMode; items: EditorItem[] };

export type EditorItem = ConditionRow | ConditionGroup | ReadOnlyItem;

/** The edited condition. `bare`: one item at the root is saved without the group around it. */
export type EditorRoot = ConditionGroup & { bare: boolean };

/** Every operator of the language (RFC-2). */
const OPS = new Set<string>([
  ...Object.values(CONDITION_OPERATORS).flat(),
  "answered",
  "not_answered",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isScalar = (value: unknown) =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean";

const isLiteral = (value: unknown): value is Literal =>
  isScalar(value) || (Array.isArray(value) && value.every(isScalar));

const SOURCE_KINDS = ["q", "attr", "product_attr"] as const;

/** A comparison as a row; `undefined` when it has another form (extra fields, two sources). */
function toRow(c: Record<string, unknown>): ConditionRow | undefined {
  const sources = SOURCE_KINDS.filter((k) => k in c);
  const [kind] = sources;
  if (sources.length !== 1 || kind === undefined) return undefined;
  const key = c[kind];
  if (typeof key !== "string" || typeof c.op !== "string" || !OPS.has(c.op)) return undefined;
  if (Object.keys(c).some((k) => k !== kind && k !== "op" && k !== "value")) return undefined;
  const row: ConditionRow = { kind: "row", source: { kind, key }, op: c.op as Op };
  if (!("value" in c)) return row;
  return isLiteral(c.value) ? { ...row, value: c.value } : undefined;
}

function toItem(c: Condition, depth: number, names: ConditionNames): EditorItem {
  const readonly = (reason: ReadOnlyReason): ReadOnlyItem => ({
    kind: "readonly",
    reason,
    condition: c,
    text: conditionText(c, names),
  });
  const value: unknown = c;
  if (!isRecord(value)) return readonly("unknown");
  const keys = Object.keys(value);
  for (const mode of ["all", "any"] as const) {
    if (!(mode in value)) continue;
    const items = value[mode];
    if (keys.length !== 1 || !Array.isArray(items) || items.length === 0) {
      return readonly("unknown");
    }
    if (depth > MAX_GROUP_DEPTH) return readonly("too_deep");
    return {
      kind: "group",
      mode,
      items: (items as Condition[]).map((item) => toItem(item, depth + 1, names)),
    };
  }
  if ("not" in value) return readonly(keys.length === 1 && isRecord(value.not) ? "not" : "unknown");
  return toRow(value) ?? readonly("unknown");
}

/**
 * The editor model of a condition (none — an empty root). `names` give the text of read-only items;
 * without them sources are named by key.
 */
export function fromCondition(
  condition: Condition | undefined,
  names: ConditionNames = conditionNames(undefined),
): EditorRoot {
  if (condition === undefined) return { kind: "group", mode: "all", items: [], bare: true };
  const item = toItem(condition, 1, names);
  return item.kind === "group"
    ? { ...item, bare: false }
    : { kind: "group", mode: "all", items: [item], bare: true };
}

function fromItem(item: EditorItem): Condition | undefined {
  if (item.kind === "readonly") return item.condition;
  if (item.kind === "row") {
    const { source, op, value } = item;
    const base = { op, ...(value === undefined ? {} : { value }) };
    if (source.kind === "q") return { q: source.key, ...base };
    if (source.kind === "attr") return { attr: source.key, ...base };
    return { product_attr: source.key, ...base };
  }
  const items = item.items.map(fromItem).filter((c) => c !== undefined);
  const [first, ...rest] = items;
  if (first === undefined) return undefined;
  return item.mode === "all" ? { all: [first, ...rest] } : { any: [first, ...rest] };
}

/** The condition to save; `undefined` — no condition (the field is removed from the document). */
export function toCondition(root: EditorRoot): Condition | undefined {
  const [only] = root.items;
  if (root.bare && root.items.length === 1 && only !== undefined && only.kind !== "group") {
    return fromItem(only);
  }
  return fromItem(root);
}

// ——— Changes of the tree. A path is the indexes of items from the root; [] is the root. ———

/** Level of the group at `path`: the root is 1. */
export const groupDepth = (path: readonly number[]): number => path.length + 1;

/** Whether a group may be added into the group at `path`. */
export const canAddGroup = (path: readonly number[]): boolean => groupDepth(path) < MAX_GROUP_DEPTH;

function mapGroup(
  group: ConditionGroup,
  path: readonly number[],
  change: (group: ConditionGroup) => ConditionGroup,
): ConditionGroup {
  const [index, ...rest] = path;
  if (index === undefined) return change(group);
  const child = group.items[index];
  if (child?.kind !== "group") throw new Error(`No group at ${path.join(".")}`);
  const items = [...group.items];
  items[index] = mapGroup(child, rest, change);
  return { ...group, items };
}

const withGroup = (
  root: EditorRoot,
  path: readonly number[],
  change: (group: ConditionGroup) => ConditionGroup,
): EditorRoot => ({ ...mapGroup(root, path, change), bare: root.bare });

/** Levels of groups `item` brings: 0 for a row or a read-only item, 1 + its deepest child group. */
export function groupLevels(item: EditorItem): number {
  if (item.kind !== "group") return 0;
  return 1 + Math.max(0, ...item.items.map(groupLevels));
}

/** Whether `item` (with the groups inside it) fits into the group at `path`. */
export const fitsAt = (path: readonly number[], item: EditorItem): boolean =>
  groupDepth(path) + groupLevels(item) <= MAX_GROUP_DEPTH;

function checkDepth(path: readonly number[], item: EditorItem) {
  if (!fitsAt(path, item)) throw new Error(`Groups nest at most ${MAX_GROUP_DEPTH} levels`);
}

/**
 * Appends `item` to the group at `path`; groups deeper than {@link MAX_GROUP_DEPTH}, counting the
 * groups inside `item`, throw.
 */
export function addItem(root: EditorRoot, path: readonly number[], item: EditorItem): EditorRoot {
  checkDepth(path, item);
  return withGroup(root, path, (g) => ({ ...g, items: [...g.items, item] }));
}

/** Replaces the item at `path` (not the root). */
export function replaceItem(
  root: EditorRoot,
  path: readonly number[],
  item: EditorItem,
): EditorRoot {
  const parent = path.slice(0, -1);
  const index = path.at(-1);
  if (index === undefined) throw new Error("The root is not an item");
  checkDepth(parent, item);
  return withGroup(root, parent, (g) => ({
    ...g,
    items: g.items.map((it, i) => (i === index ? item : it)),
  }));
}

/** Removes the item at `path` (not the root). */
export function removeItem(root: EditorRoot, path: readonly number[]): EditorRoot {
  const index = path.at(-1);
  if (index === undefined) throw new Error("The root is not an item");
  return withGroup(root, path.slice(0, -1), (g) => ({
    ...g,
    items: g.items.filter((_, i) => i !== index),
  }));
}

/** Switches the group at `path` between «All of» and «Any of». */
export const setMode = (root: EditorRoot, path: readonly number[], mode: GroupMode): EditorRoot =>
  withGroup(root, path, (g) => ({ ...g, mode }));

// ——— Sources by place (RFC-2 «Где что доступно», ADR-0026 п. 4–5). ———

/** Where the edited condition stands; indexes are positions in the template. */
export type ConditionPlace =
  | { kind: "applies_to" }
  | { kind: "product_filter" }
  | { kind: "block"; block: number }
  | { kind: "question"; block: number; question: number };

/** Type of the value of a source: of the question, or an attribute (a string, ADR-0026 п. 1–2). */
export type ValueType = Question["type"] | "attribute";

export type SourceOption = {
  source: Source;
  /** A question by its label, an attribute by its key. */
  label: string;
  type: ValueType;
  /** Options of a select or multiselect question; empty for other sources. */
  options: readonly { key: string; label: string }[];
};

/** Extra attributes of the project catalog; the standard fields are always offered. */
export type AttributeCatalog = Pick<Catalog, "outletAttributes" | "productAttributes">;

const attributes = (standard: readonly string[], extra: readonly string[] | undefined) => [
  ...new Set([...standard, ...(extra ?? [])]),
];

/**
 * Questions above a condition at `place`, in document order, and whether it may read each: not one
 * of another per_product block (nor of its own block from the condition of the block).
 */
function questionsAbove(
  template: Template,
  place: ConditionPlace,
): { question: Question; readable: boolean }[] {
  if (place.kind === "applies_to" || place.kind === "product_filter") return [];
  const out: { question: Question; readable: boolean }[] = [];
  template.blocks.forEach((block, b) => {
    const single = block.repeat.mode === "single";
    if (b < place.block) {
      for (const question of block.questions) out.push({ question, readable: single });
    }
    if (place.kind === "question" && b === place.block) {
      for (const question of block.questions.slice(0, place.question)) {
        out.push({ question, readable: true });
      }
    }
  });
  return out;
}

const inProductScope = (template: Template, place: ConditionPlace): boolean =>
  place.kind === "product_filter" ||
  (place.kind === "question" && template.blocks[place.block]?.repeat.mode === "per_product");

/**
 * Sources a condition at `place` of `template` may read, in the order to offer them: earlier
 * questions in document order, outlet attributes, SKU attributes (only in `product_filter` and in
 * questions of a per_product block; not in the condition of the block itself, ADR-0024 п. 6).
 */
export function availableSources(
  template: Template,
  place: ConditionPlace,
  catalog?: AttributeCatalog,
): SourceOption[] {
  const seen = new Set<string>();
  const out: SourceOption[] = [];
  // A repeated key means the first question, as in the publication checks: even when it is one
  // the condition may not read.
  for (const { question: q, readable } of questionsAbove(template, place)) {
    if (seen.has(q.key)) continue;
    seen.add(q.key);
    if (!readable) continue;
    out.push({
      source: { kind: "q", key: q.key },
      label: q.label,
      type: q.type,
      options: q.type === "select" || q.type === "multiselect" ? q.options : [],
    });
  }
  const attribute = (kind: "attr" | "product_attr", key: string): SourceOption => ({
    source: { kind, key },
    label: key,
    type: "attribute",
    options: [],
  });
  for (const key of attributes(STANDARD_OUTLET_ATTRIBUTES, catalog?.outletAttributes)) {
    out.push(attribute("attr", key));
  }
  if (inProductScope(template, place)) {
    for (const key of attributes(STANDARD_PRODUCT_ATTRIBUTES, catalog?.productAttributes)) {
      out.push(attribute("product_attr", key));
    }
  }
  return out;
}

/** The option of a row's source; `undefined` — it may not be read here (deleted, below, foreign). */
export const findSource = (
  options: readonly SourceOption[],
  source: Source,
): SourceOption | undefined =>
  options.find((o) => o.source.kind === source.kind && o.source.key === source.key);

// ——— Operators and the value field by type (ADR-0024 п. 2–3, ADR-0026 п. 6). ———

/** Operators of a source type, as the publication checks allow them. */
export const operatorsFor = (type: ValueType): Op[] => [
  ...CONDITION_OPERATORS[type],
  "answered",
  "not_answered",
];

/** Kind of the input of one value. Numbers and money are decimal strings in the document. */
export type ScalarKind = "boolean" | "number" | "date" | "text" | "option";

/** The value field of a row: none, one value or a list of values (`in`, `nin`). */
export type ValueField =
  | { kind: "none" }
  | { kind: ScalarKind; list: boolean; options: readonly { key: string; label: string }[] };

const SCALAR: Record<ValueType, ScalarKind> = {
  boolean: "boolean",
  number: "number",
  money: "number",
  date: "date",
  text: "text",
  select: "option",
  multiselect: "option",
  photo: "text",
  daterange: "text",
  attribute: "text",
};

/** The value field of `op` on `source`. */
export function valueField(source: SourceOption, op: Op): ValueField {
  if (op === "answered" || op === "not_answered") return { kind: "none" };
  return { kind: SCALAR[source.type], list: op === "in" || op === "nin", options: source.options };
}

function scalarFits(field: Exclude<ValueField, { kind: "none" }>, value: unknown): boolean {
  switch (field.kind) {
    case "boolean":
      return typeof value === "boolean";
    case "number":
      // The same rules as the publication checks (`@sfa/config`).
      return decimal(value) !== undefined;
    case "date":
      return isExistingDate(value);
    case "option":
      return typeof value === "string" && field.options.some((o) => o.key === value);
    default:
      return typeof value === "string";
  }
}

/** Whether `value` fills `field` as publication accepts it (a list — non-empty). */
export function valueFits(field: ValueField, value: Literal | undefined): boolean {
  if (field.kind === "none") return value === undefined;
  if (!field.list) return !Array.isArray(value) && scalarFits(field, value);
  return Array.isArray(value) && value.length > 0 && value.every((v) => scalarFits(field, v));
}

/** A new row on `source` with its first operator and no value yet. */
export const newRow = (source: SourceOption): ConditionRow => ({
  kind: "row",
  source: source.source,
  op: operatorsFor(source.type)[0] as Op,
});

/** The value carried over to a new field: one value into a list and back, kept only if it fits. */
function carry(field: ValueField, value: Literal | undefined): Literal | undefined {
  if (field.kind === "none" || value === undefined) return undefined;
  const moved = field.list
    ? Array.isArray(value)
      ? value
      : [value]
    : Array.isArray(value)
      ? value[0]
      : value;
  return moved !== undefined && valueFits(field, moved) ? moved : undefined;
}

const withValue = (row: ConditionRow, value: Literal | undefined): ConditionRow => {
  const { value: _, ...rest } = row;
  return value === undefined ? rest : { ...rest, value };
};

/** Another source: the operator stays if it applies, the value if it fits. */
export function setSource(row: ConditionRow, source: SourceOption): ConditionRow {
  const ops = operatorsFor(source.type);
  const op = ops.includes(row.op) ? row.op : (ops[0] as Op);
  return withValue({ ...row, source: source.source, op }, carry(valueField(source, op), row.value));
}

/** Another operator: the value moves between one value and a list, or goes away. */
export const setOperator = (row: ConditionRow, source: SourceOption, op: Op): ConditionRow =>
  withValue({ ...row, op }, carry(valueField(source, op), row.value));

/** What is wrong with a row at its place, for the screen; `undefined` — it is complete. */
export type RowIssue =
  | "source_unavailable"
  | "operator_not_allowed"
  | "value_missing"
  | "value_invalid";

export function rowIssue(
  row: ConditionRow,
  options: readonly SourceOption[],
): RowIssue | undefined {
  const source = findSource(options, row.source);
  if (source === undefined) return "source_unavailable";
  if (!operatorsFor(source.type).includes(row.op)) return "operator_not_allowed";
  const field = valueField(source, row.op);
  if (field.kind === "none") return row.value === undefined ? undefined : "value_invalid";
  const empty = row.value === undefined || (Array.isArray(row.value) && row.value.length === 0);
  if (empty) return "value_missing";
  return valueFits(field, row.value) ? undefined : "value_invalid";
}

// ——— «Only backwards» after a change of the structure (RFC-2, ADR-0026 п. 5). ———

/** Codes of {@link conditionIssues} that mean a `q` reference no longer holds. */
const REFERENCE_CODES = new Set<PublishIssue["code"]>([
  "forward_reference",
  "unknown_question",
  "per_product_reference",
]);

/** A condition whose `q` is below it, deleted or in another per_product block. */
export type BrokenReference = PublishIssue & {
  /** Key of the template, block or question whose condition it is. */
  owner: string;
  /** The question it reads. */
  question: string;
};

function referenceOwner(config: VisitConfig, path: string): string {
  // A reference issue is always in `visible_if` of a block or of a question.
  const [, t, , b, kind, q] = path.split(".");
  const block = config.templates[Number(t)]?.blocks[Number(b)];
  return (kind === "questions" ? block?.questions[Number(q)]?.key : block?.key) ?? "";
}

function questionAt(config: VisitConfig, path: string): string {
  let node: unknown = config;
  for (const part of path.split(".")) {
    node =
      isRecord(node) || Array.isArray(node) ? (node as Record<string, unknown>)[part] : undefined;
  }
  return typeof node === "string" ? node : "";
}

/**
 * Conditions of `config` reading a question they may not read any more: one that moved below them,
 * was deleted or went into a per_product block. The same checks as the publication
 * ({@link conditionIssues}); the screen warns with them after a drag or a deletion.
 */
export function brokenReferences(config: VisitConfig): BrokenReference[] {
  return conditionIssues(config, undefined)
    .filter((issue) => REFERENCE_CODES.has(issue.code))
    .map((issue) => ({
      ...issue,
      owner: referenceOwner(config, issue.path),
      question: questionAt(config, issue.path),
    }));
}

/** {@link brokenReferences} of `after` that `before` did not have: what a change broke. */
export function newBrokenReferences(before: VisitConfig, after: VisitConfig): BrokenReference[] {
  // The template is part of the identity: keys repeat between templates.
  const id = (r: BrokenReference) =>
    [r.path.split(".")[1], r.owner, r.question, r.code].join("\u0000");
  const old = new Set(brokenReferences(before).map(id));
  return brokenReferences(after).filter((r) => !old.has(id(r)));
}
