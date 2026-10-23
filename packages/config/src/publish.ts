import type { VisitConfig } from "./generated/visit-config.ts";
import { type Catalog, conditionIssues } from "./publish-conditions.ts";
import {
  type KeyScope,
  type PublishLocale,
  type PublishTexts,
  publishTexts,
} from "./publish-texts.ts";
import { MAX_SCHEMA_VERSION, parseVisitConfig } from "./visit-config.ts";

// Checks of a visit config before publication (RFC-2 «Валидация», при публикации): the schema,
// supported `schema_version`, unique keys, a key never changes its type, conditions and references
// (ADR-0024, ADR-0026). Every question type and block mode is publishable since task 2.15, when
// the app renders them all (ADR-0015 lifted). Server only: the app does not publish.

/** Codes of {@link PublishIssue}, in the order of the checks. */
export const PUBLISH_ISSUE_CODES = [
  /** The document does not pass the JSON Schema of the contract. */
  "schema",
  /** `schema_version` is newer than this server understands. */
  "schema_version",
  /** A key repeats in its scope: templates of the document, blocks and questions of a template, options of a question. */
  "duplicate_key",
  /** The same key has different types in two templates of the document. */
  "key_type_mismatch",
  /** The key had another type in a published version of the project. */
  "key_type_changed",
  /** `q` in `applies_to` or `product_filter`; `product_attr` outside `product_filter` and questions of a per_product block. */
  "source_not_allowed",
  /** `q` names no question of the template (or names a block). */
  "unknown_question",
  /** `q` names a question of a per_product block from outside that block. */
  "per_product_reference",
  /** `q` names a question that is not above the condition. */
  "forward_reference",
  /** The operator does not apply to the type of the value (ADR-0024 п. 2–3). */
  "operator_not_allowed",
  /** The literal is missing, extra, of another type, not an option key or not an existing date. */
  "invalid_literal",
  /** `attr` names no outlet attribute of the project (ADR-0026). */
  "unknown_attribute",
  /** `product_attr` names no SKU attribute of the project (ADR-0026). */
  "unknown_product_attribute",
  /** `product_list` names no product list of the project. */
  "unknown_product_list",
  /** An absolute `min`/`max` of a date question is not an existing date (`2026-02-31`). */
  "invalid_date",
] as const;

export type PublishIssueCode = (typeof PUBLISH_ISSUE_CODES)[number];

/** `path` points into the document: `templates.0.blocks.1.questions.0.type`. */
export type PublishIssue = { path: string; code: PublishIssueCode; message: string };

export type PublishCheck =
  | { ok: true; config: VisitConfig }
  | { ok: false; issues: PublishIssue[] };

/** What a key is: a block, or a question of its type. Two uses of a key must be the same kind. */
type KeyKind =
  | "block"
  | VisitConfig["templates"][number]["blocks"][number]["questions"][number]["type"];

type KeyUse = { kind: KeyKind; path: string };

/** Every key of blocks and questions with its kind, in document order. */
function keyUses(config: VisitConfig): Map<string, KeyUse[]> {
  const uses = new Map<string, KeyUse[]>();
  const add = (key: string, use: KeyUse) => {
    const list = uses.get(key);
    if (list === undefined) uses.set(key, [use]);
    else list.push(use);
  };
  config.templates.forEach((t, ti) => {
    t.blocks.forEach((b, bi) => {
      const bp = `templates.${ti}.blocks.${bi}`;
      add(b.key, { kind: "block", path: `${bp}.key` });
      b.questions.forEach((q, qi) => {
        add(q.key, { kind: q.type, path: `${bp}.questions.${qi}.key` });
      });
    });
  });
  return uses;
}

/** Kinds of the keys of earlier versions; the earliest version wins (it is what reports hold). */
function historyKinds(previous: readonly { version: number; config: VisitConfig }[]) {
  const kinds = new Map<string, { kind: KeyKind; version: number }>();
  for (const { version, config } of [...previous].sort((a, b) => a.version - b.version)) {
    for (const [key, [first]] of keyUses(config)) {
      if (first !== undefined && !kinds.has(key)) kinds.set(key, { kind: first.kind, version });
    }
  }
  return kinds;
}

function duplicates(config: VisitConfig, t: PublishTexts): PublishIssue[] {
  const issues: PublishIssue[] = [];
  const scope = () => {
    const seen = new Map<string, string>();
    return (key: string, path: string, what: KeyScope) => {
      const first = seen.get(key);
      if (first === undefined) seen.set(key, path);
      else {
        issues.push({
          path,
          code: "duplicate_key",
          message: t.duplicateKey(key, what, first),
        });
      }
    };
  };
  const templates = scope();
  config.templates.forEach((template, ti) => {
    const tp = `templates.${ti}`;
    templates(template.key, `${tp}.key`, "template");
    // Blocks and questions of a template share one namespace (RFC-2 «Правила ключей»).
    const inTemplate = scope();
    template.blocks.forEach((b, bi) => {
      const bp = `${tp}.blocks.${bi}`;
      inTemplate(b.key, `${bp}.key`, "template_member");
      b.questions.forEach((q, qi) => {
        const qp = `${bp}.questions.${qi}`;
        inTemplate(q.key, `${qp}.key`, "template_member");
        if (q.type === "select" || q.type === "multiselect") {
          const options = scope();
          q.options.forEach((o, oi) => {
            options(o.key, `${qp}.options.${oi}.key`, "option");
          });
        }
      });
    });
  });
  return issues;
}

function typeIssues(
  config: VisitConfig,
  previous: readonly { version: number; config: VisitConfig }[],
  t: PublishTexts,
): PublishIssue[] {
  const issues: PublishIssue[] = [];
  const history = historyKinds(previous);
  for (const [key, uses] of keyUses(config)) {
    const [first, ...rest] = uses as [KeyUse, ...KeyUse[]];
    const before = history.get(key);
    if (before !== undefined && before.kind !== first.kind) {
      issues.push({
        path: first.path,
        code: "key_type_changed",
        message: t.keyTypeChanged(key, before.kind, before.version),
      });
    }
    // Same template duplicates are reported by `duplicates`; here — the same key in other templates.
    const template = (path: string) => path.split(".")[1];
    for (const use of rest) {
      if (use.kind !== first.kind && template(use.path) !== template(first.path)) {
        issues.push({
          path: use.path,
          code: "key_type_mismatch",
          message: t.keyTypeMismatch(key, first.kind, first.path),
        });
      }
    }
  }
  return issues;
}

export type PublishOptions = {
  /**
   * Names of the project catalog. Without it names of attributes and product lists are not
   * checked; the API always passes it (task 2.8).
   */
  catalog?: Catalog | undefined;
  /** Language of the texts of the issues (ADR-0094 п. 7); English by default. */
  locale?: PublishLocale | undefined;
};

/**
 * Whether `document` may be published as the next version of a project with `previous`
 * versions. The schema comes first: when it fails, only its issues are returned.
 */
export function checkPublication(
  document: unknown,
  previous: readonly { version: number; config: VisitConfig }[],
  options: PublishOptions = {},
): PublishCheck {
  const t = publishTexts(options.locale);
  const parsed = parseVisitConfig(document, options.locale);
  if (!parsed.ok) {
    return {
      ok: false,
      issues: parsed.issues.map((i) => ({ path: i.path, code: "schema", message: i.message })),
    };
  }
  const { config } = parsed;
  const issues: PublishIssue[] = [];
  if (config.schema_version > MAX_SCHEMA_VERSION) {
    issues.push({
      path: "schema_version",
      code: "schema_version",
      message: t.schemaVersion(config.schema_version, MAX_SCHEMA_VERSION),
    });
  }
  issues.push(
    ...duplicates(config, t),
    ...typeIssues(config, previous, t),
    ...conditionIssues(config, options.catalog, options.locale),
  );
  return issues.length === 0 ? { ok: true, config } : { ok: false, issues };
}
