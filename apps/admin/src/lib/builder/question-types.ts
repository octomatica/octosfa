// Question types of the visit builder and the parameters each one has (RFC-2 «Вопросы»). The lists
// follow `contracts/visit-config.schema.json`: a test compares them with the schema of @sfa/config.
import type { Question } from "@sfa/config";
import { t } from "@/i18n";
import type { Messages } from "@/i18n/en";

export type QuestionType = Question["type"];

const TYPES: readonly QuestionType[] = [
  "boolean",
  "number",
  "money",
  "text",
  "select",
  "multiselect",
  "photo",
  "date",
  "daterange",
];

/** The types with their names in the current language. */
export const QUESTION_TYPES: readonly { type: QuestionType; label: string }[] = TYPES.map(
  (type) => ({
    type,
    get label() {
      return t().builder.types[type];
    },
  }),
);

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

type ParamText = keyof Messages["builder"]["params"];

/** A parameter whose label (and hint) follow the current language. */
function param(name: string, label: ParamText, kind: ParamKind, min?: number): ParamSpec {
  return {
    name,
    kind,
    ...(min === undefined ? {} : { min }),
    get label() {
      return t().builder.params[label];
    },
  };
}

function hinted(name: string, label: ParamText, kind: ParamKind, hint: ParamText): ParamSpec {
  return {
    name,
    kind,
    get label() {
      return t().builder.params[label];
    },
    get hint() {
      return t().builder.params[hint];
    },
  };
}

/** Parameters by type; `options` of select and multiselect have their own editor. */
export const QUESTION_PARAMS: Record<QuestionType, readonly ParamSpec[]> = {
  boolean: [],
  number: [
    param("min", "min", "number"),
    param("max", "max", "number"),
    param("integer", "integer", "boolean"),
    hinted("unit", "unit", "string", "unitHint"),
  ],
  money: [param("min", "min", "decimal"), param("max", "max", "decimal")],
  text: [
    param("max_length", "maxLength", "integer", 1),
    param("multiline", "multiline", "boolean"),
  ],
  select: [],
  multiselect: [
    param("min_selected", "minSelected", "integer", 0),
    param("max_selected", "maxSelected", "integer", 1),
  ],
  photo: [
    param("min_count", "minCount", "integer", 0),
    param("max_count", "maxCount", "integer", 1),
    param("allow_gallery", "allowGallery", "boolean"),
  ],
  date: [
    hinted("min", "earliest", "date_bound", "dateHint"),
    hinted("max", "latest", "date_bound", "dateHint"),
  ],
  daterange: [
    hinted("min", "earliest", "date_bound", "dateHint"),
    hinted("max", "latest", "date_bound", "dateHint"),
    param("max_days", "maxDays", "integer", 1),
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
  const p = t().builder.params;
  return kind === "decimal" ? p.decimalError : p.dateError;
}
