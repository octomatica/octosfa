// `push_outbox` (ADR-0116 п. 4, ADR-0118): a writer of an event that should reach a phone adds a row
// in its own transaction, so a push exists exactly when its change is committed. The worker (task
// P.3) takes the rows, checks every recipient again at sending and builds the text (ADR-0116 п. 5).
import { pushOutbox, sql, type Transaction } from "@sfa/db";

/**
 * What the worker reads again: ids only, no text and no names. `userIds` — who gets it; the writer
 * leaves out the author of a visible push itself.
 */
export type PushEvent =
  | { kind: "task.assigned"; taskId: string; userIds: readonly string[] }
  | { kind: "chat.message" | "chat.announcement"; messageId: string; userIds: readonly string[] }
  /** Silent: the phones of `userIds` sync (ADR-0116 п. 7). */
  | { kind: "sync"; userIds: readonly string[] };

/**
 * Writes the event in `tx`, which has the project context: the tenant and project come from it, so
 * a push can never land in another project. Nobody to tell — no row.
 */
export async function enqueue(tx: Transaction, event: PushEvent): Promise<void> {
  const recipients = [...new Set(event.userIds.map((id) => id.toLowerCase()))].sort();
  if (recipients.length === 0) return;
  const entityId =
    event.kind === "sync" ? null : event.kind === "task.assigned" ? event.taskId : event.messageId;
  await tx.insert(pushOutbox).values({
    tenantId: sql`sfa_current_tenant_id()`,
    projectId: sql`sfa_current_project_id()`,
    kind: event.kind,
    entityId: entityId?.toLowerCase() ?? null,
    recipients,
  });
}
