// `rpt_outbox` (RFC-5 «Обновление витрин», ADR-0062 п. 7–8): events written in the transaction of
// the writer of a working table, so that an event exists exactly when its change is committed. The
// worker (task 5.2) reads them, rebuilds the affected mart rows and deletes them.
import { rptOutbox, sql, type Transaction } from "@sfa/db";

/**
 * What the worker reads again from the working tables. Ids and local dates only: no values and no
 * personal data. An absent id list — every outlet (product) of the project.
 */
export type ReportEvent =
  | { kind: "visit_accepted"; visitId: string; localDate: string }
  | { kind: "photo_completed"; photoId: string; localDate: string }
  | { kind: "plan_changed"; dates: readonly string[] }
  | { kind: "task_changed"; taskIds: readonly string[] }
  | { kind: "outlet_changed"; outletIds?: readonly string[] | undefined }
  | { kind: "product_changed" }
  | { kind: "member_changed"; userIds: readonly string[] }
  /** Not a mart: the worker makes the thumbnail of a photo of a chat (ADR-0106 п. 7). */
  | { kind: "chat_photo_uploaded"; attachmentId: string }
  /** `orders`: an order is accepted, its rows of `fact_order` and `fact_order_line` (ADR-0140). */
  | { kind: "order_accepted"; orderId: string };

const sorted = (values: readonly string[]) => [...new Set(values)].sort();

function payload(event: ReportEvent): Record<string, unknown> {
  switch (event.kind) {
    case "visit_accepted":
      return { visit_id: event.visitId, local_date: event.localDate };
    case "photo_completed":
      return { photo_id: event.photoId, local_date: event.localDate };
    case "plan_changed":
      return { dates: sorted(event.dates) };
    case "task_changed":
      return { task_ids: sorted(event.taskIds) };
    case "outlet_changed":
      return event.outletIds === undefined ? {} : { outlet_ids: sorted(event.outletIds) };
    case "product_changed":
      return {};
    case "member_changed":
      return { user_ids: sorted(event.userIds) };
    case "chat_photo_uploaded":
      return { attachment_id: event.attachmentId };
    case "order_accepted":
      return { order_id: event.orderId };
  }
}

/** Nothing to tell the worker: an empty list of ids or dates. */
function isEmpty(event: ReportEvent): boolean {
  switch (event.kind) {
    case "plan_changed":
      return event.dates.length === 0;
    case "task_changed":
      return event.taskIds.length === 0;
    case "member_changed":
      return event.userIds.length === 0;
    case "outlet_changed":
      return event.outletIds?.length === 0;
    default:
      return false;
  }
}

/**
 * Writes the event in `tx`, which has the project context: the tenant and project come from it, so
 * an event can never land in another project, and without a project RLS refuses the row.
 */
export async function enqueue(tx: Transaction, event: ReportEvent): Promise<void> {
  if (isEmpty(event)) return;
  await tx.insert(rptOutbox).values({
    tenantId: sql`sfa_current_tenant_id()`,
    projectId: sql`sfa_current_project_id()`,
    kind: event.kind,
    payload: payload(event),
  });
}

/**
 * ADR-0062 п. 9: an account change made through sfa_platform (name, deactivation) — `member_changed`
 * in every project of the user, by the SECURITY DEFINER function; `tx` is a transaction of sfa_platform.
 */
export async function enqueueAccountChanged(tx: Transaction, userId: string): Promise<void> {
  await tx.execute(sql`SELECT rpt_enqueue_account_changed(${userId})`);
}
