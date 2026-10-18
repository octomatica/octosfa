import { z } from "zod";
import { type VisitConfig, visitConfigJsonSchema } from "./generated/visit-config.ts";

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

/** Checks a document against the schema; issue paths look like `templates.0.blocks.1.key`. */
export function parseVisitConfig(document: unknown): ParseResult {
  const result = visitConfigSchema.safeParse(document);
  if (result.success) return { ok: true, config: result.data };
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      message: issue.message,
    })),
  };
}
