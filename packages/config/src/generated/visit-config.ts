// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/visit-config.schema.json. Regenerate: pnpm --filter @sfa/config generate

/**
 * Stable snake_case key.
 *
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Key".
 */
export type Key = string;
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Condition".
 */
export type Condition =
  | QuestionCompare
  | OutletAttrCompare
  | ProductAttrCompare
  | AllCondition
  | AnyCondition
  | NotCondition;
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Op".
 */
export type Op =
  | "eq"
  | "neq"
  | "in"
  | "nin"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "contains"
  | "answered"
  | "not_answered";
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Literal".
 */
export type Literal = string | number | boolean | (string | number | boolean)[];
/**
 * Name of data outside the config: an outlet or product attribute, a product list. Its format is set by import, not by RFC-2.
 *
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Name".
 */
export type Name = string;
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Repeat".
 */
export type Repeat = RepeatSingle | RepeatPerProduct;
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Question".
 */
export type Question =
  | BooleanQuestion
  | NumberQuestion
  | MoneyQuestion
  | TextQuestion
  | SelectQuestion
  | MultiselectQuestion
  | PhotoQuestion
  | DateQuestion
  | DaterangeQuestion;
/**
 * Decimal number as a string, no float.
 *
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Decimal".
 */
export type Decimal = string;
/**
 * Absolute date YYYY-MM-DD or a date relative to the visit day, e.g. -30d.
 *
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "DateBound".
 */
export type DateBound = string;

/**
 * Visit configuration of one published project version (RFC-2).
 */
export interface VisitConfig {
  /**
   * Format version, see RFC-2 «Эволюция схемы».
   */
  schema_version: number;
  /**
   * Published version number of the project.
   */
  config_version: number;
  published_at: string;
  /**
   * ISO 4217 code of money questions.
   */
  currency: string;
  /**
   * @minItems 1
   */
  templates: [Template, ...Template[]];
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Template".
 */
export interface Template {
  key: Key;
  title: string;
  applies_to?: Condition;
  allow_unplanned?: boolean;
  gps?: Gps;
  duration?: Duration;
  /**
   * @minItems 1
   */
  blocks: [Block, ...Block[]];
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "QuestionCompare".
 */
export interface QuestionCompare {
  q: Key;
  op: Op;
  value?: Literal;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "OutletAttrCompare".
 */
export interface OutletAttrCompare {
  attr: Name;
  op: Op;
  value?: Literal;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "ProductAttrCompare".
 */
export interface ProductAttrCompare {
  product_attr: Name;
  op: Op;
  value?: Literal;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "AllCondition".
 */
export interface AllCondition {
  /**
   * @minItems 1
   */
  all: [Condition, ...Condition[]];
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "AnyCondition".
 */
export interface AnyCondition {
  /**
   * @minItems 1
   */
  any: [Condition, ...Condition[]];
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "NotCondition".
 */
export interface NotCondition {
  not: Condition;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Gps".
 */
export interface Gps {
  required: boolean;
  /**
   * Geofence radius of the template; the outlet's own radius takes precedence, 150 m when neither has one (ADR-0040).
   */
  radius_m?: number;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Duration".
 */
export interface Duration {
  min_minutes?: number;
  max_minutes?: number;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Block".
 */
export interface Block {
  key: Key;
  title: string;
  required?: boolean;
  visible_if?: Condition;
  repeat: Repeat;
  /**
   * @minItems 1
   */
  questions: [Question, ...Question[]];
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "RepeatSingle".
 */
export interface RepeatSingle {
  mode: "single";
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "RepeatPerProduct".
 */
export interface RepeatPerProduct {
  mode: "per_product";
  product_list: Name;
  product_filter?: Condition;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "BooleanQuestion".
 */
export interface BooleanQuestion {
  key: Key;
  type: "boolean";
  label: string;
  hint?: string;
  required?: boolean;
  visible_if?: Condition;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "NumberQuestion".
 */
export interface NumberQuestion {
  key: Key;
  type: "number";
  label: string;
  hint?: string;
  required?: boolean;
  visible_if?: Condition;
  min?: number;
  max?: number;
  integer?: boolean;
  unit?: string;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "MoneyQuestion".
 */
export interface MoneyQuestion {
  key: Key;
  type: "money";
  label: string;
  hint?: string;
  required?: boolean;
  visible_if?: Condition;
  min?: Decimal;
  max?: Decimal;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "TextQuestion".
 */
export interface TextQuestion {
  key: Key;
  type: "text";
  label: string;
  hint?: string;
  required?: boolean;
  visible_if?: Condition;
  max_length?: number;
  multiline?: boolean;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "SelectQuestion".
 */
export interface SelectQuestion {
  key: Key;
  type: "select";
  label: string;
  hint?: string;
  required?: boolean;
  visible_if?: Condition;
  /**
   * @minItems 1
   */
  options: [Option, ...Option[]];
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "Option".
 */
export interface Option {
  key: Key;
  label: string;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "MultiselectQuestion".
 */
export interface MultiselectQuestion {
  key: Key;
  type: "multiselect";
  label: string;
  hint?: string;
  required?: boolean;
  visible_if?: Condition;
  /**
   * @minItems 1
   */
  options: [Option, ...Option[]];
  min_selected?: number;
  max_selected?: number;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "PhotoQuestion".
 */
export interface PhotoQuestion {
  key: Key;
  type: "photo";
  label: string;
  hint?: string;
  required?: boolean;
  visible_if?: Condition;
  min_count?: number;
  max_count?: number;
  allow_gallery?: boolean;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "DateQuestion".
 */
export interface DateQuestion {
  key: Key;
  type: "date";
  label: string;
  hint?: string;
  required?: boolean;
  visible_if?: Condition;
  min?: DateBound;
  max?: DateBound;
}
/**
 * This interface was referenced by `VisitConfig`'s JSON-Schema
 * via the `definition` "DaterangeQuestion".
 */
export interface DaterangeQuestion {
  key: Key;
  type: "daterange";
  label: string;
  hint?: string;
  required?: boolean;
  visible_if?: Condition;
  min?: DateBound;
  max?: DateBound;
  max_days?: number;
}

/** The visit config JSON Schema, verbatim. */
export const visitConfigJsonSchema = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://sfa.octomatica.io/contracts/visit-config.schema.json",
  "title": "VisitConfig",
  "description": "Visit configuration of one published project version (RFC-2).",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "schema_version",
    "config_version",
    "published_at",
    "currency",
    "templates"
  ],
  "properties": {
    "schema_version": {
      "description": "Format version, see RFC-2 «Эволюция схемы».",
      "type": "integer",
      "minimum": 1
    },
    "config_version": {
      "description": "Published version number of the project.",
      "type": "integer",
      "minimum": 1
    },
    "published_at": {
      "type": "string",
      "format": "date-time"
    },
    "currency": {
      "description": "ISO 4217 code of money questions.",
      "type": "string",
      "pattern": "^[A-Z]{3}$"
    },
    "templates": {
      "type": "array",
      "minItems": 1,
      "items": {
        "$ref": "#/$defs/Template"
      }
    }
  },
  "$defs": {
    "Key": {
      "description": "Stable snake_case key.",
      "type": "string",
      "pattern": "^[a-z][a-z0-9_]*$",
      "maxLength": 64
    },
    "Name": {
      "description": "Name of data outside the config: an outlet or product attribute, a product list. Its format is set by import, not by RFC-2.",
      "type": "string",
      "minLength": 1
    },
    "Template": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "title",
        "blocks"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "title": {
          "type": "string",
          "minLength": 1
        },
        "applies_to": {
          "$ref": "#/$defs/Condition"
        },
        "allow_unplanned": {
          "type": "boolean",
          "default": false
        },
        "gps": {
          "$ref": "#/$defs/Gps"
        },
        "duration": {
          "$ref": "#/$defs/Duration"
        },
        "blocks": {
          "type": "array",
          "minItems": 1,
          "items": {
            "$ref": "#/$defs/Block"
          }
        }
      }
    },
    "Gps": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "required"
      ],
      "properties": {
        "required": {
          "type": "boolean"
        },
        "radius_m": {
          "description": "Geofence radius of the template; the outlet's own radius takes precedence, 150 m when neither has one (ADR-0040).",
          "type": "integer",
          "minimum": 1
        }
      }
    },
    "Duration": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "min_minutes": {
          "type": "integer",
          "minimum": 0
        },
        "max_minutes": {
          "type": "integer",
          "minimum": 1
        }
      }
    },
    "Block": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "title",
        "repeat",
        "questions"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "title": {
          "type": "string",
          "minLength": 1
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        },
        "repeat": {
          "$ref": "#/$defs/Repeat"
        },
        "questions": {
          "type": "array",
          "minItems": 1,
          "items": {
            "$ref": "#/$defs/Question"
          }
        }
      }
    },
    "Repeat": {
      "anyOf": [
        {
          "$ref": "#/$defs/RepeatSingle"
        },
        {
          "$ref": "#/$defs/RepeatPerProduct"
        }
      ]
    },
    "RepeatSingle": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "mode"
      ],
      "properties": {
        "mode": {
          "const": "single"
        }
      }
    },
    "RepeatPerProduct": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "mode",
        "product_list"
      ],
      "properties": {
        "mode": {
          "const": "per_product"
        },
        "product_list": {
          "$ref": "#/$defs/Name"
        },
        "product_filter": {
          "$ref": "#/$defs/Condition"
        }
      }
    },
    "Question": {
      "anyOf": [
        {
          "$ref": "#/$defs/BooleanQuestion"
        },
        {
          "$ref": "#/$defs/NumberQuestion"
        },
        {
          "$ref": "#/$defs/MoneyQuestion"
        },
        {
          "$ref": "#/$defs/TextQuestion"
        },
        {
          "$ref": "#/$defs/SelectQuestion"
        },
        {
          "$ref": "#/$defs/MultiselectQuestion"
        },
        {
          "$ref": "#/$defs/PhotoQuestion"
        },
        {
          "$ref": "#/$defs/DateQuestion"
        },
        {
          "$ref": "#/$defs/DaterangeQuestion"
        }
      ]
    },
    "Decimal": {
      "description": "Decimal number as a string, no float.",
      "type": "string",
      "pattern": "^-?(0|[1-9][0-9]*)(\\.[0-9]+)?$"
    },
    "DateBound": {
      "description": "Absolute date YYYY-MM-DD or a date relative to the visit day, e.g. -30d.",
      "type": "string",
      "pattern": "^([0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])|[+-][0-9]+d)$"
    },
    "Option": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "label"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "label": {
          "type": "string",
          "minLength": 1
        }
      }
    },
    "BooleanQuestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "type",
        "label"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "type": {
          "const": "boolean"
        },
        "label": {
          "type": "string",
          "minLength": 1
        },
        "hint": {
          "type": "string"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        }
      }
    },
    "NumberQuestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "type",
        "label"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "type": {
          "const": "number"
        },
        "label": {
          "type": "string",
          "minLength": 1
        },
        "hint": {
          "type": "string"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        },
        "min": {
          "type": "number"
        },
        "max": {
          "type": "number"
        },
        "integer": {
          "type": "boolean",
          "default": false
        },
        "unit": {
          "type": "string"
        }
      }
    },
    "MoneyQuestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "type",
        "label"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "type": {
          "const": "money"
        },
        "label": {
          "type": "string",
          "minLength": 1
        },
        "hint": {
          "type": "string"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        },
        "min": {
          "$ref": "#/$defs/Decimal"
        },
        "max": {
          "$ref": "#/$defs/Decimal"
        }
      }
    },
    "TextQuestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "type",
        "label"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "type": {
          "const": "text"
        },
        "label": {
          "type": "string",
          "minLength": 1
        },
        "hint": {
          "type": "string"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        },
        "max_length": {
          "type": "integer",
          "minimum": 1
        },
        "multiline": {
          "type": "boolean",
          "default": false
        }
      }
    },
    "SelectQuestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "type",
        "label",
        "options"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "type": {
          "const": "select"
        },
        "label": {
          "type": "string",
          "minLength": 1
        },
        "hint": {
          "type": "string"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        },
        "options": {
          "type": "array",
          "minItems": 1,
          "items": {
            "$ref": "#/$defs/Option"
          }
        }
      }
    },
    "MultiselectQuestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "type",
        "label",
        "options"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "type": {
          "const": "multiselect"
        },
        "label": {
          "type": "string",
          "minLength": 1
        },
        "hint": {
          "type": "string"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        },
        "options": {
          "type": "array",
          "minItems": 1,
          "items": {
            "$ref": "#/$defs/Option"
          }
        },
        "min_selected": {
          "type": "integer",
          "minimum": 0
        },
        "max_selected": {
          "type": "integer",
          "minimum": 1
        }
      }
    },
    "PhotoQuestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "type",
        "label"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "type": {
          "const": "photo"
        },
        "label": {
          "type": "string",
          "minLength": 1
        },
        "hint": {
          "type": "string"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        },
        "min_count": {
          "type": "integer",
          "minimum": 0
        },
        "max_count": {
          "type": "integer",
          "minimum": 1
        },
        "allow_gallery": {
          "type": "boolean",
          "default": false
        }
      }
    },
    "DateQuestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "type",
        "label"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "type": {
          "const": "date"
        },
        "label": {
          "type": "string",
          "minLength": 1
        },
        "hint": {
          "type": "string"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        },
        "min": {
          "$ref": "#/$defs/DateBound"
        },
        "max": {
          "$ref": "#/$defs/DateBound"
        }
      }
    },
    "DaterangeQuestion": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "type",
        "label"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "type": {
          "const": "daterange"
        },
        "label": {
          "type": "string",
          "minLength": 1
        },
        "hint": {
          "type": "string"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "visible_if": {
          "$ref": "#/$defs/Condition"
        },
        "min": {
          "$ref": "#/$defs/DateBound"
        },
        "max": {
          "$ref": "#/$defs/DateBound"
        },
        "max_days": {
          "type": "integer",
          "minimum": 1
        }
      }
    },
    "Condition": {
      "anyOf": [
        {
          "$ref": "#/$defs/QuestionCompare"
        },
        {
          "$ref": "#/$defs/OutletAttrCompare"
        },
        {
          "$ref": "#/$defs/ProductAttrCompare"
        },
        {
          "$ref": "#/$defs/AllCondition"
        },
        {
          "$ref": "#/$defs/AnyCondition"
        },
        {
          "$ref": "#/$defs/NotCondition"
        }
      ]
    },
    "Op": {
      "enum": [
        "eq",
        "neq",
        "in",
        "nin",
        "gt",
        "gte",
        "lt",
        "lte",
        "contains",
        "answered",
        "not_answered"
      ]
    },
    "Literal": {
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "number"
        },
        {
          "type": "boolean"
        },
        {
          "type": "array",
          "items": {
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "number"
              },
              {
                "type": "boolean"
              }
            ]
          }
        }
      ]
    },
    "QuestionCompare": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "q",
        "op"
      ],
      "properties": {
        "q": {
          "$ref": "#/$defs/Key"
        },
        "op": {
          "$ref": "#/$defs/Op"
        },
        "value": {
          "$ref": "#/$defs/Literal"
        }
      }
    },
    "OutletAttrCompare": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "attr",
        "op"
      ],
      "properties": {
        "attr": {
          "$ref": "#/$defs/Name"
        },
        "op": {
          "$ref": "#/$defs/Op"
        },
        "value": {
          "$ref": "#/$defs/Literal"
        }
      }
    },
    "ProductAttrCompare": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "product_attr",
        "op"
      ],
      "properties": {
        "product_attr": {
          "$ref": "#/$defs/Name"
        },
        "op": {
          "$ref": "#/$defs/Op"
        },
        "value": {
          "$ref": "#/$defs/Literal"
        }
      }
    },
    "AllCondition": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "all"
      ],
      "properties": {
        "all": {
          "type": "array",
          "minItems": 1,
          "items": {
            "$ref": "#/$defs/Condition"
          }
        }
      }
    },
    "AnyCondition": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "any"
      ],
      "properties": {
        "any": {
          "type": "array",
          "minItems": 1,
          "items": {
            "$ref": "#/$defs/Condition"
          }
        }
      }
    },
    "NotCondition": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "not"
      ],
      "properties": {
        "not": {
          "$ref": "#/$defs/Condition"
        }
      }
    }
  }
};
