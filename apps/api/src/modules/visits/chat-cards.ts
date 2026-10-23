// Visits a message card may point to (`chat`, task M.3, ADR-0101 п. 5): the card has no key, the
// messenger checks that the visit is of the project. Runs in the caller's transaction with the
// project context (RLS hides other projects).
import { inArray, type Transaction, visit } from "@sfa/db";

/** The ids among `ids` that are visits of the project. */
export async function existingVisits(tx: Transaction, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ id: visit.id })
    .from(visit)
    .where(inArray(visit.id, [...ids]));
  return rows.map((r) => r.id);
}
