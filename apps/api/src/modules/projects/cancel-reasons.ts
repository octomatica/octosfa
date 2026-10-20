// Cancellation reasons of a project (ADR-0034 п. 4, ADR-0036 п. 5, ADR-0041): the directory the
// admin app edits and devices receive whole in the `settings` of a pull. Never deleted: visits refer
// to a reason by key, deactivated ones included. Runs in a transaction of the sfa_app pool with the
// project context.
import { and, asc, cancelReason, eq, sql, type Transaction } from "@sfa/db";

export interface CancelReason {
  id: string;
  /** Stable key for reports and visits (`^[a-z][a-z0-9_]*$`, unique in the project); never changes. */
  key: string;
  name: string;
  active: boolean;
}

const columns = {
  id: cancelReason.id,
  key: cancelReason.key,
  name: cancelReason.name,
  active: cancelReason.active,
};

/** All reasons of the project, active first, then by name. */
export function listCancelReasons(tx: Transaction, projectId: string): Promise<CancelReason[]> {
  return tx
    .select(columns)
    .from(cancelReason)
    .where(eq(cancelReason.projectId, projectId))
    .orderBy(sql`${cancelReason.active} DESC`, asc(cancelReason.name), asc(cancelReason.key));
}

export type CancelReasonChange = { name?: string | undefined; active?: boolean | undefined };

export type CancelReasonWrite =
  | { ok: true; value: CancelReason }
  /** No such reason in the project. */
  | { ok: false; reason: "not_found" }
  /** The key is taken in the project, deactivated reasons included. */
  | { ok: false; reason: "key_taken" }
  /** The change would leave the project without an active reason: devices could not cancel. */
  | { ok: false; reason: "last_active" };

export async function createCancelReason(
  tx: Transaction,
  target: { tenantId: string; projectId: string },
  values: { key: string; name: string },
): Promise<CancelReasonWrite> {
  const [row] = await tx
    .insert(cancelReason)
    .values({ ...target, ...values })
    .onConflictDoNothing({
      target: [cancelReason.tenantId, cancelReason.projectId, cancelReason.key],
    })
    .returning(columns);
  return row ? { ok: true, value: row } : { ok: false, reason: "key_taken" };
}

/**
 * Renames, deactivates or returns a reason. A change that deactivates the last active reason is
 * refused. The reasons of the project are locked first, so two deactivations cannot both pass.
 */
export async function updateCancelReason(
  tx: Transaction,
  projectId: string,
  id: string,
  change: CancelReasonChange,
): Promise<CancelReasonWrite> {
  const rows = await tx
    .select(columns)
    .from(cancelReason)
    .where(eq(cancelReason.projectId, projectId))
    .orderBy(asc(cancelReason.id))
    .for("update");
  const current = rows.find((r) => r.id === id);
  if (!current) return { ok: false, reason: "not_found" };
  if (change.active === false && current.active && !rows.some((r) => r.active && r.id !== id)) {
    return { ok: false, reason: "last_active" };
  }
  const name = change.name ?? current.name;
  const active = change.active ?? current.active;
  if (name === current.name && active === current.active) return { ok: true, value: current };
  const [row] = await tx
    .update(cancelReason)
    .set({ name, active, updatedAt: sql`now()` })
    .where(and(eq(cancelReason.projectId, projectId), eq(cancelReason.id, id)))
    .returning(columns);
  return row ? { ok: true, value: row } : { ok: false, reason: "not_found" };
}
