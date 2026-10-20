// Question types of the visit builder and the parameters each one has (RFC-2 «Вопросы»). The lists
// follow `contracts/visit-config.schema.json`: a test compares them with the schema of @sfa/config.
import type { Question } from "@sfa/config";

export type QuestionType = Question["type"];

export const QUESTION_TYPES: readonly { type: QuestionType; label: string }[] = [
  { type: "boolean", label: "Yes / No" },
  { type: "number", label: "Number" },
  { type: "money", label: "Money" },
  { type: "text", label: "Text" },
  { type: "select", label: "Single choice" },
  { type: "multiselect", label: "Multiple choice" },
  { type: "photo", label: "Photo" },
  { type: "date", label: "Date" },
  { type: "daterange", label: "Date range" },
];

/** Fields every question has; the rest depends on the type. */
export const COMMON_QUESTION_FIELDS = [
  "key",
  "type",
  "label",
  "hint",
  "required",
  "visible_if",
] as const;

/** How a parameter is typed in: the value kind of the schema. */
export type ParamKind =
  /** JSON number. */
  | "number"
  /** JSON integer with a lower bound. */
  | "integer"
  /** Decimal string `12.50` (money). */
  | "decimal"
  /** Absolute `YYYY-MM-DD` or relative `-30d` date. */
  | "date_bound"
  | "string"
  | "boolean";

export interface ParamSpec {
  name: string;
  label: string;
  kind: ParamKind;
  /** `minimum` of an integer in the schema. */
  min?: number;
  hint?: string;
}

const DATE_HINT = "YYYY-MM-DD, or days from the visit day: -30d, +7d";

/** Parameters by type; `options` of select and multiselect have their own editor. */
export const QUESTION_PARAMS: Record<QuestionType, readonly ParamSpec[]> = {
  boolean: [],
  number: [
    { name: "min", label: "Minimum", kind: "number" },
    { name: "max", label: "Maximum", kind: "number" },
    { name: "integer", label: "Whole numbers only", kind: "boolean" },
    { name: "unit", label: "Unit", kind: "string", hint: "Shown next to the field, e.g. pcs" },
  ],
  money: [
    { name: "min", label: "Minimum", kind: "decimal" },
    { name: "max", label: "Maximum", kind: "decimal" },
  ],
  text: [
    { name: "max_length", label: "Maximum length", kind: "integer", min: 1 },
    { name: "multiline", label: "Several lines", kind: "boolean" },
  ],
  select: [],
  multiselect: [
    { name: "min_selected", label: "Select at least", kind: "integer", min: 0 },
    { name: "max_selected", label: "Select at most", kind: "integer", min: 1 },
  ],
  photo: [
    { name: "min_count", label: "Photos at least", kind: "integer", min: 0 },
    { name: "max_count", label: "Photos at most", kind: "integer", min: 1 },
    { name: "allow_gallery", label: "Allow gallery", kind: "boolean" },
  ],
  date: [
    { name: "min", label: "Earliest date", kind: "date_bound", hint: DATE_HINT },
    { name: "max", label: "Latest date", kind: "date_bound", hint: DATE_HINT },
  ],
  daterange: [
    { name: "min", label: "Earliest date", kind: "date_bound", hint: DATE_HINT },
    { name: "max", label: "Latest date", kind: "date_bound", hint: DATE_HINT },
    { name: "max_days", label: "Longest range, days", kind: "integer", min: 1 },
  ],
};

export const hasOptions = (type: unknown): type is "select" | "multiselect" =>
  type === "select" || type === "multiselect";

export const isQuestionType = (type: unknown): type is QuestionType =>
  QUESTION_TYPES.some((t) => t.type === type);

/** Patterns of the schema for the string kinds (`Decimal`, `DateBound`). */
const PATTERNS: Partial<Record<ParamKind, RegExp>> = {
  decimal: /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/,
  date_bound: /^([0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])|[+-][0-9]+d)$/,
};

/** What is wrong with a typed string parameter; the publication checks the rest. */
export function paramError(kind: ParamKind, value: string): string | undefined {
  const pattern = PATTERNS[kind];
  if (!pattern || value === "" || pattern.test(value)) return undefined;
  return kind === "decimal" ? "A decimal number, e.g. 12.50" : "A date YYYY-MM-DD or -30d";
}
