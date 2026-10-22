// Standard reports of a project (task 5.5, ADR-0066): the templates of contracts/report-templates
// instantiated with the questions and the SKU attribute the project chose in the settings
// «Reports» (ADR-0061 п. 4); a single fitting question is chosen automatically.
import {
  instantiateReportTemplate,
  REPORT_PARAMS,
  REPORT_TEMPLATE_PARAMS,
  type ReportTemplate,
  reportPlaceholders,
  STANDARD_PRODUCT_ATTRIBUTES,
  type TemplateParam,
} from "@sfa/config";
import type { ProjectCatalog } from "./catalog.ts";

/** Parameter → chosen key; `null` — cleared by the Project admin; absent — never chosen. */
export type ReportParams = Partial<Record<TemplateParam, string | null>>;

/** A change of the parameters: a field left out (or `undefined`) keeps its value. */
export type ReportParamsChange = { [K in TemplateParam]?: string | null | undefined };

export interface ParamCandidate {
  /** Question key or SKU attribute key. */
  key: string;
  label: string;
}

const QUESTION = "q.";
const PRODUCT_ATTRIBUTE = "attr.product.";

/**
 * What `param` can be bound to (В4): questions of its type, inside a `per_product` block or not,
 * of the current config version; for `rrp` — the project's own SKU attributes that are active.
 */
export function candidates(catalog: ProjectCatalog, param: TemplateParam): ParamCandidate[] {
  const spec = REPORT_PARAMS[param];
  const out: ParamCandidate[] = [];
  for (const f of catalog.fields.values()) {
    if (f.archived) continue;
    if (spec.kind === "question") {
      if (f.id.startsWith(QUESTION) && f.type === spec.type && f.perProduct === spec.per_product) {
        out.push({ key: f.id.slice(QUESTION.length), label: f.label });
      }
    } else if (f.id.startsWith(PRODUCT_ATTRIBUTE)) {
      const key = f.id.slice(PRODUCT_ATTRIBUTE.length);
      if (!(STANDARD_PRODUCT_ATTRIBUTES as readonly string[]).includes(key)) {
        out.push({ key, label: f.label });
      }
    }
  }
  return out;
}

const TYPE_NAMES: Record<string, string> = {
  boolean: "a yes/no question",
  money: "a money question",
  daterange: "a date range question",
};

/** Why `key` cannot be bound to `param`; `undefined` — it can. */
export function bindingProblem(
  catalog: ProjectCatalog,
  param: TemplateParam,
  key: string,
): string | undefined {
  if (candidates(catalog, param).some((c) => c.key === key)) return undefined;
  const spec = REPORT_PARAMS[param];
  if (spec.kind === "product_attribute") {
    return `${key} is not an active SKU attribute of the project (brand and category do not count)`;
  }
  const need = `${TYPE_NAMES[spec.type]} ${spec.per_product ? "of a per-SKU block" : "outside per-SKU blocks"} of the current config version`;
  const field = catalog.fields.get(`${QUESTION}${key}`);
  if (field === undefined) return `There is no question ${key}; ${need} is needed`;
  return `${key} does not fit: ${need} is needed`;
}

/**
 * The parameters with automatic choices (В4): a question parameter never set gets the single
 * fitting question. A parameter cleared (`null`) or set stays as it is; `rrp` is never chosen
 * automatically — any attribute would fit, not only a price.
 */
export function withAutoPicks(
  catalog: ProjectCatalog,
  params: ReportParams,
): { params: ReportParams; changed: boolean } {
  const out: ReportParams = { ...params };
  let changed = false;
  for (const param of REPORT_TEMPLATE_PARAMS) {
    if (param in out || REPORT_PARAMS[param].kind !== "question") continue;
    const found = candidates(catalog, param);
    if (found.length === 1 && found[0] !== undefined) {
      out[param] = found[0].key;
      changed = true;
    }
  }
  return { params: out, changed };
}

/**
 * Views of a standard report for the parameters: the template instantiated, or — while a required
 * parameter is not chosen — the template's own views with their placeholders (ADR-0066 п. 3).
 */
export function standardViews(template: ReportTemplate, params: ReportParams): unknown[] {
  const result = instantiateReportTemplate(template, params);
  return result.ok ? result.views : template.views;
}

/** Required parameters a stored report still waits for: their placeholders are in its views. */
export function missingParams(template: ReportTemplate, views: unknown): TemplateParam[] {
  const required: readonly string[] = template.required_params ?? [];
  return reportPlaceholders(views).filter((p): p is TemplateParam => required.includes(p));
}

/** Same JSON whatever the order of object keys (jsonb keeps its own). */
export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}
