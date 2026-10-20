// The draft as `@sfa/config` types it, for the condition editor and the preview of the builder
// (task 2.10). A draft is saved as it is typed: a block without `repeat`, a question without a type
// or options. The evaluator and the publication checks expect a document that passed the schema,
// so the builder reads a copy with safe defaults. Positions stay the same (no element is dropped),
// so paths and places of conditions match the draft.
import type { Question, Template, VisitConfig } from "@sfa/config";
import { type BuilderDoc, type Json, toDocument } from "./document";
import { isQuestionType } from "./question-types";

const isObject = (v: unknown): v is Json =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const text = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);

/** A condition is kept when it is an object; its inside is the evaluator's business. */
const condition = (v: unknown) => (isObject(v) ? { visible_if: v } : {});

function question(q: Json): Question {
  const key = text(q.key);
  const label = text(q.label).trim() || key;
  // An unknown type reads as a photo: a condition may only ask whether it is answered.
  const type = isQuestionType(q.type) ? q.type : "photo";
  const { visible_if: _, ...rest } = q;
  const base = { ...rest, key, label, type, required: q.required === true };
  Object.assign(base, condition(q.visible_if));
  if (type === "select" || type === "multiselect") {
    const options = list(q.options).map((o) => ({ key: text(o.key), label: text(o.label) }));
    return { ...base, type, options } as unknown as Question;
  }
  return base as unknown as Question;
}

function repeat(v: unknown): Template["blocks"][number]["repeat"] {
  if (!isObject(v) || v.mode !== "per_product") return { mode: "single" };
  return {
    mode: "per_product",
    product_list: text(v.product_list),
    ...(isObject(v.product_filter) ? { product_filter: v.product_filter } : {}),
  } as unknown as Template["blocks"][number]["repeat"];
}

function template(t: Json): Template {
  const blocks = list(t.blocks).map((b) => ({
    key: text(b.key),
    title: text(b.title),
    required: b.required === true,
    repeat: repeat(b.repeat),
    ...condition(b.visible_if),
    questions: list(b.questions).map(question),
  }));
  return {
    key: text(t.key),
    title: text(t.title),
    ...(isObject(t.applies_to) ? { applies_to: t.applies_to } : {}),
    blocks,
  } as unknown as Template;
}

/** The draft as a {@link VisitConfig} with safe defaults. */
export function looseConfig(doc: BuilderDoc): VisitConfig {
  const document = toDocument(doc);
  return {
    schema_version: 1,
    config_version: 0,
    published_at: "",
    currency: text(document.currency),
    templates: list(document.templates).map(template),
  } as VisitConfig;
}
