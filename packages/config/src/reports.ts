import { z } from "zod";
import {
  type Dimension,
  type Filter,
  type Metric,
  type ReportDefinition,
  type ReportTemplate,
  reportDefinitionJsonSchema,
  type SortByField,
  type SortByMetric,
  type TemplateParam,
} from "./generated/report-definition.ts";
import { reportTemplatesJson } from "./generated/report-templates.ts";
import type { Question } from "./generated/visit-config.ts";
import { type Issue, readable } from "./visit-config.ts";

// Report definitions and standard report templates (RFC-5 «ReportDefinition», «Стандартные
// отчёты»; ADR-0063). Zod schemas are built from contracts/report-definition.schema.json itself.
// Which fields exist in a project and whether an aggregate fits them is checked by the server's
// catalog (task 5.4); here — the shape, the limits and the template parameters.

const definition = (name: keyof typeof reportDefinitionJsonSchema.$defs) =>
  z.fromJSONSchema({
    $ref: `#/$defs/${name}`,
    $defs: reportDefinitionJsonSchema.$defs,
  } as unknown as z.core.JSONSchema.JSONSchema);

export const reportDefinitionSchema = definition("ReportDefinition") as z.ZodType<ReportDefinition>;
export const reportTemplateSchema = definition("ReportTemplate") as z.ZodType<ReportTemplate>;

/** Highest `schema_version` of a definition this package understands. */
export const MAX_REPORT_SCHEMA_VERSION = 1;

/** Rows of the report «Answers» per page (ADR-0087 п. 5). */
export const ANSWERS_PAGE_SIZE = 500;
/** The longest period of the report «Answers», days (RFC-5 «Генерация SQL, права и лимиты»). */
export const ANSWERS_MAX_DAYS = 93;

export type ReportAgg = NonNullable<Metric["agg"]>;

/**
 * What a template parameter is bound to in the project settings (ADR-0061 p. 4): a question of
 * the given type, inside a `per_product` block or not, or a SKU attribute.
 */
export const REPORT_PARAMS = {
  availability: { kind: "question", type: "boolean", per_product: true },
  price: { kind: "question", type: "money", per_product: true },
  rrp: { kind: "product_attribute" },
  promo: { kind: "question", type: "daterange", per_product: false },
} as const satisfies Record<TemplateParam, unknown>;

export const REPORT_TEMPLATE_PARAMS = Object.keys(REPORT_PARAMS) as TemplateParam[];

/** Aggregates of a question field by question type (RFC-5 «Семантический слой»). */
export const REPORT_AGGS = {
  boolean: ["count", "share_true", "share_false"],
  number: ["count", "sum", "avg", "min", "max", "median", "deviation_pct"],
  money: ["count", "sum", "avg", "min", "max", "median", "deviation_pct"],
  select: ["count", "share"],
  multiselect: ["count", "share"],
  date: ["count"],
  daterange: ["count"],
  text: ["count"],
  photo: ["count", "share_visits"],
} as const satisfies Record<Question["type"], readonly ReportAgg[]>;

type SystemField = { kind: "dimension" | "metric"; label: string };

/**
 * System fields, the same in every project (RFC-5 «Семантический слой», ADR-0063 p. 2). `sys.date`
 * is the day of the fact: of the visit, of the planned visit, the day a task was set, the day an
 * order was accepted; `sys.question` — the key of the question of an answer or photo (ADR-0087
 * п. 2); `sys.order` — the number of an order (ADR-0140 п. 5).
 */
export const REPORT_SYSTEM_FIELDS = {
  "sys.date": { kind: "dimension", label: "Date" },
  "sys.user": { kind: "dimension", label: "Staff" },
  "sys.supervisor": { kind: "dimension", label: "Supervisor" },
  "sys.outlet": { kind: "dimension", label: "Outlet" },
  "sys.product": { kind: "dimension", label: "SKU" },
  "sys.planned": { kind: "dimension", label: "Planned" },
  "sys.visit_status": { kind: "dimension", label: "Visit status" },
  "sys.cancel_reason": { kind: "dimension", label: "Cancellation reason" },
  "sys.question": { kind: "dimension", label: "Question" },
  "sys.visits": { kind: "metric", label: "Visits" },
  "sys.planned_visits": { kind: "metric", label: "Plan" },
  "sys.plan_done_visits": { kind: "metric", label: "Done" },
  "sys.plan_missed_visits": { kind: "metric", label: "Missed" },
  "sys.plan_completion": { kind: "metric", label: "Plan completion, %" },
  "sys.cancelled_visits": { kind: "metric", label: "Cancelled" },
  "sys.corrected_visits": { kind: "metric", label: "Corrected" },
  "sys.avg_duration": { kind: "metric", label: "Average duration" },
  "sys.out_of_geofence_share": { kind: "metric", label: "Out of geofence, %" },
  "sys.first_visit_at": { kind: "metric", label: "First visit" },
  "sys.last_visit_at": { kind: "metric", label: "Last visit" },
  "sys.last_sync_at": { kind: "metric", label: "Last sync" },
  "sys.photos": { kind: "metric", label: "Photos" },
  "sys.tasks": { kind: "metric", label: "Tasks" },
  "sys.tasks_done": { kind: "metric", label: "Done" },
  "sys.tasks_overdue": { kind: "metric", label: "Overdue" },
  "sys.tasks_cancelled": { kind: "metric", label: "Cancelled" },
  "sys.task_completion": { kind: "metric", label: "Tasks done, %" },
  "sys.order": { kind: "dimension", label: "Order No." },
  "sys.orders": { kind: "metric", label: "Orders" },
  "sys.order_sum": { kind: "metric", label: "Order sum" },
  "sys.order_lines": { kind: "metric", label: "Order lines" },
  "sys.order_quantity": { kind: "metric", label: "Quantity" },
  "sys.order_line_sum": { kind: "metric", label: "Line sum" },
} as const satisfies Record<`sys.${string}`, SystemField>;

export type ReportSystemField = keyof typeof REPORT_SYSTEM_FIELDS;

const PLACEHOLDER = /\{\{([a-z][a-z0-9_]*)\}\}/g;

/** Template parameters a value uses, without repeats, in order of appearance. */
export function placeholders(value: unknown): string[] {
  return [...new Set([...JSON.stringify(value).matchAll(PLACEHOLDER)].map((m) => m[1] ?? ""))];
}

export type ReportParseResult<T> = { ok: true; value: T } | { ok: false; issues: Issue[] };

function parse<T>(schema: z.ZodType<T>, document: unknown): ReportParseResult<T> {
  const result = schema.safeParse(document);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, issues: result.error.issues.flatMap((issue) => readable(issue, "")) };
}

/**
 * Checks a stored or submitted definition: the schema and its limits, a known `schema_version`,
 * no template parameters (they live only in `contracts/report-templates/`), `sort` by an existing
 * metric and `baseline` only with `deviation_pct`.
 */
export function parseReportDefinition(document: unknown): ReportParseResult<ReportDefinition> {
  const result = parse(reportDefinitionSchema, document);
  if (!result.ok) return result;
  const issues = definitionIssues(result.value, "");
  for (const name of placeholders(result.value)) {
    issues.push({ path: "", message: `Template parameter {{${name}}} outside a template` });
  }
  return issues.length === 0 ? result : { ok: false, issues };
}

const joinPath = (...parts: string[]) => parts.filter((p) => p !== "").join(".");

function definitionIssues(view: ReportDefinition, prefix: string): Issue[] {
  const at = (path: string) => joinPath(prefix, path);
  const issues: Issue[] = [];
  if (view.schema_version > MAX_REPORT_SCHEMA_VERSION) {
    issues.push({
      path: at("schema_version"),
      message: `Unsupported schema_version: at most ${MAX_REPORT_SCHEMA_VERSION}`,
    });
  }
  const metrics: Metric[] = "metrics" in view ? (view.metrics ?? []) : [];
  metrics.forEach((m, i) => {
    if ((m.baseline !== undefined) !== (m.agg === "deviation_pct")) {
      issues.push({
        path: at(`metrics.${i}.baseline`),
        message: "baseline goes with agg deviation_pct and only with it",
      });
    }
  });
  const sort = "sort" in view ? (view.sort ?? []) : [];
  sort.forEach((s, i) => {
    if ("metric" in s && s.metric >= metrics.length) {
      issues.push({ path: at(`sort.${i}.metric`), message: `No metric ${s.metric}` });
    }
  });
  return issues;
}

/**
 * Checks a standard report template: the schema, every view as a definition, and parameters —
 * each placeholder is declared, each declared parameter is used, none is both required and optional,
 * and the views stay valid without the optional ones.
 */
export function parseReportTemplate(document: unknown): ReportParseResult<ReportTemplate> {
  const result = parse(reportTemplateSchema, document);
  if (!result.ok) return result;
  const template = result.value;
  const issues = template.views.flatMap((view, i) => definitionIssues(view, `views.${i}`));
  const required: string[] = template.required_params ?? [];
  const optional: string[] = template.optional_params ?? [];
  const used = placeholders(template.views);
  for (const name of used) {
    if (!required.includes(name) && !optional.includes(name)) {
      issues.push({ path: "views", message: `Parameter {{${name}}} is not declared` });
    }
  }
  for (const [key, names] of [
    ["required_params", required],
    ["optional_params", optional],
  ] as const) {
    names.forEach((name, i) => {
      if (!used.includes(name)) {
        issues.push({ path: `${key}.${i}`, message: `Parameter ${name} is not used` });
      }
    });
  }
  optional.forEach((name, i) => {
    if (required.includes(name)) {
      issues.push({ path: `optional_params.${i}`, message: `Parameter ${name} is also required` });
    }
  });
  if (issues.length === 0) {
    const bindings = Object.fromEntries(required.map((p) => [p, "x"]));
    const trial = instantiateReportTemplate(template, bindings);
    if (!trial.ok) {
      const message = "Not a valid definition without the optional parameters";
      issues.push(...trial.issues.map((s) => ({ ...s, message: `${message}: ${s.message}` })));
    }
  }
  return issues.length === 0 ? result : { ok: false, issues };
}

/** Templates parsed and sorted by `order`; an invalid one throws. */
export function sortedTemplates(documents: readonly unknown[]): ReportTemplate[] {
  return documents
    .map((document) => {
      const parsed = parseReportTemplate(document);
      if (!parsed.ok) throw new Error(`Invalid report template: ${JSON.stringify(parsed.issues)}`);
      return parsed.value;
    })
    .sort((a, b) => a.order - b.order);
}

let standard: readonly ReportTemplate[] | undefined;

/**
 * The standard report templates of contracts/report-templates/ (ADR-0066 п. 1), by `order`. Each
 * passes {@link parseReportTemplate}; one that does not is a bug of the repository and throws.
 */
export function standardReportTemplates(): readonly ReportTemplate[] {
  standard ??= sortedTemplates(reportTemplatesJson);
  return standard;
}

/** Keys the project bound to template parameters; `null` or absent — not bound. */
export type ReportBindings = Partial<Record<TemplateParam, string | null>>;

export type InstantiateResult =
  | { ok: true; views: ReportDefinition[] }
  | { ok: false; missing: TemplateParam[]; issues: Issue[] };

/**
 * Definitions of a standard report for a project (ADR-0063 p. 5): bound parameters are replaced
 * by their keys, parts using an unbound optional parameter are left out. A required parameter
 * without a binding — `missing` (the report says «choose the question in the settings»); a key
 * that does not fit a field id — `issues`. The template must pass {@link parseReportTemplate}.
 */
export function instantiateReportTemplate(
  template: ReportTemplate,
  bindings: ReportBindings,
): InstantiateResult {
  const bound = (p: TemplateParam) => {
    const key = bindings[p];
    return key !== undefined && key !== null && key !== "";
  };
  const missing = (template.required_params ?? []).filter((p) => !bound(p));
  if (missing.length > 0) return { ok: false, missing, issues: [] };
  const unbound = (template.optional_params ?? []).filter((p) => !bound(p));
  const views = template.views.map((view) => substitute(withoutParams(view, unbound), bindings));
  const issues: Issue[] = [];
  const parsed: ReportDefinition[] = [];
  views.forEach((view, i) => {
    const result = parseReportDefinition(view);
    if (result.ok) parsed.push(result.value);
    else issues.push(...result.issues.map((s) => ({ ...s, path: joinPath(`views.${i}`, s.path) })));
  });
  return issues.length === 0 ? { ok: true, views: parsed } : { ok: false, missing: [], issues };
}

function substitute(value: unknown, bindings: ReportBindings): unknown {
  if (typeof value === "string") {
    return value.replace(PLACEHOLDER, (all, name: TemplateParam) => bindings[name] ?? all);
  }
  if (Array.isArray(value)) return value.map((v) => substitute(v, bindings));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v, bindings)]));
  }
  return value;
}

/** The view without the dimensions, metrics, filter conditions and sorts that use `params`. */
function withoutParams(view: ReportDefinition, params: readonly TemplateParam[]): unknown {
  if (params.length === 0) return view;
  const uses = (v: unknown) => placeholders(v).some((p) => (params as string[]).includes(p));
  const out: Record<string, unknown> = { ...view };
  for (const key of ["rows", "columns"] as const) {
    const dims = out[key] as Dimension[] | undefined;
    if (dims !== undefined) out[key] = dims.filter((d) => !uses(d));
  }
  const metrics = (out.metrics ?? []) as Metric[];
  const kept = metrics.map((m, i) => [m, i] as const).filter(([m]) => !uses(m));
  if (out.metrics !== undefined) out.metrics = kept.map(([m]) => m);
  const index = new Map(kept.map(([, old], now) => [old, now]));
  const sort = out.sort as (SortByMetric | SortByField)[] | undefined;
  if (sort !== undefined) {
    out.sort = sort.flatMap<SortByMetric | SortByField>((s) => {
      if ("metric" in s) {
        const now = index.get(s.metric);
        return now === undefined ? [] : [{ ...s, metric: now }];
      }
      return uses(s) ? [] : [s];
    });
  }
  if (out.filters !== undefined) {
    const filters = pruned(out.filters as Filter, uses);
    if (filters === undefined) delete out.filters;
    else out.filters = filters;
  }
  return out;
}

function pruned(filter: Filter, uses: (v: unknown) => boolean): Filter | undefined {
  if ("all" in filter || "any" in filter) {
    const group = "all" in filter ? filter.all : filter.any;
    const kept = group.flatMap((f) => pruned(f, uses) ?? []);
    if (kept.length === 0) return undefined;
    return ("all" in filter ? { all: kept } : { any: kept }) as Filter;
  }
  if ("not" in filter) {
    const inner = pruned(filter.not, uses);
    return inner === undefined ? undefined : { not: inner };
  }
  return uses(filter) ? undefined : filter;
}
