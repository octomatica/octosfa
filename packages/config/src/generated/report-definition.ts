// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/report-definition.schema.json. Regenerate: pnpm --filter @sfa/config generate

/**
 * Report definition (RFC-5 «ReportDefinition», ADR-0063) or a standard report template; code checks each against its own $defs entry.
 */
export type ReportContract = ReportDefinition | ReportTemplate;
/**
 * One report: what to show, how to group, which filters (RFC-5 «ReportDefinition», ADR-0063).
 */
export type ReportDefinition =
  TableReport | PivotReport | ChartReport | KpiReport | PhotosReport | AnswersReport;
export type Dimension = FieldId | DimensionRef;
/**
 * Catalog field (RFC-5 «Семантический слой»): `sys.<name>`, `attr.outlet.<key>`, `attr.product.<key>`, `q.<question_key>`. In report templates a key may be a parameter `{{name}}`.
 */
export type FieldId = string;
export type Label = string;
/**
 * @maxItems 4
 */
export type Sort =
  | []
  | [SortByMetric | SortByField]
  | [SortByMetric | SortByField, SortByMetric | SortByField]
  | [SortByMetric | SortByField, SortByMetric | SortByField, SortByMetric | SortByField]
  | [
      SortByMetric | SortByField,
      SortByMetric | SortByField,
      SortByMetric | SortByField,
      SortByMetric | SortByField
    ];
export type Dir = "asc" | "desc";
/**
 * Rows on screen; an Excel export has its own limit (RFC-5).
 */
export type Limit = number;
export type Filter = FilterCompare | FilterAll | FilterAny | FilterNot;
/**
 * Operators of RFC-5 plus `active_on`: a `daterange` answer whose period contains the date (ADR-0063).
 */
export type FilterOp =
  "eq" | "neq" | "in" | "nin" | "gt" | "gte" | "lt" | "lte" | "between" | "active_on";
export type FilterValue = Scalar | [Scalar, ...Scalar[]] | RelativeDate | Range;
export type Scalar = string | number | boolean;
/**
 * Stable snake_case key.
 */
export type Key = string;
/**
 * Question or attribute a project binds in its settings (ADR-0061 p. 4, ADR-0063).
 */
export type TemplateParam = "availability" | "price" | "rrp" | "promo";

/**
 * Rows grouped by up to 3 dimensions, one line per group, with up to 6 metrics.
 */
export interface TableReport {
  /**
   * Format version of the definition (RFC-5).
   */
  schema_version: number;
  title: string;
  view: "table";
  /**
   * @minItems 1
   * @maxItems 3
   */
  rows: [Dimension] | [Dimension, Dimension] | [Dimension, Dimension, Dimension];
  /**
   * @minItems 0
   * @maxItems 6
   */
  metrics?:
    | []
    | [Metric]
    | [Metric, Metric]
    | [Metric, Metric, Metric]
    | [Metric, Metric, Metric, Metric]
    | [Metric, Metric, Metric, Metric, Metric]
    | [Metric, Metric, Metric, Metric, Metric, Metric];
  sort?: Sort;
  limit?: Limit;
  filters?: Filter;
}
export interface DimensionRef {
  field: FieldId;
  /**
   * Granularity of a date dimension.
   */
  grain?: "day" | "week" | "month";
  label?: Label;
}
export interface Metric {
  field: FieldId;
  /**
   * Required for questions; a system metric (`sys.visits`) is already a number and has none.
   */
  agg?:
    | "count"
    | "share_true"
    | "share_false"
    | "share"
    | "share_visits"
    | "sum"
    | "avg"
    | "min"
    | "max"
    | "median"
    | "deviation_pct";
  /**
   * `deviation_pct` only: SKU attribute to compare each answer with, in percent (answer / baseline - 1, averaged).
   */
  baseline?: string;
  label?: Label;
}
export interface SortByMetric {
  /**
   * Index in `metrics`.
   */
  metric: number;
  dir: Dir;
}
export interface SortByField {
  field: FieldId;
  dir: Dir;
}
export interface FilterCompare {
  field: FieldId;
  op: FilterOp;
  value: FilterValue;
}
/**
 * Period relative to the day the report runs, in the project time zone.
 */
export interface RelativeDate {
  relative: "today" | "last_7_days" | "last_30_days" | "this_month" | "prev_month";
}
/**
 * Bounds of `between`, both inclusive; a relative bound takes its first (`from`) or last (`to`) day.
 */
export interface Range {
  from: Scalar | RelativeDate;
  to: Scalar | RelativeDate;
}
export interface FilterAll {
  /**
   * @minItems 1
   */
  all: [Filter, ...Filter[]];
}
export interface FilterAny {
  /**
   * @minItems 1
   */
  any: [Filter, ...Filter[]];
}
export interface FilterNot {
  not: Filter;
}
/**
 * Up to 3 dimensions in rows and 1 in columns, metrics in the cells; computed on the server.
 */
export interface PivotReport {
  /**
   * Format version of the definition (RFC-5).
   */
  schema_version: number;
  title: string;
  view: "pivot";
  /**
   * @minItems 1
   * @maxItems 3
   */
  rows: [Dimension] | [Dimension, Dimension] | [Dimension, Dimension, Dimension];
  /**
   * @minItems 0
   * @maxItems 1
   */
  columns?: [] | [Dimension];
  /**
   * @minItems 1
   * @maxItems 6
   */
  metrics:
    | [Metric]
    | [Metric, Metric]
    | [Metric, Metric, Metric]
    | [Metric, Metric, Metric, Metric]
    | [Metric, Metric, Metric, Metric, Metric]
    | [Metric, Metric, Metric, Metric, Metric, Metric];
  sort?: Sort;
  limit?: Limit;
  filters?: Filter;
}
/**
 * One dimension on the axis, an optional one for series.
 */
export interface ChartReport {
  /**
   * Format version of the definition (RFC-5).
   */
  schema_version: number;
  title: string;
  view: "chart";
  chart: "line" | "bar" | "stacked_bar";
  /**
   * @minItems 1
   * @maxItems 1
   */
  rows: [Dimension];
  /**
   * @minItems 0
   * @maxItems 1
   */
  columns?: [] | [Dimension];
  /**
   * @minItems 1
   * @maxItems 6
   */
  metrics:
    | [Metric]
    | [Metric, Metric]
    | [Metric, Metric, Metric]
    | [Metric, Metric, Metric, Metric]
    | [Metric, Metric, Metric, Metric, Metric]
    | [Metric, Metric, Metric, Metric, Metric, Metric];
  sort?: Sort;
  limit?: Limit;
  filters?: Filter;
}
/**
 * One number.
 */
export interface KpiReport {
  /**
   * Format version of the definition (RFC-5).
   */
  schema_version: number;
  title: string;
  view: "kpi";
  /**
   * @minItems 1
   * @maxItems 1
   */
  metrics: [Metric];
  filters?: Filter;
}
/**
 * Photo feed of the filtered visits (RFC-5 «Фотоотчёт»).
 */
export interface PhotosReport {
  /**
   * Format version of the definition (RFC-5).
   */
  schema_version: number;
  title: string;
  view: "photos";
  filters?: Filter;
}
/**
 * Answers of visits, a row per answer (per answer × SKU in a per-SKU block); fixed columns, newest first, pages of 500, a period of up to 93 days (RFC-5 «Стандартные отчёты», ADR-0087).
 */
export interface AnswersReport {
  /**
   * Format version of the definition (RFC-5).
   */
  schema_version: number;
  title: string;
  view: "answers";
  filters?: Filter;
}
/**
 * Standard report of contracts/report-templates/ (RFC-5 «Стандартные отчёты»); views with `{{param}}` placeholders.
 */
export interface ReportTemplate {
  key: Key;
  title: string;
  /**
   * Position in the list of reports.
   */
  order: number;
  /**
   * Shown to the client observer (RFC-5 «Для кого»); admins and supervisors see every report.
   */
  visible_to_client: boolean;
  /**
   * Without a binding the report is not configured.
   */
  required_params?: TemplateParam[];
  /**
   * Without a binding the dimensions, metrics, filters and sorts using it are left out.
   */
  optional_params?: TemplateParam[];
  /**
   * The first is the main one (table, pivot, photos or answers; exported to Excel); the others are shown with it.
   *
   * @minItems 1
   * @maxItems 3
   */
  views:
    | [ReportDefinition]
    | [ReportDefinition, ReportDefinition]
    | [ReportDefinition, ReportDefinition, ReportDefinition];
}

/** The report definition JSON Schema, verbatim. */
export const reportDefinitionJsonSchema = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://sfa.octomatica.io/contracts/report-definition.schema.json",
  "title": "ReportContract",
  "description": "Report definition (RFC-5 «ReportDefinition», ADR-0063) or a standard report template; code checks each against its own $defs entry.",
  "anyOf": [
    {
      "$ref": "#/$defs/ReportDefinition"
    },
    {
      "$ref": "#/$defs/ReportTemplate"
    }
  ],
  "$defs": {
    "ReportDefinition": {
      "description": "One report: what to show, how to group, which filters (RFC-5 «ReportDefinition», ADR-0063).",
      "anyOf": [
        {
          "$ref": "#/$defs/TableReport"
        },
        {
          "$ref": "#/$defs/PivotReport"
        },
        {
          "$ref": "#/$defs/ChartReport"
        },
        {
          "$ref": "#/$defs/KpiReport"
        },
        {
          "$ref": "#/$defs/PhotosReport"
        },
        {
          "$ref": "#/$defs/AnswersReport"
        }
      ]
    },
    "TableReport": {
      "description": "Rows grouped by up to 3 dimensions, one line per group, with up to 6 metrics.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "schema_version",
        "title",
        "view",
        "rows"
      ],
      "properties": {
        "schema_version": {
          "description": "Format version of the definition (RFC-5).",
          "type": "integer",
          "minimum": 1
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "view": {
          "const": "table"
        },
        "rows": {
          "type": "array",
          "minItems": 1,
          "maxItems": 3,
          "items": {
            "$ref": "#/$defs/Dimension"
          }
        },
        "metrics": {
          "type": "array",
          "minItems": 0,
          "maxItems": 6,
          "items": {
            "$ref": "#/$defs/Metric"
          }
        },
        "sort": {
          "$ref": "#/$defs/Sort"
        },
        "limit": {
          "$ref": "#/$defs/Limit"
        },
        "filters": {
          "$ref": "#/$defs/Filter"
        }
      }
    },
    "PivotReport": {
      "description": "Up to 3 dimensions in rows and 1 in columns, metrics in the cells; computed on the server.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "schema_version",
        "title",
        "view",
        "rows",
        "metrics"
      ],
      "properties": {
        "schema_version": {
          "description": "Format version of the definition (RFC-5).",
          "type": "integer",
          "minimum": 1
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "view": {
          "const": "pivot"
        },
        "rows": {
          "type": "array",
          "minItems": 1,
          "maxItems": 3,
          "items": {
            "$ref": "#/$defs/Dimension"
          }
        },
        "columns": {
          "type": "array",
          "minItems": 0,
          "maxItems": 1,
          "items": {
            "$ref": "#/$defs/Dimension"
          }
        },
        "metrics": {
          "type": "array",
          "minItems": 1,
          "maxItems": 6,
          "items": {
            "$ref": "#/$defs/Metric"
          }
        },
        "sort": {
          "$ref": "#/$defs/Sort"
        },
        "limit": {
          "$ref": "#/$defs/Limit"
        },
        "filters": {
          "$ref": "#/$defs/Filter"
        }
      }
    },
    "ChartReport": {
      "description": "One dimension on the axis, an optional one for series.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "schema_version",
        "title",
        "view",
        "chart",
        "rows",
        "metrics"
      ],
      "properties": {
        "schema_version": {
          "description": "Format version of the definition (RFC-5).",
          "type": "integer",
          "minimum": 1
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "view": {
          "const": "chart"
        },
        "chart": {
          "enum": [
            "line",
            "bar",
            "stacked_bar"
          ]
        },
        "rows": {
          "type": "array",
          "minItems": 1,
          "maxItems": 1,
          "items": {
            "$ref": "#/$defs/Dimension"
          }
        },
        "columns": {
          "type": "array",
          "minItems": 0,
          "maxItems": 1,
          "items": {
            "$ref": "#/$defs/Dimension"
          }
        },
        "metrics": {
          "type": "array",
          "minItems": 1,
          "maxItems": 6,
          "items": {
            "$ref": "#/$defs/Metric"
          }
        },
        "sort": {
          "$ref": "#/$defs/Sort"
        },
        "limit": {
          "$ref": "#/$defs/Limit"
        },
        "filters": {
          "$ref": "#/$defs/Filter"
        }
      }
    },
    "KpiReport": {
      "description": "One number.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "schema_version",
        "title",
        "view",
        "metrics"
      ],
      "properties": {
        "schema_version": {
          "description": "Format version of the definition (RFC-5).",
          "type": "integer",
          "minimum": 1
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "view": {
          "const": "kpi"
        },
        "metrics": {
          "type": "array",
          "minItems": 1,
          "maxItems": 1,
          "items": {
            "$ref": "#/$defs/Metric"
          }
        },
        "filters": {
          "$ref": "#/$defs/Filter"
        }
      }
    },
    "PhotosReport": {
      "description": "Photo feed of the filtered visits (RFC-5 «Фотоотчёт»).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "schema_version",
        "title",
        "view"
      ],
      "properties": {
        "schema_version": {
          "description": "Format version of the definition (RFC-5).",
          "type": "integer",
          "minimum": 1
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "view": {
          "const": "photos"
        },
        "filters": {
          "$ref": "#/$defs/Filter"
        }
      }
    },
    "AnswersReport": {
      "description": "Answers of visits, a row per answer (per answer × SKU in a per-SKU block); fixed columns, newest first, pages of 500, a period of up to 93 days (RFC-5 «Стандартные отчёты», ADR-0087).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "schema_version",
        "title",
        "view"
      ],
      "properties": {
        "schema_version": {
          "description": "Format version of the definition (RFC-5).",
          "type": "integer",
          "minimum": 1
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "view": {
          "const": "answers"
        },
        "filters": {
          "$ref": "#/$defs/Filter"
        }
      }
    },
    "FieldId": {
      "description": "Catalog field (RFC-5 «Семантический слой»): `sys.<name>`, `attr.outlet.<key>`, `attr.product.<key>`, `q.<question_key>`. In report templates a key may be a parameter `{{name}}`.",
      "type": "string",
      "maxLength": 200,
      "pattern": "^(sys\\.[a-z][a-z0-9_]*|q\\.([a-z][a-z0-9_]*|\\{\\{[a-z][a-z0-9_]*\\}\\})|attr\\.(outlet|product)\\..+)$"
    },
    "Label": {
      "type": "string",
      "minLength": 1,
      "maxLength": 120
    },
    "Dimension": {
      "anyOf": [
        {
          "$ref": "#/$defs/FieldId"
        },
        {
          "$ref": "#/$defs/DimensionRef"
        }
      ]
    },
    "DimensionRef": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "field"
      ],
      "properties": {
        "field": {
          "$ref": "#/$defs/FieldId"
        },
        "grain": {
          "description": "Granularity of a date dimension.",
          "enum": [
            "day",
            "week",
            "month"
          ]
        },
        "label": {
          "$ref": "#/$defs/Label"
        }
      }
    },
    "Agg": {
      "description": "Aggregate; which ones fit which field — REPORT_AGGS in @sfa/config.",
      "enum": [
        "count",
        "share_true",
        "share_false",
        "share",
        "share_visits",
        "sum",
        "avg",
        "min",
        "max",
        "median",
        "deviation_pct"
      ]
    },
    "Metric": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "field"
      ],
      "properties": {
        "field": {
          "$ref": "#/$defs/FieldId"
        },
        "agg": {
          "description": "Required for questions; a system metric (`sys.visits`) is already a number and has none.",
          "$ref": "#/$defs/Agg"
        },
        "baseline": {
          "description": "`deviation_pct` only: SKU attribute to compare each answer with, in percent (answer / baseline - 1, averaged).",
          "type": "string",
          "maxLength": 200,
          "pattern": "^attr\\.product\\..+$"
        },
        "label": {
          "$ref": "#/$defs/Label"
        }
      }
    },
    "Sort": {
      "type": "array",
      "maxItems": 4,
      "items": {
        "anyOf": [
          {
            "$ref": "#/$defs/SortByMetric"
          },
          {
            "$ref": "#/$defs/SortByField"
          }
        ]
      }
    },
    "SortByMetric": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "metric",
        "dir"
      ],
      "properties": {
        "metric": {
          "description": "Index in `metrics`.",
          "type": "integer",
          "minimum": 0,
          "maximum": 5
        },
        "dir": {
          "$ref": "#/$defs/Dir"
        }
      }
    },
    "SortByField": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "field",
        "dir"
      ],
      "properties": {
        "field": {
          "$ref": "#/$defs/FieldId"
        },
        "dir": {
          "$ref": "#/$defs/Dir"
        }
      }
    },
    "Dir": {
      "enum": [
        "asc",
        "desc"
      ]
    },
    "Limit": {
      "description": "Rows on screen; an Excel export has its own limit (RFC-5).",
      "type": "integer",
      "minimum": 1,
      "maximum": 10000
    },
    "Filter": {
      "anyOf": [
        {
          "$ref": "#/$defs/FilterCompare"
        },
        {
          "$ref": "#/$defs/FilterAll"
        },
        {
          "$ref": "#/$defs/FilterAny"
        },
        {
          "$ref": "#/$defs/FilterNot"
        }
      ]
    },
    "FilterOp": {
      "description": "Operators of RFC-5 plus `active_on`: a `daterange` answer whose period contains the date (ADR-0063).",
      "enum": [
        "eq",
        "neq",
        "in",
        "nin",
        "gt",
        "gte",
        "lt",
        "lte",
        "between",
        "active_on"
      ]
    },
    "FilterCompare": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "field",
        "op",
        "value"
      ],
      "properties": {
        "field": {
          "$ref": "#/$defs/FieldId"
        },
        "op": {
          "$ref": "#/$defs/FilterOp"
        },
        "value": {
          "$ref": "#/$defs/FilterValue"
        }
      }
    },
    "FilterAll": {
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
            "$ref": "#/$defs/Filter"
          }
        }
      }
    },
    "FilterAny": {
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
            "$ref": "#/$defs/Filter"
          }
        }
      }
    },
    "FilterNot": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "not"
      ],
      "properties": {
        "not": {
          "$ref": "#/$defs/Filter"
        }
      }
    },
    "Scalar": {
      "anyOf": [
        {
          "type": "string",
          "maxLength": 500
        },
        {
          "type": "number"
        },
        {
          "type": "boolean"
        }
      ]
    },
    "FilterValue": {
      "anyOf": [
        {
          "$ref": "#/$defs/Scalar"
        },
        {
          "type": "array",
          "minItems": 1,
          "maxItems": 1000,
          "items": {
            "$ref": "#/$defs/Scalar"
          }
        },
        {
          "$ref": "#/$defs/RelativeDate"
        },
        {
          "$ref": "#/$defs/Range"
        }
      ]
    },
    "RelativeDate": {
      "description": "Period relative to the day the report runs, in the project time zone.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "relative"
      ],
      "properties": {
        "relative": {
          "enum": [
            "today",
            "last_7_days",
            "last_30_days",
            "this_month",
            "prev_month"
          ]
        }
      }
    },
    "Range": {
      "description": "Bounds of `between`, both inclusive; a relative bound takes its first (`from`) or last (`to`) day.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "from",
        "to"
      ],
      "properties": {
        "from": {
          "anyOf": [
            {
              "$ref": "#/$defs/Scalar"
            },
            {
              "$ref": "#/$defs/RelativeDate"
            }
          ]
        },
        "to": {
          "anyOf": [
            {
              "$ref": "#/$defs/Scalar"
            },
            {
              "$ref": "#/$defs/RelativeDate"
            }
          ]
        }
      }
    },
    "Key": {
      "description": "Stable snake_case key.",
      "type": "string",
      "pattern": "^[a-z][a-z0-9_]*$",
      "maxLength": 64
    },
    "TemplateParam": {
      "description": "Question or attribute a project binds in its settings (ADR-0061 p. 4, ADR-0063).",
      "enum": [
        "availability",
        "price",
        "rrp",
        "promo"
      ]
    },
    "ReportTemplate": {
      "description": "Standard report of contracts/report-templates/ (RFC-5 «Стандартные отчёты»); views with `{{param}}` placeholders.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "key",
        "title",
        "order",
        "visible_to_client",
        "views"
      ],
      "properties": {
        "key": {
          "$ref": "#/$defs/Key"
        },
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "order": {
          "description": "Position in the list of reports.",
          "type": "integer",
          "minimum": 1
        },
        "visible_to_client": {
          "description": "Shown to the client observer (RFC-5 «Для кого»); admins and supervisors see every report.",
          "type": "boolean"
        },
        "required_params": {
          "description": "Without a binding the report is not configured.",
          "type": "array",
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/TemplateParam"
          }
        },
        "optional_params": {
          "description": "Without a binding the dimensions, metrics, filters and sorts using it are left out.",
          "type": "array",
          "uniqueItems": true,
          "items": {
            "$ref": "#/$defs/TemplateParam"
          }
        },
        "views": {
          "description": "The first is the main one (table, pivot, photos or answers; exported to Excel); the others are shown with it.",
          "type": "array",
          "minItems": 1,
          "maxItems": 3,
          "items": {
            "$ref": "#/$defs/ReportDefinition"
          }
        }
      }
    }
  }
};
