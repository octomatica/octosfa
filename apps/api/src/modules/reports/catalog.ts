// The field catalog of a project (RFC-5 «Семантический слой», ADR-0065 п. 1): system fields, the
// fields and attributes of outlets and SKU, the questions of every published config version. The
// compiler checks a definition against it; the admin app shows it. Labels of system fields and
// standard attributes are in the language of the request (ADR-0094 п. 8).
import {
  parseVisitConfig,
  type Question,
  REPORT_AGGS,
  REPORT_SYSTEM_FIELDS,
  type ReportAgg,
  type ReportSystemField,
  reportFieldLabel,
  STANDARD_OUTLET_ATTRIBUTES,
  STANDARD_PRODUCT_ATTRIBUTES,
} from "@sfa/config";
import { currentLocale, messages } from "../../i18n/index.ts";

export type QuestionType = Question["type"];

/** What a value of a field is; for metrics, what the number means. */
export type FieldType =
  | QuestionType
  | "date"
  | "user"
  | "outlet"
  | "product"
  | "visit_status"
  | "cancel_reason"
  | "question"
  | "order"
  | "integer"
  | "percent"
  | "seconds"
  | "datetime";

export interface CatalogField {
  /** `sys.date`, `attr.outlet.chain`, `q.on_shelf`. */
  id: string;
  label: string;
  type: FieldType;
  /** Can group and filter. */
  dimension: boolean;
  /** Can be a metric: a system metric without `agg`, a question with one of `aggs`. */
  metric: boolean;
  /** Aggregates of a question field (`REPORT_AGGS` of its type); empty otherwise. */
  aggs: readonly ReportAgg[];
  /** A question of a `per_product` block. */
  perProduct: boolean;
  /** A deactivated attribute, a question missing from the current version. */
  archived: boolean;
  /** Options of a `select` / `multiselect` question by key. */
  options?: Record<string, string> | undefined;
}

export interface ProjectCatalog {
  fields: ReadonlyMap<string, CatalogField>;
  /** ISO 4217 code of money answers of the latest published version (Г11); none published — undefined. */
  currency: string | undefined;
}

/** Type of each system field. */
export const SYSTEM_FIELD_TYPES: Record<ReportSystemField, FieldType> = {
  "sys.date": "date",
  "sys.user": "user",
  "sys.supervisor": "user",
  "sys.outlet": "outlet",
  "sys.product": "product",
  "sys.planned": "boolean",
  "sys.visit_status": "visit_status",
  "sys.cancel_reason": "cancel_reason",
  "sys.question": "question",
  "sys.visits": "integer",
  "sys.planned_visits": "integer",
  "sys.plan_done_visits": "integer",
  "sys.plan_missed_visits": "integer",
  "sys.plan_completion": "percent",
  "sys.cancelled_visits": "integer",
  "sys.corrected_visits": "integer",
  "sys.avg_duration": "seconds",
  "sys.out_of_geofence_share": "percent",
  "sys.first_visit_at": "datetime",
  "sys.last_visit_at": "datetime",
  "sys.last_sync_at": "datetime",
  "sys.photos": "integer",
  "sys.tasks": "integer",
  "sys.tasks_done": "integer",
  "sys.tasks_overdue": "integer",
  "sys.tasks_cancelled": "integer",
  "sys.task_completion": "percent",
  "sys.order": "order",
  "sys.orders": "integer",
  "sys.order_sum": "money",
  "sys.order_lines": "integer",
  "sys.order_quantity": "integer",
  "sys.order_line_sum": "money",
};

/** Question types that can be a dimension (RFC-5: numbers, text and photos cannot). */
export const DIMENSION_QUESTION_TYPES: ReadonlySet<QuestionType> = new Set([
  "boolean",
  "select",
  "multiselect",
  "date",
  "daterange",
]);

/** An extra attribute of outlets or SKU of the project (`catalog`). */
export interface AttributeEntry {
  key: string;
  name: string;
  active: boolean;
}

/** The question part of a catalog: rebuilt only when a new version is published. */
export interface QuestionPart {
  fields: CatalogField[];
  currency: string | undefined;
}

/**
 * Questions of the published documents, oldest version first: the label, type and «per SKU» of
 * the latest version that has the key; a key missing from the latest version is archived.
 * A document that does not parse is skipped (it was checked at publication).
 */
export function questionPart(documents: readonly unknown[]): QuestionPart {
  const seen = new Map<string, { field: CatalogField; version: number }>();
  let currency: string | undefined;
  let latest = -1;
  documents.forEach((document, version) => {
    const parsed = parseVisitConfig(document);
    if (!parsed.ok) return;
    latest = version;
    currency = parsed.config.currency;
    for (const template of parsed.config.templates) {
      for (const block of template.blocks) {
        for (const q of block.questions) {
          const before = seen.get(q.key);
          const options =
            q.type === "select" || q.type === "multiselect"
              ? {
                  ...(before?.field.options ?? {}),
                  ...Object.fromEntries(q.options.map((o) => [o.key, o.label])),
                }
              : undefined;
          // Templates of one version keep the first occurrence; a later version replaces it.
          if (before !== undefined && before.version === version) continue;
          seen.set(q.key, {
            version,
            field: {
              id: `q.${q.key}`,
              label: q.label,
              type: q.type,
              dimension: DIMENSION_QUESTION_TYPES.has(q.type),
              metric: true,
              aggs: REPORT_AGGS[q.type],
              perProduct: block.repeat.mode === "per_product",
              archived: false,
              options,
            },
          });
        }
      }
    }
  });
  const fields = [...seen.values()].map(({ field, version }) => ({
    ...field,
    archived: version < latest,
  }));
  return { fields, currency };
}

function attributeFields(
  entity: "outlet" | "product",
  standard: readonly string[],
  extra: readonly AttributeEntry[],
): CatalogField[] {
  const field = (key: string, label: string, archived: boolean): CatalogField => ({
    id: `attr.${entity}.${key}`,
    label,
    type: "text",
    dimension: true,
    metric: false,
    aggs: [],
    perProduct: false,
    archived,
  });
  return [
    ...standard.map((key) => field(key, messages().reportTexts.attributes[key] ?? key, false)),
    ...extra.filter((a) => !standard.includes(a.key)).map((a) => field(a.key, a.name, !a.active)),
  ];
}

const systemFields = (): CatalogField[] =>
  Object.entries(REPORT_SYSTEM_FIELDS).map(([id, f]) => ({
    id,
    label: reportFieldLabel(id as ReportSystemField, currentLocale()),
    type: SYSTEM_FIELD_TYPES[id as ReportSystemField],
    dimension: f.kind === "dimension",
    metric: f.kind === "metric",
    aggs: [],
    perProduct: false,
    archived: false,
  }));

/** The catalog of a project from its questions and attributes. */
export function projectCatalog(
  questions: QuestionPart,
  attributes: { outlet: readonly AttributeEntry[]; product: readonly AttributeEntry[] },
): ProjectCatalog {
  // `sys.question` names a question by key: its labels are those of the questions (ADR-0087 п. 2).
  const labels = Object.fromEntries(
    questions.fields.map((f) => [f.id.slice("q.".length), f.label]),
  );
  const system = systemFields().map((f) =>
    f.id === "sys.question" ? { ...f, options: labels } : f,
  );
  const fields = [
    ...system,
    ...attributeFields("outlet", STANDARD_OUTLET_ATTRIBUTES, attributes.outlet),
    ...attributeFields("product", STANDARD_PRODUCT_ATTRIBUTES, attributes.product),
    ...questions.fields,
  ];
  return { fields: new Map(fields.map((f) => [f.id, f])), currency: questions.currency };
}
