import { z } from "zod";
import {
  type Answer,
  type AnswerError,
  type AnswerErrorCode,
  visitAnswersJsonSchema,
} from "./generated/visit-answers.ts";

// Zod schemas of the answer contract, built from contracts/visit-answers.schema.json itself, not
// written by hand (ADR-0017): the API validates requests and describes the mobile OpenAPI with them.

const definition = (name: keyof typeof visitAnswersJsonSchema.$defs) =>
  z.fromJSONSchema({
    $ref: `#/$defs/${name}`,
    $defs: visitAnswersJsonSchema.$defs,
  } as unknown as z.core.JSONSchema.JSONSchema);

export const answerSchema = definition("Answer") as z.ZodType<Answer>;
export const answerErrorSchema = definition("AnswerError") as z.ZodType<AnswerError>;

/** Every code of ADR-0016, in the order of the contract. */
export const ANSWER_ERROR_CODES = visitAnswersJsonSchema.$defs.AnswerErrorCode
  .enum as readonly AnswerErrorCode[];
