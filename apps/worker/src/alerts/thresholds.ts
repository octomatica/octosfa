// Thresholds of the alerts job (task 7.1, Г1, ADR-0092 п. 3): what the database says about the
// pipeline of each project. Read as sfa_app with the project's context, like the marts (ADR-0064);
// only counts and ages leave this file, never values of rows.
import { type AppDatabase, sql } from "@sfa/db";
import type { ProjectContext } from "../marts/outbox.ts";

/** Г1: the oldest event of `rpt_outbox` waits longer — the reports fall behind. Minutes. */
export const OUTBOX_LAG_MINUTES = 5;
/** Г1: an export runs longer. Minutes. */
export const EXPORT_RUNNING_MINUTES = 15;
/** Г1: a photo of a visit has no `complete` this long after the visit arrived. Hours. */
export const PHOTO_PENDING_HOURS = 24;
/** Г1: share of refused visit uploads within a day, per cent. */
export const REJECTED_SHARE_PERCENT = 5;
/** ADR-0092 п. 3: below this many uploads a day the share says nothing (one of three is 33 %). */
export const REJECTED_MIN_UPLOADS = 20;

export type ThresholdName = "outbox_lag" | "export_stuck" | "photo_pending" | "rejected_share";

export interface Breach {
  threshold: ThresholdName;
  project: ProjectContext;
  /** Minutes of lag, exports, photos or per cent — in the unit of the threshold. */
  value: number;
  limit: number;
}

/** The crossed thresholds of one project at `now`. */
export async function projectBreaches(
  db: AppDatabase,
  project: ProjectContext,
  now: Date,
): Promise<Breach[]> {
  const row = await db.withContext(project, async (tx) => {
    const at = sql`${now.toISOString()}::timestamptz`;
    const rows = await tx.execute<{
      outbox_lag: number | null;
      exports: number;
      photos: number;
      rejected: number;
      accepted: number;
    }>(sql`
      SELECT
        (SELECT floor(extract(epoch FROM ${at} - min(created_at)) / 60)::int
           FROM rpt_outbox WHERE project_id = ${project.projectId}) AS outbox_lag,
        (SELECT count(*)::int FROM report_export
          WHERE project_id = ${project.projectId} AND status = 'running'
            AND started_at < ${at} - make_interval(mins => ${EXPORT_RUNNING_MINUTES})) AS exports,
        (SELECT count(*)::int FROM photo
          WHERE project_id = ${project.projectId} AND upload_status = 'pending'
            AND removed_at IS NULL
            AND created_at < ${at} - make_interval(hours => ${PHOTO_PENDING_HOURS})) AS photos,
        (SELECT count(DISTINCT visit_id)::int FROM visit_rejection
          WHERE project_id = ${project.projectId}
            AND received_at > ${at} - interval '1 day' AND received_at <= ${at}) AS rejected,
        (SELECT count(*)::int FROM visit
          WHERE project_id = ${project.projectId}
            AND received_at > ${at} - interval '1 day' AND received_at <= ${at}) AS accepted`);
    return rows.rows[0];
  });
  const breaches: Breach[] = [];
  if (!row) return breaches;
  if (row.outbox_lag !== null && row.outbox_lag > OUTBOX_LAG_MINUTES) {
    breaches.push({
      threshold: "outbox_lag",
      project,
      value: row.outbox_lag,
      limit: OUTBOX_LAG_MINUTES,
    });
  }
  if (row.exports > 0) {
    breaches.push({ threshold: "export_stuck", project, value: row.exports, limit: 0 });
  }
  if (row.photos > 0) {
    breaches.push({ threshold: "photo_pending", project, value: row.photos, limit: 0 });
  }
  const uploads = row.rejected + row.accepted;
  if (uploads >= REJECTED_MIN_UPLOADS) {
    const share = Math.round((row.rejected * 1000) / uploads) / 10;
    if (share > REJECTED_SHARE_PERCENT) {
      breaches.push({
        threshold: "rejected_share",
        project,
        value: share,
        limit: REJECTED_SHARE_PERCENT,
      });
    }
  }
  return breaches;
}
