// How the journal of refused uploads reads (task 4.5, ADR-0040 п. 9): the reason of a refusal by
// its code and its details in one line.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";

export type VisitRejection = components["schemas"]["VisitRejection"];

/**
 * The reason in words (codes of `VisitRejected` of the mobile API and `bad_request` of a body not
 * by the schema); an unknown code is shown as it is.
 */
export function reasonText(code: string): string {
  return t().rejections.reasons[code] ?? code;
}

/**
 * The details: answer errors as `key: code` (with the SKU of a per_product answer), or the message
 * of a 400; empty — none.
 */
export function detailsText(r: Pick<VisitRejection, "errors" | "message">): string {
  if (r.errors && r.errors.length > 0) {
    return r.errors
      .map((e) => `${e.key}${e.product ? ` (SKU ${e.product})` : ""}: ${e.code}`)
      .join("; ");
  }
  return r.message ?? "";
}

/** The outlet as sent: code and name if the project has it, otherwise the id or «—». */
export function outletText(r: Pick<VisitRejection, "outlet" | "outlet_id">): string {
  if (r.outlet) return `${r.outlet.external_code} · ${r.outlet.name}`;
  return r.outlet_id ? t().rejections.unknownOutlet(r.outlet_id) : "—";
}
