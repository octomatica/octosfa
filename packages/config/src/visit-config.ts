import { z } from "zod";
import { type VisitConfig, visitConfigJsonSchema } from "./generated/visit-config.ts";
import { type PublishLocale, publishTexts, zodErrors } from "./publish-texts.ts";

/**
 * Highest `schema_version` this package understands (RFC-2 «Эволюция схемы»). Raised together with
 * the schema when a new question type, operator or repeat mode appears.
 */
export const MAX_SCHEMA_VERSION = 1;

/**
 * Zod schema of the visit config document, built from the contract itself
 * (`contracts/visit-config.schema.json`), not written by hand. Parsing fills in schema defaults
 * (`required: false`, `allow_gallery: false`, ...).
 */
export const visitConfigSchema = z.fromJSONSchema(
  visitConfigJsonSchema as unknown as z.core.JSONSchema.JSONSchema,
) as z.ZodType<VisitConfig>;

export type ParseResult =
  | { ok: true; config: VisitConfig }
  | { ok: false; issues: { path: string; message: string }[] };

export type Issue = { path: string; message: string };
type ZodIssue = z.core.$ZodIssue;

/** A mismatch of a literal such as `"type": "boolean"`: the branch of a union is not this one. */
const isLiteralMiss = (issue: ZodIssue): boolean =>
  issue.code === "invalid_value" && issue.values.length === 1;

const pathOf = (prefix: string, path: readonly PropertyKey[]): string =>
  [prefix, ...path.map(String)].filter((p) => p !== "").join(".");

/**
 * Issues of a failed union (`anyOf` in the contract) said for the branch the author meant, not
 * for every branch: the one whose literals (`type`, `mode`) match, else the closest one. When no
 * branch has its literal, the literal is reported with all allowed values ("expected one of").
 * Also used for report definitions (`reports.ts`), whose views are a union by `view`.
 */
export function readable(issue: ZodIssue, prefix: string, locale: PublishLocale = "en"): Issue[] {
  if (issue.code !== "invalid_union" || issue.errors.length === 0) {
    return [{ path: pathOf(prefix, issue.path), message: issue.message }];
  }
  const at = pathOf(prefix, issue.path);
  const branches = issue.errors;
  const matching = branches.filter((b) => !b.some(isLiteralMiss));
  if (matching.length === 0) {
    const misses = branches.map((b) => b.find(isLiteralMiss));
    const paths = new Set(misses.map((m) => m?.path.join(".")));
    if (paths.size === 1 && misses.every((m) => m !== undefined)) {
      const values = misses.flatMap((m) => (m.code === "invalid_value" ? m.values : []));
      const first = misses[0] as ZodIssue;
      return [
        {
          path: pathOf(at, first.path),
          message: publishTexts(locale).oneOf(values),
        },
      ];
    }
  }
  const candidates = matching.length > 0 ? matching : branches;
  const closest = candidates.reduce((a, b) => (b.length < a.length ? b : a));
  return closest.flatMap((i) => readable(i, at, locale));
}

/**
 * Checks a document against the schema; issue paths look like `templates.0.blocks.1.key`, texts are
 * in `locale` (ADR-0094 п. 7).
 */
export function parseVisitConfig(document: unknown, locale: PublishLocale = "en"): ParseResult {
  const error = zodErrors(locale);
  const result = visitConfigSchema.safeParse(document, error === undefined ? undefined : { error });
  if (result.success) return { ok: true, config: result.data };
  return {
    ok: false,
    issues: result.error.issues.flatMap((issue) => readable(issue, "", locale)),
  };
}
