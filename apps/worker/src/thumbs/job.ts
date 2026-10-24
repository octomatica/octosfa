// One thumbnail job (ADR-0067 п. 2): read the photo's mart row, fetch the original, check its
// SHA-256 (ADR-0020), store the 400 px thumbnail next to it and mark the row. Idempotent: a row
// that has a thumbnail is left alone, so a repeated job does nothing.
import { createHash } from "node:crypto";
import { type AppDatabase, sql } from "@sfa/db";
import { type ProjectContext, projectLock } from "../marts/outbox.ts";
import type { PhotoFiles } from "./files.ts";
import { renderThumbnail, thumbKey } from "./image.ts";

/** What a job carries: ids only — a photo of a visit, or a photo of a chat (ADR-0106 п. 7). */
export type ThumbJob = VisitThumbJob | ChatThumbJob;

export interface VisitThumbJob extends ProjectContext {
  photoId: string;
}

export interface ChatThumbJob extends ProjectContext {
  chatAttachmentId: string;
}

export type ThumbOutcome =
  /** The thumbnail is stored and the row marked. */
  | "made"
  /** The row already has a thumbnail. */
  | "exists"
  /** No row: the photo is not uploaded or no longer in its visit. */
  | "not_in_marts"
  /** A photo of a chat: no uploaded photo with this id in the project. */
  | "no_attachment"
  /** No original in storage. */
  | "file_missing"
  /** The photo is deleted by retention (ADR-0086): no thumbnail is made after its files are gone. */
  | "deleted";

export interface ThumbResult {
  outcome: ThumbOutcome;
  /** The file differs from the SHA-256 checked at `complete` (only with `made`). */
  sha256Mismatch: boolean;
}

export async function makeThumbnail(
  db: AppDatabase,
  files: PhotoFiles,
  job: VisitThumbJob,
): Promise<ThumbResult> {
  const context = { tenantId: job.tenantId, projectId: job.projectId };
  const [row] = await db.withContext(
    context,
    async (tx) =>
      (
        await tx.execute<{
          storage_key: string;
          has_thumb: boolean;
          deleted: boolean;
          sha256: string | null;
        }>(sql`
          SELECT fp.storage_key, fp.thumb_at IS NOT NULL AS has_thumb,
                 fp.deleted_at IS NOT NULL AS deleted, p.sha256
            FROM rpt.fact_photo fp
            LEFT JOIN photo p ON p.id = fp.photo_id AND p.local_date = fp.visit_date
           WHERE fp.photo_id = ${job.photoId}`)
      ).rows,
    { accessMode: "read only" },
  );
  if (row === undefined) return { outcome: "not_in_marts", sha256Mismatch: false };
  if (row.deleted) return { outcome: "deleted", sha256Mismatch: false };
  if (row.has_thumb) return { outcome: "exists", sha256Mismatch: false };
  const original = await files.get(row.storage_key);
  if (original === undefined) return { outcome: "file_missing", sha256Mismatch: false };
  const sha256 = createHash("sha256").update(original).digest("hex");
  const mismatch = row.sha256 !== null && row.sha256 !== sha256;
  await files.put(thumbKey(row.storage_key), await renderThumbnail(original));
  // Under the project's mart lock (waiting): a refresh of the visit in the same moment deletes and
  // inserts the row, and the mark must land on the row that stays.
  await db.withContext(context, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${projectLock(job.projectId)})`);
    await tx.execute(sql`
      UPDATE rpt.fact_photo SET thumb_at = now(), sha256_mismatch = ${mismatch}
       WHERE photo_id = ${job.photoId}`);
  });
  return { outcome: "made", sha256Mismatch: mismatch };
}

/**
 * The thumbnail of a photo of a chat (ADR-0106 п. 7): read the attachment, store `_400` next to the
 * original, set `thumb_at`. Idempotent: an attachment with a thumbnail is left alone. Not a photo,
 * not uploaded, another project — `no_attachment`; deleted by retention or with its message —
 * `deleted`.
 */
export async function makeChatThumbnail(
  db: AppDatabase,
  files: PhotoFiles,
  job: ChatThumbJob,
): Promise<ThumbOutcome> {
  const context = { tenantId: job.tenantId, projectId: job.projectId };
  const [row] = await db.withContext(
    context,
    async (tx) =>
      (
        await tx.execute<{ storage_key: string; has_thumb: boolean; deleted: boolean }>(sql`
          SELECT storage_key, thumb_at IS NOT NULL AS has_thumb,
                 (deleted_at IS NOT NULL OR expires_at <= now()) AS deleted
            FROM chat_attachment
           WHERE id = ${job.chatAttachmentId} AND kind = 'photo' AND uploaded_at IS NOT NULL`)
      ).rows,
    { accessMode: "read only" },
  );
  if (row === undefined) return "no_attachment";
  if (row.deleted) return "deleted";
  if (row.has_thumb) return "exists";
  const original = await files.get(row.storage_key);
  if (original === undefined) return "file_missing";
  await files.put(thumbKey(row.storage_key), await renderThumbnail(original));
  await db.withContext(context, async (tx) => {
    await tx.execute(sql`
      UPDATE chat_attachment SET thumb_at = now()
       WHERE id = ${job.chatAttachmentId} AND thumb_at IS NULL AND deleted_at IS NULL`);
  });
  return "made";
}

/** Photos of the project in the marts without a thumbnail, not deleted by retention (`--thumbs`). */
export async function photosWithoutThumbnail(
  db: AppDatabase,
  project: ProjectContext,
  from?: string,
): Promise<string[]> {
  return db.withContext(
    project,
    async (tx) =>
      (
        await tx.execute<{ photo_id: string }>(sql`
          SELECT photo_id FROM rpt.fact_photo
           WHERE thumb_at IS NULL AND deleted_at IS NULL
             ${from === undefined ? sql`` : sql`AND visit_date >= ${from}::date`}
           ORDER BY visit_date, photo_id`)
      ).rows.map((r) => r.photo_id),
    { accessMode: "read only" },
  );
}
