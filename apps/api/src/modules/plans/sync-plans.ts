// What the mobile pull (`sync`, task 3.3, ADR-0041) needs from the plan, read inside its snapshot
// transaction of the sfa_app pool with the project context: RLS hides other projects' rows.
import { and, asc, eq, gt, gte, notInArray, type Transaction, visitPlan } from "@sfa/db";
import { addDays, localDate } from "./expand.ts";

/** A planned visit of stream `plans` (ADR-0041 п. 1) with its `change_seq`. */
export interface SyncPlanRow {
  id: string;
  outletId: string;
  /** Calendar day in the outlet's time zone, `YYYY-MM-DD`. */
  date: string;
  templateKey: string | null;
  position: number | null;
  active: boolean;
  changeSeq: number;
}

/** First day of the device window «yesterday … +7» (RFC-1): yesterday in the project's zone. */
export const windowStart = (timezone: string, now: Date) => addDays(localDate(timezone, now), -1);

/** The outlets of the user's active planned visits on `from` and later, sorted. */
export async function planOutletIds(
  tx: Transaction,
  userId: string,
  from: string,
): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ id: visitPlan.outletId })
    .from(visitPlan)
    .where(
      and(eq(visitPlan.userId, userId), eq(visitPlan.active, true), gte(visitPlan.planDate, from)),
    );
  return rows.map((r) => r.id).sort();
}

/**
 * Up to `limit` planned visits of the user on `from` and later with `change_seq` above
 * `afterSeq`, in `change_seq` order, deactivated ones included; none at `excludedOutletIds`.
 */
export async function planPage(
  tx: Transaction,
  userId: string,
  from: string,
  excludedOutletIds: readonly string[],
  afterSeq: number,
  limit: number,
): Promise<SyncPlanRow[]> {
  const rows = await tx
    .select({
      id: visitPlan.id,
      outletId: visitPlan.outletId,
      date: visitPlan.planDate,
      templateKey: visitPlan.templateKey,
      position: visitPlan.position,
      active: visitPlan.active,
      changeSeq: visitPlan.changeSeq,
    })
    .from(visitPlan)
    .where(
      and(
        eq(visitPlan.userId, userId),
        gte(visitPlan.planDate, from),
        gt(visitPlan.changeSeq, afterSeq),
        excludedOutletIds.length === 0
          ? undefined
          : notInArray(visitPlan.outletId, [...excludedOutletIds]),
      ),
    )
    .orderBy(asc(visitPlan.changeSeq))
    .limit(limit);
  return rows;
}
