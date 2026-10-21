// The day of a supervisor's team for `team_status` of the mobile pull (RFC-1, ADR-0056 п. 5), read
// inside the caller's snapshot transaction of the sfa_app pool with the project context: RLS hides
// other projects' visits.
import { sql, type Transaction } from "@sfa/db";

/** What the server has received of one user's visits on one day. */
export interface TeamVisitDay {
  /** Completed visits (not cancelled). */
  completed: number;
  /** Completed visits linked to a planned visit of that day (ADR-0036 п. 1). */
  plannedDone: number;
  /** Completed visits started outside the outlet's geofence. */
  outsideGeofence: number;
  /** The completed visit started last. */
  lastVisit: { outletId: string; startedAt: Date; finishedAt: Date | null };
}

/**
 * Completed visits of `userIds` on the local date `date`, by user; a user without any is missing.
 * Corrections replace a visit in place, so each visit counts once.
 */
export async function teamVisitDay(
  tx: Transaction,
  userIds: readonly string[],
  date: string,
): Promise<Map<string, TeamVisitDay>> {
  if (userIds.length === 0) return new Map();
  const { rows } = await tx.execute<{
    user_id: string;
    completed: number;
    planned_done: number;
    outside_geofence: number;
    outlet_id: string;
    started_at: string;
    finished_at: string | null;
  }>(sql`
    WITH day AS (
      SELECT user_id, outlet_id, started_at, finished_at, visit_plan_id, outside_geofence
        FROM visit
       WHERE user_id IN (${sql.join(
         userIds.map((id) => sql`${id}::uuid`),
         sql`, `,
       )})
         AND local_date = ${date}::date
         AND status = 'completed'
    ), last AS (
      SELECT DISTINCT ON (user_id) user_id, outlet_id, started_at, finished_at
        FROM day
       ORDER BY user_id, started_at DESC
    )
    SELECT d.user_id,
           count(*)::int AS completed,
           (count(*) FILTER (WHERE d.visit_plan_id IS NOT NULL))::int AS planned_done,
           (count(*) FILTER (WHERE d.outside_geofence))::int AS outside_geofence,
           l.outlet_id,
           to_char(l.started_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS started_at,
           to_char(l.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at
      FROM day d
      JOIN last l ON l.user_id = d.user_id
     GROUP BY d.user_id, l.outlet_id, l.started_at, l.finished_at`);
  return new Map(
    rows.map((r) => [
      r.user_id,
      {
        completed: r.completed,
        plannedDone: r.planned_done,
        outsideGeofence: r.outside_geofence,
        lastVisit: {
          outletId: r.outlet_id,
          startedAt: new Date(r.started_at),
          finishedAt: r.finished_at === null ? null : new Date(r.finished_at),
        },
      },
    ]),
  );
}
