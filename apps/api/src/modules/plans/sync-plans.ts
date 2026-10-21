// What the mobile pull (`sync`, task 3.3, ADR-0041) needs from the plan, read inside its snapshot
// transaction of the sfa_app pool with the project context: RLS hides other projects' rows.
import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  notInArray,
  sql,
  type Transaction,
  visitPlan,
} from "@sfa/db";
import { addDays, localDate } from "./expand.ts";

/** A planned visit of stream `plans` (ADR-0041 п. 1) with its `change_seq`. */
export interface SyncPlanRow {
  id: string;
  /** Whose planned visit: the user or, for a supervisor, someone of their team (ADR-0056 п. 4). */
  userId: string;
  outletId: string;
  /** Calendar day in the outlet's time zone, `YYYY-MM-DD`. */
  date: string;
  templateKey: string | null;
  position: number | null;
  active: boolean;
  changeSeq: number;
}

/** Today in the project's zone: the day of `team_status` (ADR-0056 п. 5). */
export const today = (timezone: string, now: Date) => localDate(timezone, now);

/** First day of the device window «yesterday … +7» (RFC-1): yesterday in the project's zone. */
export const windowStart = (timezone: string, now: Date) => addDays(today(timezone, now), -1);

/** The outlets of the active planned visits of `userIds` on `from` and later, sorted. */
export async function planOutletIds(
  tx: Transaction,
  userIds: readonly string[],
  from: string,
): Promise<string[]> {
  if (userIds.length === 0) return [];
  const rows = await tx
    .selectDistinct({ id: visitPlan.outletId })
    .from(visitPlan)
    .where(
      and(
        inArray(visitPlan.userId, [...userIds]),
        eq(visitPlan.active, true),
        gte(visitPlan.planDate, from),
      ),
    );
  return rows.map((r) => r.id).sort();
}

/**
 * Active planned visits on `date` by user among `userIds`, none at `excludedOutletIds` (the
 * deactivated outlets, whose plan devices do not get); a user without any is missing.
 */
export async function plannedOn(
  tx: Transaction,
  userIds: readonly string[],
  date: string,
  excludedOutletIds: readonly string[],
): Promise<Map<string, number>> {
  if (userIds.length === 0) return new Map();
  const rows = await tx
    .select({ userId: visitPlan.userId, planned: sql<number>`count(*)::int` })
    .from(visitPlan)
    .where(
      and(
        inArray(visitPlan.userId, [...userIds]),
        eq(visitPlan.active, true),
        eq(visitPlan.planDate, date),
        excludedOutletIds.length === 0
          ? undefined
          : notInArray(visitPlan.outletId, [...excludedOutletIds]),
      ),
    )
    .groupBy(visitPlan.userId);
  return new Map(rows.map((r) => [r.userId, r.planned]));
}

/**
 * Up to `limit` planned visits of `userIds` on `from` and later with `change_seq` above
 * `afterSeq`, in `change_seq` order, deactivated ones included; none at `excludedOutletIds`.
 */
export async function planPage(
  tx: Transaction,
  userIds: readonly string[],
  from: string,
  excludedOutletIds: readonly string[],
  afterSeq: number,
  limit: number,
): Promise<SyncPlanRow[]> {
  const rows = await tx
    .select({
      id: visitPlan.id,
      userId: visitPlan.userId,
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
        inArray(visitPlan.userId, [...userIds]),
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
