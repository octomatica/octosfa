// What visit acceptance (`visits`, ADR-0017) needs from the catalog, read inside its transaction
// of the sfa_app pool with the project context: RLS hides outlets of other projects.
import { and, assignment, eq, outlet, type Transaction } from "@sfa/db";

/** The outlet of a visit: its time zone gives the local date (ADR-0003). */
export async function findOutlet(
  tx: Transaction,
  outletId: string,
): Promise<{ timezone: string } | undefined> {
  const [row] = await tx
    .select({ timezone: outlet.timezone })
    .from(outlet)
    .where(eq(outlet.id, outletId));
  return row;
}

/**
 * Whether the outlet is or was assigned to the user (ADR-0017 п. 2): a visit made offline before
 * the assignment was removed is still accepted.
 */
export async function wasAssigned(
  tx: Transaction,
  outletId: string,
  userId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ id: assignment.id })
    .from(assignment)
    .where(and(eq(assignment.outletId, outletId), eq(assignment.userId, userId)))
    .limit(1);
  return rows.length > 0;
}
