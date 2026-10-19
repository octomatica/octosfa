// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/visit-answers.schema.json. Regenerate: pnpm --filter @sfa/config generate

/**
 * Codes of ADR-0016 and ADR-0025. Codes are only ever added, never renamed or removed.
 *
 * This interface was referenced by `VisitAnswers`'s JSON-Schema
 * via the `definition` "AnswerErrorCode".
 */
export type AnswerErrorCode =
  | "required"
  | "invalid_value"
  | "too_few"
  | "too_many"
  | "unknown_key"
  | "unknown_product"
  | "duplicate"
  | "too_small"
  | "too_large"
  | "too_long"
  | "invalid_range"
  | "period_too_long";

/**
 * Answers of a visit and the errors of their validation (RFC-2 «Валидация», ADR-0016, ADR-0017). The mobile API uses Answer and AnswerError as they are.
 */
export interface VisitAnswers {
  answers: Answer[];
}
/**
 * One answer: the question key, the SKU of a per_product block, the value in the format of the question type (RFC-2). A missing product and null mean the same: no SKU.
 *
 * This interface was referenced by `VisitAnswers`'s JSON-Schema
 * via the `definition` "Answer".
 */
export interface Answer {
  key: string;
  product?: string | null;
  /**
   * Any JSON value; its format is checked by the validator, not by this schema.
   */
  value?: unknown;
}
/**
 * One violation found by the answer validator (ADR-0016, ADR-0025).
 *
 * This interface was referenced by `VisitAnswers`'s JSON-Schema
 * via the `definition` "AnswerError".
 */
export interface AnswerError {
  /**
   * Key of the question, or of the block for a required block that is not started (for a per_product block, with the SKU).
   */
  key: string;
  product?: string;
  code: AnswerErrorCode;
}

/** The visit answers JSON Schema, verbatim. */
export const visitAnswersJsonSchema = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://sfa.octomatica.io/contracts/visit-answers.schema.json",
  "title": "VisitAnswers",
  "description": "Answers of a visit and the errors of their validation (RFC-2 «Валидация», ADR-0016, ADR-0017). The mobile API uses Answer and AnswerError as they are.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "answers"
  ],
  "properties": {
    "answers": {
      "type": "array",
      "items": {
        "$ref": "#/$defs/Answer"
      }
    }
  },
  "$defs": {
    "Answer": {
      "description": "One answer: the question key, the SKU of a per_product block, the value in the format of the question type (RFC-2). A missing product and null mean the same: no SKU.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key"
      ],
      "properties": {
        "key": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "product": {
          "anyOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 200
            },
            {
              "type": "null"
            }
          ]
        },
        "value": {
          "description": "Any JSON value; its format is checked by the validator, not by this schema."
        }
      }
    },
    "AnswerError": {
      "description": "One violation found by the answer validator (ADR-0016, ADR-0025).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "code"
      ],
      "properties": {
        "key": {
          "description": "Key of the question, or of the block for a required block that is not started (for a per_product block, with the SKU).",
          "type": "string"
        },
        "product": {
          "type": "string"
        },
        "code": {
          "$ref": "#/$defs/AnswerErrorCode"
        }
      }
    },
    "AnswerErrorCode": {
      "description": "Codes of ADR-0016 and ADR-0025. Codes are only ever added, never renamed or removed.",
      "type": "string",
      "enum": [
        "required",
        "invalid_value",
        "too_few",
        "too_many",
        "unknown_key",
        "unknown_product",
        "duplicate",
        "too_small",
        "too_large",
        "too_long",
        "invalid_range",
        "period_too_long"
      ]
    }
  }
};
