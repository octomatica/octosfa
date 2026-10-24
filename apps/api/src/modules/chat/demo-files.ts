// Files of the messenger due now, for the demo of C-8 on staging (task M.12, ADR-0115): the demo
// conversation (src/demo-chats.ts) uploads by the real clock, so no file is near its term; this
// moves the term of the first files of the project, as if they were older. The worker's retention
// then deletes them within the hour and the chats show «Deleted after the storage period».
import { type AppDatabase, sql } from "@sfa/db";

export interface ExpireDemoChatFiles {
  /** Only these attachments; unset — the first [count] files of sent messages by upload time. */
  ids?: readonly string[] | undefined;
  /** Only photos or only files; unset — both. */
  kind?: "photo" | "file" | undefined;
  count: number;
  /** The new term: in this many days from [now] (0 — due now). */
  days: number;
  now: Date;
}

export async function expireDemoChatFiles(
  db: AppDatabase,
  project: { tenantId: string; projectId: string },
  { ids, kind, count, days, now }: ExpireDemoChatFiles,
): Promise<{ files: number; expiresAt: Date }> {
  const expiresAt = new Date(now.getTime() + days * 86_400_000);
  if (ids?.length === 0) return { files: 0, expiresAt };
  const files = await db.withContext(project, async (tx) => {
    const only =
      ids === undefined
        ? sql``
        : sql`AND id IN (${sql.join(
            ids.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})`;
    const { rows } = await tx.execute<{ id: string }>(sql`
      WITH first AS (
        SELECT id FROM chat_attachment
         WHERE project_id = ${project.projectId} AND message_id IS NOT NULL
           AND deleted_at IS NULL ${only}
           ${kind === undefined ? sql`` : sql`AND kind = ${kind}`}
         ORDER BY uploaded_at NULLS LAST, id
         LIMIT ${count})
      UPDATE chat_attachment a
         SET expires_at = ${expiresAt.toISOString()}::timestamptz
        FROM first
       WHERE a.id = first.id AND a.project_id = ${project.projectId}
      RETURNING a.id`);
    return rows.length;
  });
  return { files, expiresAt };
}
