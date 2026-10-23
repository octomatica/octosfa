// The draft as the visit builder edits it (task 2.9, RFC-4 «Конструктор визита»): a tree
// «template → blocks → questions → options» whose nodes have ids that survive moves and key edits.
// Pure functions: every operation returns a new tree. Fields the builder does not edit — conditions
// (`applies_to`, `visible_if`, `product_filter`), unknown fields — are kept as they were.

import { t } from "@/i18n";
import { type PublishedKeys, slugKey, uniqueKey } from "./keys";
import { hasOptions, QUESTION_PARAMS, type QuestionType } from "./question-types";

export type Json = Record<string, unknown>;

interface NodeBase {
  /** Builder-only id, never saved. */
  id: string;
  /** Fields of the element without its children. */
  data: Json;
  /** Created in this session: its key is editable whatever the published versions have. */
  fresh: boolean;
  /**
   * The key the node had when it was loaded from the draft (none for a new node). Whether it is
   * published is decided by this key, not by what the admin types now.
   */
  loadedKey?: string;
  /** The key follows the text (a new element whose key nobody typed). */
  autoKey: boolean;
}

export type OptionNode = NodeBase;

export interface QuestionNode extends NodeBase {
  /** `options` of a select or multiselect question; `undefined` — the question has none. */
  options?: OptionNode[];
}

export interface BlockNode extends NodeBase {
  questions: QuestionNode[];
}

export interface TemplateNode extends NodeBase {
  blocks: BlockNode[];
}

export interface BuilderDoc {
  /** Root fields without `templates`. */
  root: Json;
  templates: TemplateNode[];
}

export type NodeKind = "template" | "block" | "question" | "option";

let sequence = 0;
/** A new builder id. */
export const newId = () => `n${++sequence}`;

const isObject = (v: unknown): v is Json =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** `data` without `field`. */
function without(data: Json, field: string): Json {
  const { [field]: _, ...rest } = data;
  return rest;
}

const node = (data: Json, fresh = false): NodeBase => ({
  id: newId(),
  data,
  fresh,
  autoKey: fresh,
  ...(!fresh && typeof data.key === "string" ? { loadedKey: data.key } : {}),
});

/** Schema version a new document starts with (`MAX_SCHEMA_VERSION` of slice 1 and 2). */
export const NEW_SCHEMA_VERSION = 1;

/**
 * The tree of a draft document. `null` document (nothing saved, nothing published) — a new
 * document. A document the tree cannot hold without losing data (`templates` that is not a list of
 * objects, and the like) — `undefined`: it is edited as a JSON file.
 */
export function fromDocument(document: unknown): BuilderDoc | undefined {
  if (document === null) {
    return { root: { schema_version: NEW_SCHEMA_VERSION }, templates: [] };
  }
  if (!isObject(document)) return undefined;
  const children = (owner: Json, field: string): Json[] | undefined => {
    const value = owner[field];
    if (value === undefined) return [];
    return Array.isArray(value) && value.every(isObject) ? value : undefined;
  };
  const templates: TemplateNode[] = [];
  for (const t of children(document, "templates") ?? []) {
    const blocks: BlockNode[] = [];
    for (const b of children(t, "blocks") ?? []) {
      const questions: QuestionNode[] = [];
      for (const q of children(b, "questions") ?? []) {
        const options = Array.isArray(q.options) ? children(q, "options") : undefined;
        if (options === undefined) {
          questions.push(node(q));
        } else {
          questions.push({ ...node(without(q, "options")), options: options.map((o) => node(o)) });
        }
      }
      if (children(b, "questions") === undefined) return undefined;
      blocks.push({ ...node(without(b, "questions")), questions });
    }
    if (children(t, "blocks") === undefined) return undefined;
    templates.push({ ...node(without(t, "blocks")), blocks });
  }
  if (children(document, "templates") === undefined) return undefined;
  return { root: without(document, "templates"), templates };
}

/** The document to save: the tree back in JSON, children after the fields of their owner. */
export function toDocument(doc: BuilderDoc): Json {
  return {
    ...doc.root,
    templates: doc.templates.map((t) => ({
      ...t.data,
      blocks: t.blocks.map((b) => ({
        ...b.data,
        questions: b.questions.map((q) =>
          q.options ? { ...q.data, options: q.options.map((o) => o.data) } : q.data,
        ),
      })),
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// Finding nodes.

export interface Located {
  kind: NodeKind;
  template: TemplateNode;
  block?: BlockNode;
  question?: QuestionNode;
  option?: OptionNode;
  /** Index in the list of its parent. */
  index: number;
}

/** The node of `id` with its ancestors; `undefined` — no such node. */
export function locate(doc: BuilderDoc, id: string): Located | undefined {
  for (const [ti, template] of doc.templates.entries()) {
    if (template.id === id) return { kind: "template", template, index: ti };
    for (const [bi, block] of template.blocks.entries()) {
      if (block.id === id) return { kind: "block", template, block, index: bi };
      for (const [qi, question] of block.questions.entries()) {
        if (question.id === id) return { kind: "question", template, block, question, index: qi };
        for (const [oi, option] of (question.options ?? []).entries()) {
          if (option.id === id) {
            return { kind: "option", template, block, question, option, index: oi };
          }
        }
      }
    }
  }
  return undefined;
}

/**
 * The node a path of a publication issue (`templates.0.blocks.1.questions.0.type`) points at: the
 * deepest template, block, question or option on it.
 */
export function nodeAtPath(doc: BuilderDoc, path: string): string | undefined {
  const s = path.split(".");
  const at = (i: number) => (s[i] === undefined ? undefined : Number(s[i]));
  if (s[0] !== "templates") return undefined;
  const template = doc.templates[at(1) ?? -1];
  if (!template) return undefined;
  const block = s[2] === "blocks" ? template.blocks[at(3) ?? -1] : undefined;
  if (!block) return template.id;
  const question = s[4] === "questions" ? block.questions[at(5) ?? -1] : undefined;
  if (!question) return block.id;
  const option = s[6] === "options" ? question.options?.[at(7) ?? -1] : undefined;
  return option?.id ?? question.id;
}

/** Display name of a node: its title or label, else its key. */
export function nodeName(n: NodeBase): string {
  const text = n.data.title ?? n.data.label;
  if (typeof text === "string" && text.trim() !== "") return text;
  return typeof n.data.key === "string" && n.data.key !== "" ? n.data.key : t().builder.untitled;
}

const keyOf = (n: NodeBase) => (typeof n.data.key === "string" ? n.data.key : undefined);

function keysOf(nodes: readonly NodeBase[], except?: string): Set<string> {
  const keys = new Set<string>();
  for (const n of nodes) {
    const key = keyOf(n);
    if (n.id !== except && key !== undefined) keys.add(key);
  }
  return keys;
}

/** Blocks and questions of a template: they share one key space (RFC-2). */
const templateMembers = (t: TemplateNode): NodeBase[] =>
  t.blocks.flatMap((b) => [b, ...b.questions]);

/**
 * Keys that the node of `id` must not take: its siblings in the key space (templates of the
 * document; blocks and questions of the template; options of the question).
 */
export function takenKeys(doc: BuilderDoc, id: string): Set<string> {
  const at = locate(doc, id);
  if (!at) return new Set();
  switch (at.kind) {
    case "template":
      return keysOf(doc.templates, id);
    case "block":
    case "question":
      return keysOf(templateMembers(at.template), id);
    case "option":
      return keysOf(at.question?.options ?? [], id);
  }
}

/**
 * Whether a node loaded from the draft was loaded with a key that some published version has. The
 * key at load time decides: typing a published key into an unpublished element does not lock it.
 */
function isPublishedNode(at: Located, published: PublishedKeys): boolean {
  const target = at.option ?? at.question ?? at.block ?? at.template;
  const key = target.loadedKey;
  if (key === undefined) return false;
  if (at.kind !== "option") return published.keys.has(key);
  const questionKey = at.question?.loadedKey;
  return questionKey !== undefined && published.options.get(questionKey)?.has(key) === true;
}

/**
 * Whether the key of the node may be edited (RFC-2: keys never change): a new element, or one no
 * published version has. Read-only from the first publication on.
 */
export function isKeyEditable(doc: BuilderDoc, id: string, published: PublishedKeys): boolean {
  const at = locate(doc, id);
  if (!at) return false;
  return !isPublishedNode(at, published);
}

/**
 * Whether the type of a question may change (RFC-2, RFC-4: key and type never change): the same
 * rule as its key.
 */
export function isTypeEditable(doc: BuilderDoc, id: string, published: PublishedKeys): boolean {
  const at = locate(doc, id);
  return at?.kind === "question" && !isPublishedNode(at, published);
}

// ---------------------------------------------------------------------------------------------
// Editing. A `patch` value of `undefined` removes the field.

function patched(data: Json, patch: Json): Json {
  const next: Json = { ...data };
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) delete next[field];
    else next[field] = value;
  }
  return next;
}

/** `doc` with the node of `id` replaced by `change(node)`. */
function mapNode(doc: BuilderDoc, id: string, change: <T extends NodeBase>(n: T) => T): BuilderDoc {
  const one = <T extends NodeBase>(n: T): T => (n.id === id ? change(n) : n);
  return {
    ...doc,
    templates: doc.templates.map((t) =>
      one({
        ...t,
        blocks: t.blocks.map((b) =>
          one({
            ...b,
            questions: b.questions.map((q) =>
              one(q.options ? { ...q, options: q.options.map(one) } : q),
            ),
          }),
        ),
      }),
    ),
  };
}

/** Changes fields of any node; the key is not touched here (`setKey`). */
export function updateNode(doc: BuilderDoc, id: string, patch: Json): BuilderDoc {
  return mapNode(doc, id, (n) => ({ ...n, data: patched(n.data, patch) }));
}

/** Changes root fields of the document (`currency`). */
export function updateRoot(doc: BuilderDoc, patch: Json): BuilderDoc {
  return { ...doc, root: patched(doc.root, patch) };
}

/** A key typed by the admin: from now on it does not follow the text. */
export function setKey(doc: BuilderDoc, id: string, key: string): BuilderDoc {
  return mapNode(doc, id, (n) => ({ ...n, autoKey: false, data: { ...n.data, key } }));
}

const TEXT_FIELD: Record<NodeKind, "title" | "label"> = {
  template: "title",
  block: "title",
  question: "label",
  option: "label",
};

const FALLBACK_KEY: Record<NodeKind, string> = {
  template: "template",
  block: "block",
  question: "question",
  option: "option",
};

/**
 * New title or label of a node. A key nobody typed follows the text, unique among its siblings and
 * among the published keys (a new question does not take over the meaning of an old one).
 */
export function setText(
  doc: BuilderDoc,
  id: string,
  text: string,
  published: PublishedKeys,
): BuilderDoc {
  const at = locate(doc, id);
  if (!at) return doc;
  const field = TEXT_FIELD[at.kind];
  const target = at.option ?? at.question ?? at.block ?? at.template;
  if (!target.autoKey) return updateNode(doc, id, { [field]: text });
  const taken = new Set([...takenKeys(doc, id), ...publishedScope(at, published)]);
  const key = uniqueKey(slugKey(text, FALLBACK_KEY[at.kind]), taken);
  return mapNode(doc, id, (n) => ({ ...n, data: { ...n.data, [field]: text, key } }));
}

function publishedScope(at: Located, published: PublishedKeys): Iterable<string> {
  if (at.kind !== "option") return published.keys;
  const questionKey = at.question && keyOf(at.question);
  return (questionKey && published.options.get(questionKey)) || [];
}

/** A key for a new node with `text` among `taken` and the published keys of its scope. */
function freshKey(
  kind: NodeKind,
  text: string,
  taken: Iterable<string>,
  published: Iterable<string>,
) {
  return uniqueKey(slugKey(text, FALLBACK_KEY[kind]), new Set([...taken, ...published]));
}

// ---------------------------------------------------------------------------------------------
// Adding, removing, moving.

export interface Added {
  doc: BuilderDoc;
  id: string;
}

function newOption(taken: Iterable<string>, n: number, published: Iterable<string>): OptionNode {
  const label = t().builder.option(n);
  return node({ key: freshKey("option", label, taken, published), label }, true);
}

/** A new template with one empty single block, after the others. */
export function addTemplate(doc: BuilderDoc, published: PublishedKeys): Added {
  const title = t().builder.newTemplate;
  const template: TemplateNode = {
    ...node(
      { key: freshKey("template", title, keysOf(doc.templates), published.keys), title },
      true,
    ),
    blocks: [],
  };
  return { doc: { ...doc, templates: [...doc.templates, template] }, id: template.id };
}

/** A new single block at the end of the template. */
export function addBlock(doc: BuilderDoc, templateId: string, published: PublishedKeys): Added {
  const template = doc.templates.find((t) => t.id === templateId);
  if (!template) return { doc, id: "" };
  const title = t().builder.newBlock;
  const key = freshKey("block", title, keysOf(templateMembers(template)), published.keys);
  const block: BlockNode = {
    ...node({ key, title, required: false, repeat: { mode: "single" } }, true),
    questions: [],
  };
  return {
    doc: {
      ...doc,
      templates: doc.templates.map((t) =>
        t.id === templateId ? { ...t, blocks: [...t.blocks, block] } : t,
      ),
    },
    id: block.id,
  };
}

/** A new yes/no question at the end of the block. */
export function addQuestion(doc: BuilderDoc, blockId: string, published: PublishedKeys): Added {
  const at = locate(doc, blockId);
  if (at?.kind !== "block") return { doc, id: "" };
  const key = freshKey(
    "question",
    t().builder.newQuestion,
    keysOf(templateMembers(at.template)),
    published.keys,
  );
  const question: QuestionNode = node(
    { key, type: "boolean", label: t().builder.newQuestion, required: false },
    true,
  );
  return {
    doc: mapNode(doc, blockId, (b) => ({
      ...b,
      questions: [...(b as unknown as BlockNode).questions, question],
    })),
    id: question.id,
  };
}

/** A new option at the end of a select or multiselect question. */
export function addOption(doc: BuilderDoc, questionId: string, published: PublishedKeys): Added {
  const at = locate(doc, questionId);
  if (at?.kind !== "question" || !at.question) return { doc, id: "" };
  const options = at.question.options ?? [];
  const questionKey = keyOf(at.question);
  const option = newOption(
    keysOf(options),
    options.length + 1,
    (questionKey && published.options.get(questionKey)) || [],
  );
  return {
    doc: mapNode(doc, questionId, (q) => ({ ...q, options: [...options, option] })),
    id: option.id,
  };
}

/** The document without the node of `id` (and its children). */
export function removeNode(doc: BuilderDoc, id: string): BuilderDoc {
  const keep = <T extends NodeBase>(n: T) => n.id !== id;
  return {
    ...doc,
    templates: doc.templates.filter(keep).map((t) => ({
      ...t,
      blocks: t.blocks.filter(keep).map((b) => ({
        ...b,
        questions: b.questions
          .filter(keep)
          .map((q) => (q.options ? { ...q, options: q.options.filter(keep) } : q)),
      })),
    })),
  };
}

/** `list` with the item at `from` moved to `to`. */
export function arrayMove<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item === undefined) return next;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/**
 * Moves a question to `index` of the block `blockId` of the same template (the key space of a
 * template stays the same; RFC-2). In its own block `index` is the final position.
 */
export function moveQuestion(
  doc: BuilderDoc,
  questionId: string,
  blockId: string,
  index: number,
): BuilderDoc {
  const from = locate(doc, questionId);
  const to = locate(doc, blockId);
  if (from?.kind !== "question" || to?.kind !== "block" || !from.question || !from.block) {
    return doc;
  }
  if (from.template.id !== to.template.id) return doc;
  const question = from.question;
  const source = from.block.id;
  return {
    ...doc,
    templates: doc.templates.map((t) =>
      t.id !== from.template.id
        ? t
        : {
            ...t,
            blocks: t.blocks.map((b) => {
              if (b.id === source && b.id === blockId) {
                return { ...b, questions: arrayMove(b.questions, from.index, index) };
              }
              if (b.id === source) {
                return { ...b, questions: b.questions.filter((q) => q.id !== questionId) };
              }
              if (b.id === blockId) {
                const questions = [...b.questions];
                questions.splice(Math.max(0, Math.min(index, questions.length)), 0, question);
                return { ...b, questions };
              }
              return b;
            }),
          },
    ),
  };
}

/** Moves a block to `index` within its template. */
export function moveBlock(doc: BuilderDoc, blockId: string, index: number): BuilderDoc {
  const at = locate(doc, blockId);
  if (at?.kind !== "block") return doc;
  return {
    ...doc,
    templates: doc.templates.map((t) =>
      t.id === at.template.id ? { ...t, blocks: arrayMove(t.blocks, at.index, index) } : t,
    ),
  };
}

/** Moves an option to `index` within its question. */
export function moveOption(doc: BuilderDoc, optionId: string, index: number): BuilderDoc {
  const at = locate(doc, optionId);
  if (at?.kind !== "option" || !at.question?.options) return doc;
  const options = arrayMove(at.question.options, at.index, index);
  return mapNode(doc, at.question.id, (q) => ({ ...q, options }));
}

// ---------------------------------------------------------------------------------------------
// Type-specific edits.

/**
 * A question of another type: the common fields (with its condition) stay, the parameters of the
 * old type go; choices keep their options, a new choice question gets one.
 */
export function setQuestionType(
  doc: BuilderDoc,
  questionId: string,
  type: QuestionType,
  published: PublishedKeys,
): BuilderDoc {
  const at = locate(doc, questionId);
  if (at?.kind !== "question" || !at.question) return doc;
  if (isPublishedNode(at, published)) return doc;
  const old = at.question;
  const oldType = old.data.type;
  if (oldType === type) return doc;
  const kept = new Set(QUESTION_PARAMS[type].map((p) => p.name));
  const oldParams =
    typeof oldType === "string" && oldType in QUESTION_PARAMS
      ? QUESTION_PARAMS[oldType as QuestionType].map((p) => p.name)
      : [];
  const data: Json = { ...old.data, type };
  for (const name of oldParams) {
    // Same name, same meaning only between date and daterange (`min`/`max` bounds).
    const sameKind =
      kept.has(name) &&
      QUESTION_PARAMS[type].find((p) => p.name === name)?.kind ===
        QUESTION_PARAMS[oldType as QuestionType].find((p) => p.name === name)?.kind;
    if (!sameKind) delete data[name];
  }
  let options: OptionNode[] | undefined;
  if (hasOptions(type)) {
    const questionKey = keyOf(old);
    options =
      old.options && old.options.length > 0
        ? old.options
        : [newOption([], 1, (questionKey && published.options.get(questionKey)) || [])];
  }
  return mapNode(doc, questionId, (q) => {
    const { options: _, ...rest } = q as QuestionNode;
    return (options ? { ...rest, data, options } : { ...rest, data }) as typeof q;
  });
}

export type RepeatMode = "single" | "per_product";

/**
 * `single` or `per_product` with a SKU list. A block that stays per_product keeps its
 * `product_filter`; a single block has none (the schema allows only `mode`).
 */
export function setRepeat(
  doc: BuilderDoc,
  blockId: string,
  mode: RepeatMode,
  productList?: string,
): BuilderDoc {
  const at = locate(doc, blockId);
  if (at?.kind !== "block" || !at.block) return doc;
  const old = isObject(at.block.data.repeat) ? at.block.data.repeat : {};
  let repeat: Json;
  if (mode === "single") {
    repeat = { mode };
  } else {
    const base = old.mode === "per_product" ? old : {};
    repeat = patched({ ...base, mode }, { product_list: productList || undefined });
  }
  return updateNode(doc, blockId, { repeat });
}

// ---------------------------------------------------------------------------------------------
// Drag and drop of the structure tree.

/** Id of the drop zone after the last question of a block. */
export const blockEndId = (blockId: string) => `end:${blockId}`;
const END_PREFIX = "end:";

/** Where `activeId` would go when dropped on `overId`; `undefined` — not there. */
function dropOf(
  doc: BuilderDoc,
  activeId: string,
  overId: string,
): { move: (d: BuilderDoc) => BuilderDoc } | undefined {
  const active = locate(doc, activeId);
  if (!active || activeId === overId) return undefined;
  if (overId.startsWith(END_PREFIX)) {
    const target = locate(doc, overId.slice(END_PREFIX.length));
    if (active.kind !== "question" || target?.kind !== "block" || !target.block) return undefined;
    if (target.template.id !== active.template.id) return undefined;
    const block = target.block;
    const last =
      block.id === active.block?.id ? block.questions.length - 1 : block.questions.length;
    return { move: (d) => moveQuestion(d, activeId, block.id, last) };
  }
  const over = locate(doc, overId);
  if (!over || over.kind !== active.kind || over.template.id !== active.template.id) {
    return undefined;
  }
  switch (active.kind) {
    case "block":
      return { move: (d) => moveBlock(d, activeId, over.index) };
    case "question": {
      const blockId = over.block?.id ?? "";
      return { move: (d) => moveQuestion(d, activeId, blockId, over.index) };
    }
    case "option":
      if (over.question?.id !== active.question?.id) return undefined;
      return { move: (d) => moveOption(d, activeId, over.index) };
    default:
      return undefined;
  }
}

/**
 * Whether a dragged node may land on `overId`: a block on a block, a question on a question or the
 * end of a block, an option on an option of its question — within one template.
 */
export const canDrop = (doc: BuilderDoc, activeId: string, overId: string): boolean =>
  dropOf(doc, activeId, overId) !== undefined;

/** The document after dropping `activeId` on `overId` (unchanged where it may not land). */
export function applyDrop(doc: BuilderDoc, activeId: string, overId: string): BuilderDoc {
  return dropOf(doc, activeId, overId)?.move(doc) ?? doc;
}
