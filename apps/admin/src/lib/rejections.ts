// How the journal of refused uploads reads (task 4.5, ADR-0040 п. 9): the reason of a refusal by
// its code and its details in one line.
import type { components } from "@sfa/api-client";

export type VisitRejection = components["schemas"]["VisitRejection"];

/** Codes of `VisitRejected` (mobile API) and `bad_request` of a body not by the schema. */
const REASONS: Record<string, string> = {
  conflict: "Another visit or photo already has this id",
  invalid_answers: "Answers do not pass the checks of the template",
  unknown_outlet: "Outlet is not in the project",
  unknown_config_version: "Template version is not published",
  unknown_template: "Template is not in its version",
  outlet_not_assigned: "Outlet is not assigned and the template allows no unplanned visits",
  correction_not_supported: "Corrections are not supported",
  invalid_photos: "Photos do not match the photo answers",
  edit_window_closed: "Correction came after the edit window",
  invalid_cancellation: "Cancelled visit carries answers or a finish",
  unknown_cancel_reason: "Cancellation reason is not in the project",
  unknown_task: "Task is not in the project or not the employee's at this outlet",
  invalid_task_results: "Task results do not pass the checks (photos, duplicates)",
  bad_request: "Upload is not readable (app error)",
};

/** The reason in words; an unknown code is shown as it is. */
export function reasonText(code: string): string {
  return REASONS[code] ?? code;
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
  return r.outlet_id ? `Unknown outlet ${r.outlet_id}` : "—";
}
