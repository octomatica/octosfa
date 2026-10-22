// The photo report (task 5.8, RFC-5 «Фотоотчёт», ADR-0067 п. 5): the screen's filters as the query
// of the feed API, the choices of its filters, visits continued across pages, texts of a card.
import type { components } from "@sfa/api-client";
import { isExistingDate, type ReportDefinition } from "@sfa/config";
import type { PeriodPreset, ReportSearch, ScreenField } from "./reports";
import { SCREEN_FIELDS } from "./reports";

type Schemas = components["schemas"];
export type PhotoReportPage = Schemas["PhotoReportPage"];
export type PhotoReportVisit = Schemas["PhotoReportVisit"];
export type PhotoReportItem = Schemas["PhotoReportItem"];

/** Photos of the feed per page (RFC-5: 60), the most the API gives. */
export const PHOTO_PAGE_SIZE = 60;

/** The screen fields of the report the feed API filters by (no region, no supervisor). */
export const PHOTO_SCREEN_FIELDS = ["chain", "outlet", "user"] as const;

/** Query of `GET …/photo-report` without the cursor. */
export interface PhotoQuery {
  from: string;
  to: string;
  chain?: string;
  outlet_id?: string;
  user_id?: string;
  question_key?: string;
  product_id?: string;
}

/** A UUID as the contract accepts it (`format: uuid` of `admin.yaml`). */
const UUID =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12})$/i;

const parts = (date: string) => date.split("-").map(Number) as [number, number, number];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, days: number) => {
  const [y, m, d] = parts(date);
  return iso(new Date(Date.UTC(y, m - 1, d + days)));
};

/** The days a relative period means on `today`, both ends included (as the API, ADR-0065 п. 5). */
export function relativePeriod(
  relative: PeriodPreset,
  today: string,
): { from: string; to: string } {
  const [y, m] = parts(today);
  switch (relative) {
    case "today":
      return { from: today, to: today };
    case "last_7_days":
      return { from: addDays(today, -6), to: today };
    case "last_30_days":
      return { from: addDays(today, -29), to: today };
    case "this_month":
      return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: today };
    case "prev_month":
      return {
        from: iso(new Date(Date.UTC(y, m - 2, 1))),
        to: iso(new Date(Date.UTC(y, m - 1, 0))),
      };
  }
}

/**
 * The query of the feed: dates of the period (custom dates, a preset, or the report's default —
 * the last 7 days without one) in the project's `today`, the filters of the screen. Values of a
 * hand-edited link the API would refuse (a broken id, dates out of order) are dropped.
 */
export function photoQuery(
  search: ReportSearch,
  fallback: PeriodPreset | undefined,
  today: string,
): PhotoQuery {
  const custom =
    search.period === "custom" &&
    search.from !== undefined &&
    search.to !== undefined &&
    isExistingDate(search.from) &&
    isExistingDate(search.to) &&
    search.from <= search.to;
  const period =
    custom && search.from && search.to
      ? { from: search.from, to: search.to }
      : relativePeriod(
          search.period && search.period !== "custom" ? search.period : (fallback ?? "last_7_days"),
          today,
        );
  const id = (v: string | undefined) => (v && UUID.test(v) ? v : undefined);
  const outlet = id(search.outlet);
  const user = id(search.user);
  const product = id(search.product);
  return {
    ...period,
    ...(search.chain ? { chain: search.chain.slice(0, 200) } : {}),
    ...(outlet ? { outlet_id: outlet } : {}),
    ...(user ? { user_id: user } : {}),
    ...(search.question ? { question_key: search.question.slice(0, 100) } : {}),
    ...(product ? { product_id: product } : {}),
  };
}

/** A filter with choices: a screen field or the SKU of the photo report. */
export type PhotoChoiceField = ScreenField | "product";

/**
 * The values of a filter met in the photos of the period (counted by `sys.photos`, so a chain or
 * a SKU without photos is not offered).
 */
export function photoChoicesDefinition(field: PhotoChoiceField): ReportDefinition {
  const catalog = field === "product" ? "sys.product" : SCREEN_FIELDS[field].field;
  return {
    schema_version: 1,
    title: field === "product" ? "SKU" : SCREEN_FIELDS[field].label,
    view: "table",
    rows: [catalog],
    metrics: [{ field: "sys.photos" }],
    limit: 1000,
  };
}

/**
 * The visits of the loaded pages: a visit on the border of two pages comes as two groups with the
 * same `visit_id` (ADR-0067 п. 5) and is shown as one.
 */
export function feedVisits(pages: readonly PhotoReportPage[]): PhotoReportVisit[] {
  const out: PhotoReportVisit[] = [];
  for (const page of pages) {
    for (const visit of page.visits) {
      const last = out[out.length - 1];
      if (last && last.visit_id === visit.visit_id) {
        out[out.length - 1] = { ...last, photos: [...last.photos, ...visit.photos] };
      } else out.push(visit);
    }
  }
  return out;
}

/** What a photo is of: its question, or a task result. */
export function photoTitle(photo: PhotoReportItem): string {
  if (photo.question_key === null) return "Task photo";
  return photo.question_label ?? photo.question_key;
}

/** «Shelf photo · Cola 0.5»: the question and the SKU of a photo. */
export function photoName(photo: PhotoReportItem): string {
  const sku = photo.product ? (photo.product.name ?? "Unknown SKU") : undefined;
  return sku ? `${photoTitle(photo)} · ${sku}` : photoTitle(photo);
}

/** «Zabka · Main St 1, Gdansk»: the outlet of a visit with its chain and address. */
export function outletText(visit: PhotoReportVisit): string {
  const { name, chain, address } = visit.outlet;
  return [name ?? "Unknown outlet", chain, address].filter(Boolean).join(" · ");
}
