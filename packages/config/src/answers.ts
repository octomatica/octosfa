import type {
  Block,
  PhotoQuestion,
  Question,
  Template,
  VisitConfig,
} from "./generated/visit-config.ts";

// Answer validation (RFC-2 «Валидация», steps 3–5; ADR-0016). sfa_config implements the same
// algorithm; both run the shared fixtures in contracts/fixtures/answers/.

// A missing product and `"product": null` both mean no SKU.
export type Answer = { key: string; product?: string | null; value?: unknown };

export type AnswerErrorCode =
  | "required"
  | "invalid_value"
  | "too_few"
  | "too_many"
  | "unknown_key"
  | "unknown_product"
  | "duplicate";

export type AnswerError = { key: string; product?: string; code: AnswerErrorCode };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isEmptyPhotoList = (q: Question, value: unknown): boolean =>
  q.type === "photo" && Array.isArray(value) && value.length === 0;

function valueError(q: Question, value: unknown): AnswerErrorCode | undefined {
  switch (q.type) {
    case "boolean":
      return typeof value === "boolean" ? undefined : "invalid_value";
    case "photo":
      return photoError(q, value);
    default:
      throw new Error(`question type ${q.type} is not supported yet`);
  }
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

function assertSupported(block: Block): void {
  if (block.repeat.mode !== "single" || block.visible_if !== undefined) {
    throw new Error(`block ${block.key}: per_product and visible_if are not supported yet`);
  }
  for (const q of block.questions) {
    if (q.visible_if !== undefined) {
      throw new Error(`question ${q.key}: visible_if is not supported yet`);
    }
  }
}

/** Errors in the answers to one template, ordered as in ADR-0016. Empty when the visit is valid. */
export function validateAnswers(template: Template, answers: readonly Answer[]): AnswerError[] {
  const byKey = new Map<string, Answer[]>();
  for (const a of answers) {
    const same = byKey.get(a.key);
    if (same === undefined) byKey.set(a.key, [a]);
    else same.push(a);
  }

  const errors: AnswerError[] = [];
  const known = new Set<string>();
  for (const block of template.blocks) {
    assertSupported(block);
    for (const q of block.questions) known.add(q.key);

    // An answer starts a block unless it names a product or is an empty photo list.
    const started = block.questions.some((q) =>
      (byKey.get(q.key) ?? []).some((a) => a.product == null && !isEmptyPhotoList(q, a.value)),
    );
    if (!started && block.required === true) errors.push({ key: block.key, code: "required" });

    for (const q of block.questions) {
      let answered = false;
      for (const a of byKey.get(q.key) ?? []) {
        if (a.product != null) {
          errors.push({ key: q.key, product: a.product, code: "unknown_product" });
        } else if (isEmptyPhotoList(q, a.value)) {
          // No answer: it neither counts nor takes the place of a later answer.
        } else if (answered) {
          errors.push({ key: q.key, code: "duplicate" });
        } else {
          answered = true;
          const code = valueError(q, a.value);
          if (code !== undefined) errors.push({ key: q.key, code });
        }
      }
      if (started && !answered && q.required === true)
        errors.push({ key: q.key, code: "required" });
    }
  }

  for (const a of answers) {
    if (!known.has(a.key)) {
      errors.push(
        a.product == null
          ? { key: a.key, code: "unknown_key" }
          : { key: a.key, product: a.product, code: "unknown_key" },
      );
    }
  }
  return errors;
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
