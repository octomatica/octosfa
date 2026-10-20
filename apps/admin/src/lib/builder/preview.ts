// What the preview of the visit builder evaluates (task 2.10, RFC-4 «Предпросмотр»): the context
// of a test outlet as the phone builds it (ADR-0026 п. 1–2), SKU of per_product blocks from the
// outlet assortment (task 2.5), and the visibility from the evaluator of `@sfa/config` — the same
// one the phone and the API run. Only local: nothing is saved.
import type { components } from "@sfa/api-client";
import {
  type Answer,
  type Attributes,
  computeVisibility,
  type Product,
  productSnapshot,
  STANDARD_OUTLET_ATTRIBUTES,
  STANDARD_PRODUCT_ATTRIBUTES,
  type Template,
  templateApplies,
  type Visibility,
  type VisitConfig,
} from "@sfa/config";

export type Outlet = components["schemas"]["Outlet"];
export type ProjectProduct = components["schemas"]["Product"];
export type OutletAssortment = components["schemas"]["OutletAssortment"];

/** Standard fields with a value plus `attributes` (ADR-0026 п. 1–2: the names do not overlap). */
function context(
  standard: readonly string[],
  fields: Readonly<Record<string, unknown>>,
  attributes: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of standard) {
    const value = fields[name];
    if (typeof value === "string" && value !== "") out[name] = value;
  }
  return { ...out, ...attributes };
}

/** The condition context `outlet` of an outlet. */
export const outletAttributes = (outlet: Outlet): Attributes =>
  context(STANDARD_OUTLET_ATTRIBUTES, outlet, outlet.attributes);

/** The attributes of a SKU for `product_attr`. */
export const productAttributes = (product: ProjectProduct): Attributes =>
  context(STANDARD_PRODUCT_ATTRIBUTES, product, product.attributes);

/** Attribute names and the values seen of each, for the condition editor. */
export interface ProjectCatalog {
  outletAttributes: string[];
  productAttributes: string[];
  /** Values of each attribute as they occur in the project: suggestions for the value field. */
  outletValues: ReadonlyMap<string, readonly string[]>;
  productValues: ReadonlyMap<string, readonly string[]>;
}

function collect(rows: readonly Attributes[], standard: readonly string[]) {
  const values = new Map<string, Set<string>>();
  for (const row of rows) {
    for (const [name, value] of Object.entries(row)) {
      if (typeof value !== "string") continue;
      const set = values.get(name) ?? new Set<string>();
      values.set(name, set.add(value));
    }
  }
  const extra = [...values.keys()].filter((k) => !standard.includes(k)).sort();
  const sorted = new Map([...values].map(([k, v]) => [k, [...v].sort()]));
  return { extra, sorted };
}

/**
 * The attributes of the project as its outlets and SKU show them, plus the names the conditions of
 * the draft already use (`used`): what the project has beyond the loaded rows still opens as it is.
 * The publication checks the names against the whole project.
 */
export function projectCatalog(
  outlets: readonly Outlet[],
  products: readonly ProjectProduct[],
  used?: { outlet: readonly string[]; product: readonly string[] },
): ProjectCatalog {
  const o = collect(outlets.map(outletAttributes), STANDARD_OUTLET_ATTRIBUTES);
  const p = collect(products.map(productAttributes), STANDARD_PRODUCT_ATTRIBUTES);
  const catalog = {
    outletAttributes: o.extra,
    productAttributes: p.extra,
    outletValues: o.sorted,
    productValues: p.sorted,
  };
  return used ? withUsed(catalog, used) : catalog;
}

/**
 * `catalog` with the names the conditions of the draft use: the rows are read once, the names
 * follow every edit.
 */
export function withUsed(
  catalog: ProjectCatalog,
  used: { outlet: readonly string[]; product: readonly string[] },
): ProjectCatalog {
  const merge = (a: readonly string[], b: readonly string[], standard: readonly string[]) =>
    [...new Set([...a, ...b.filter((k) => !standard.includes(k))])].sort();
  return {
    ...catalog,
    outletAttributes: merge(catalog.outletAttributes, used.outlet, STANDARD_OUTLET_ATTRIBUTES),
    productAttributes: merge(catalog.productAttributes, used.product, STANDARD_PRODUCT_ATTRIBUTES),
  };
}

function walk(condition: unknown, out: { outlet: Set<string>; product: Set<string> }): void {
  if (typeof condition !== "object" || condition === null || Array.isArray(condition)) return;
  const c = condition as Record<string, unknown>;
  for (const mode of ["all", "any"]) {
    const items = c[mode];
    if (Array.isArray(items)) for (const item of items) walk(item, out);
  }
  walk(c.not, out);
  if (typeof c.attr === "string") out.outlet.add(c.attr);
  if (typeof c.product_attr === "string") out.product.add(c.product_attr);
}

/** Attribute names the conditions of `config` read: `applies_to`, `visible_if`, `product_filter`. */
export function usedAttributes(config: VisitConfig): { outlet: string[]; product: string[] } {
  const out = { outlet: new Set<string>(), product: new Set<string>() };
  for (const t of config.templates) {
    walk(t.applies_to, out);
    for (const b of t.blocks) {
      walk(b.visible_if, out);
      if (b.repeat.mode === "per_product") walk(b.repeat.product_filter, out);
      for (const q of b.questions) walk(q.visible_if, out);
    }
  }
  return { outlet: [...out.outlet], product: [...out.product] };
}

/** A SKU of the preview: what the evaluator reads and what the screen shows. */
export type PreviewProduct = Product & { code: string; name: string };

export type PreviewResult =
  | {
      ok: true;
      /** `applies_to` of the template holds at the outlet. */
      applies: boolean;
      /** SKU of each per_product block by block key (`productSnapshot`). */
      snapshots: Record<string, PreviewProduct[]>;
      visibility: Visibility;
    }
  /** A condition of the draft the evaluator cannot read (a broken JSON file). */
  | { ok: false };

/**
 * The visit of `template` at an outlet with these attributes and assortment, after `answers`.
 * No outlet: empty attributes and no SKU.
 */
export function previewVisit(
  template: Template,
  outlet: Attributes,
  assortment: readonly OutletAssortment[],
  answers: readonly Answer[],
): PreviewResult {
  try {
    const snapshots: Record<string, PreviewProduct[]> = {};
    for (const block of template.blocks) {
      if (block.repeat.mode !== "per_product") continue;
      const list = block.repeat.product_list;
      const rows = assortment.find((a) => a.list.key === list)?.products ?? [];
      const products = rows.map((p) => ({
        id: p.id,
        code: p.external_code,
        name: p.name,
        attrs: productAttributes(p),
      }));
      snapshots[block.key] = productSnapshot(block.repeat, outlet, products) as PreviewProduct[];
    }
    const visibility = computeVisibility(template, { outlet, snapshots, answers });
    return { ok: true, applies: templateApplies(template, outlet), snapshots, visibility };
  } catch {
    return { ok: false };
  }
}

/** `answers` with the answer to `key` (for one SKU, or none) set; `undefined` value — removed. */
export function setAnswer(
  answers: readonly Answer[],
  key: string,
  product: string | null,
  value: unknown,
): Answer[] {
  const rest = answers.filter((a) => !(a.key === key && (a.product ?? null) === product));
  if (value === undefined) return rest;
  return [...rest, product === null ? { key, value } : { key, product, value }];
}

/** The answer to `key` (for one SKU, or none). */
export const answerOf = (
  answers: readonly Answer[],
  key: string,
  product: string | null,
): unknown => answers.find((a) => a.key === key && (a.product ?? null) === product)?.value;
