// What visit acceptance (`visits`, ADR-0039 п. 6) needs from the plan, read inside its transaction of
// the sfa_app pool with the project context: RLS hides planned visits of other projects.
import { and, eq, type Transaction, visitPlan } from "@sfa/db";

/**
 * The active planned visit of the user at the outlet on the local date (ADR-0036 п. 1: at most one
 * row per user, outlet and date); `undefined` if the visit is unplanned.
 */
export async function findPlannedVisit(
  tx: Transaction,
  userId: string,
  outletId: string,
  date: string,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ id: visitPlan.id })
    .from(visitPlan)
    .where(
      and(
        eq(visitPlan.userId, userId),
        eq(visitPlan.outletId, outletId),
        eq(visitPlan.planDate, date),
        eq(visitPlan.active, true),
      ),
    );
  return row?.id;
}
