// Old photos for the demo of photo retention on staging (task 7.16, S7-3, ADR-0086): the demo
// visits upload their photos by the real clock (ADR-0077), so their term is a project's retention
// away. This moves the term of the oldest ones as if they had been uploaded earlier: a few days
// ahead — the reminder on the home page; in the past — the worker deletes them within the hour.
import { type AppDatabase, sql } from "@sfa/db";
import type { ProjectSettings } from "../projects/index.ts";

export interface ExpireDemoPhotos {
  /** Photos to move: the next to go first. */
  count: number;
  /** Days from `now` to their new term; zero or less — due already. */
  days: number;
  now: Date;
}

/**
 * Sets `expires_at` of the `count` photos of the project that go first and are not deleted, and
 * `uploaded_at` one retention term before it, so «taken before» of the reminder stays true.
 * Returns the photos moved and their term. Only for the demo tool: real photos keep their dates.
 */
export async function expireDemoPhotos(
  db: AppDatabase,
  settings: Pick<ProjectSettings, "photoRetentionMonths">,
  project: { tenantId: string; projectId: string },
  { count, days, now }: ExpireDemoPhotos,
): Promise<{ photos: number; expiresAt: Date }> {
  const expiresAt = new Date(now.getTime() + days * 86_400_000);
  const photos = await db.withContext(project, async (tx) => {
    const months = await settings.photoRetentionMonths(tx, project.projectId);
    if (months === undefined)
      throw new Error(`project ${project.projectId} not visible in its context`);
    const { rows } = await tx.execute<{ id: string }>(sql`
      WITH first AS (
        SELECT id FROM photo
         WHERE project_id = ${project.projectId} AND expires_at IS NOT NULL AND deleted_at IS NULL
         ORDER BY expires_at, id
         LIMIT ${count})
      UPDATE photo p
         SET expires_at = ${expiresAt.toISOString()}::timestamptz,
             uploaded_at = ${expiresAt.toISOString()}::timestamptz - make_interval(months => ${months})
        FROM first
       WHERE p.id = first.id AND p.project_id = ${project.projectId}
      RETURNING p.id`);
    return rows.length;
  });
  return { photos, expiresAt };
}
