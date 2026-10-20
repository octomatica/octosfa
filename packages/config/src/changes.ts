// Summary of changes between two published versions (task 2.8, ADR-0028 п. 8): what the admin sees
// after «Publish» — «2 questions added, condition changed at *Price*». Server and admin only: the
// app does not publish.
import type { Question, Template, VisitConfig } from "./generated/visit-config.ts";

export type ConfigChange = {
  kind: "template" | "block" | "question";
  action: "added" | "removed" | "changed";
  /** Key of the template the element is in (of the template itself for `kind: "template"`). */
  template: string;
  key: string;
  /** Title of a template or block, label of a question: of the new version, or the old if removed. */
  title: string;
  /**
   * `changed` only: properties that changed, conditions and nested blocks and questions aside;
   * `order` — the order of the blocks of a template or the questions of a block, `block` — a
   * question moved to another block.
   */
  fields?: string[];
  /** `changed` only: conditions that were added, removed or changed. */
  conditions?: string[];
};

/** Properties holding conditions, per kind of element (RFC-2). */
const CONDITIONS = ["applies_to", "visible_if", "product_filter"] as const;
/** Properties not compared as fields: the key, nested lists and conditions. */
const NOT_FIELDS = new Set<string>(["key", "blocks", "questions", ...CONDITIONS]);

/**
 * Changes from `previous` to `next`, both checked by `checkPublication` (defaults filled in).
 * Templates are matched by key in the document, blocks and questions by key in their template
 * (keys of blocks and questions are unique there, RFC-2). Order: by the next version, each template
 * followed by its blocks and their questions; removed elements after the remaining ones of their
 * parent.
 */
export function configChanges(previous: VisitConfig, next: VisitConfig): ConfigChange[] {
  const changes: ConfigChange[] = [];
  const before = new Map(previous.templates.map((t) => [t.key, t]));
  for (const template of next.templates) {
    const old = before.get(template.key);
    if (old) changes.push(...templateChanges(old, template));
    else changes.push(element("template", "added", template.key, template.key, template.title));
  }
  const kept = new Set(next.templates.map((t) => t.key));
  for (const template of previous.templates) {
    if (!kept.has(template.key)) {
      changes.push(element("template", "removed", template.key, template.key, template.title));
    }
  }
  return changes;
}

type Placed = { question: Question; block: string };

function templateChanges(old: Template, next: Template): ConfigChange[] {
  const t = next.key;
  const changes: ConfigChange[] = [];
  const own = changed(
    "template",
    t,
    next.key,
    next.title,
    old,
    next,
    sameOrder(old.blocks, next.blocks),
  );
  if (own) changes.push(own);

  const oldBlocks = new Map(old.blocks.map((b) => [b.key, b]));
  const oldQuestions = new Map<string, Placed>(
    old.blocks.flatMap((b) => b.questions.map((q) => [q.key, { question: q, block: b.key }])),
  );
  const nextQuestions = new Set(next.blocks.flatMap((b) => b.questions.map((q) => q.key)));
  for (const block of next.blocks) {
    const before = oldBlocks.get(block.key);
    if (before) {
      const own = changed(
        "block",
        t,
        block.key,
        block.title,
        before,
        block,
        sameOrder(before.questions, block.questions),
      );
      if (own) changes.push(own);
    } else {
      changes.push(element("block", "added", t, block.key, block.title));
    }
    for (const question of block.questions) {
      const placed = oldQuestions.get(question.key);
      if (!placed) {
        changes.push(element("question", "added", t, question.key, question.label));
        continue;
      }
      const extra = placed.block === block.key ? [] : ["block"];
      const own = changed(
        "question",
        t,
        question.key,
        question.label,
        placed.question,
        question,
        extra,
      );
      if (own) changes.push(own);
    }
  }
  const nextBlocks = new Set(next.blocks.map((b) => b.key));
  for (const block of old.blocks) {
    if (!nextBlocks.has(block.key))
      changes.push(element("block", "removed", t, block.key, block.title));
    for (const question of block.questions) {
      if (!nextQuestions.has(question.key)) {
        changes.push(element("question", "removed", t, question.key, question.label));
      }
    }
  }
  return changes;
}

/** `["order"]` if the elements present in both lists stand in another order. */
function sameOrder(old: readonly { key: string }[], next: readonly { key: string }[]): string[] {
  const nextKeys = new Set(next.map((e) => e.key));
  const oldKeys = new Set(old.map((e) => e.key));
  const a = old.map((e) => e.key).filter((k) => nextKeys.has(k));
  const b = next.map((e) => e.key).filter((k) => oldKeys.has(k));
  return a.every((k, i) => k === b[i]) ? [] : ["order"];
}

function element(
  kind: ConfigChange["kind"],
  action: ConfigChange["action"],
  template: string,
  key: string,
  title: string,
): ConfigChange {
  return { kind, action, template, key, title };
}

/** The `changed` entry of an element present in both versions; `undefined` if nothing changed. */
function changed(
  kind: ConfigChange["kind"],
  template: string,
  key: string,
  title: string,
  old: object,
  next: object,
  extra: string[],
): ConfigChange | undefined {
  const a = conditionsApart(old);
  const b = conditionsApart(next);
  const fields = [...diffKeys(a.rest, b.rest), ...extra];
  const conditions = diffKeys(a.conditions, b.conditions);
  if (fields.length === 0 && conditions.length === 0) return undefined;
  return {
    ...element(kind, "changed", template, key, title),
    ...(fields.length > 0 ? { fields } : {}),
    ...(conditions.length > 0 ? { conditions } : {}),
  };
}

/** Own properties split into conditions and the rest; `product_filter` comes out of `repeat`. */
function conditionsApart(value: object): {
  conditions: Record<string, unknown>;
  rest: Record<string, unknown>;
} {
  const conditions: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(value)) {
    if ((CONDITIONS as readonly string[]).includes(name)) conditions[name] = v;
    else if (name === "repeat" && isObject(v) && "product_filter" in v) {
      const { product_filter, ...repeat } = v;
      conditions.product_filter = product_filter;
      rest.repeat = repeat;
    } else if (!NOT_FIELDS.has(name)) rest[name] = v;
  }
  return { conditions, rest };
}

/** Names whose values differ between `a` and `b` (absent and present count as different). */
function diffKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return names.filter((n) => !same(a[n], b[n])).sort();
}

/** Deep equality of JSON values; the order of object properties does not matter. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => same(v, b[i]))
    );
  }
  if (!isObject(a) || !isObject(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => k in b && same(a[k], b[k]));
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
