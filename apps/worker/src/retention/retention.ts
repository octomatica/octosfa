// Retention (task 7.4, RFC-0 «Масштаб», RFC-5 «Хранение», ADR-0086): photo files past `expires_at`
// and service rows past their term; messages and files of the messenger past theirs (task M.6,
// ADR-0100 п. 7, ADR-0104); push tokens no app saved for 60 days (ADR-0116 п. 3); points of the
// location log past the term of their project (task L.4, ADR-0124 п. 10). The rows of
// photos stay with `deleted_at`, so visits and reports keep their counts. Runs per project as
// sfa_app with its context, like the marts (ADR-0064), and only from the database: a repeat after
// a crash finds exactly what is still due.
import { type AppDatabase, lockChangeSeq, sql } from "@sfa/db";
import type { Logger } from "pino";
import type { ErrorReporter } from "../errors.ts";
import { errorCode, type ProjectContext, projectLock } from "../marts/outbox.ts";
import { projectContexts } from "../marts/rebuild.ts";
import { refreshPhotos, uuids } from "../marts/refresh.ts";
import type { PhotoFiles } from "../thumbs/files.ts";
import { thumbKey } from "../thumbs/image.ts";

/** Photos deleted per transaction: files first, then their rows (ADR-0086 п. 3). */
export const PHOTO_BATCH = 200;
/** Messages cleared per transaction (ADR-0104 п. 4). */
export const MESSAGE_BATCH = 1000;
/** Points of the location log deleted per transaction (ADR-0124 п. 10). */
export const LOCATION_BATCH = 5000;
/** Г2: a row of `report_export` stays 30 days after its file expired. */
export const EXPORT_ROW_DAYS = 30;
/** Г2: rejected visit uploads are kept 12 months. */
export const REJECTION_MONTHS = 12;
/** Push tokens the app has not saved for this long are cleared (ADR-0116 п. 3). */
export const PUSH_TOKEN_DAYS = 60;

export interface RetentionDeps {
  db: AppDatabase;
  /** Unset: no photo storage, files are not deleted (their rows stay due). */
  files: PhotoFiles | undefined;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  now?: () => Date;
}

export interface RetentionResult {
  photos: number;
  examples: number;
  exports: number;
  rejections: number;
  /** Messages of the messenger whose text was cleared. */
  messages: number;
  /** Photos and files of the messenger whose objects were deleted. */
  chatFiles: number;
  /** Push tokens of devices that stopped saving them. */
  pushTokens: number;
  /** Points of the location log older than the term of their project. */
  locationPoints: number;
  /** Projects where something failed: the next run tries them again. */
  failed: number;
}

/** One run over every project. A failure of one project does not stop the others. */
export async function runRetention(deps: RetentionDeps): Promise<RetentionResult> {
  const now = (deps.now ?? (() => new Date()))();
  const total: RetentionResult = {
    photos: 0,
    examples: 0,
    exports: 0,
    rejections: 0,
    messages: 0,
    chatFiles: 0,
    pushTokens: 0,
    locationPoints: 0,
    failed: 0,
  };
  // Tokens live on `device`, outside any project: one call for all (migration 0043).
  try {
    total.pushTokens = await expirePushTokens(deps.db);
  } catch (err) {
    total.failed += 1;
    deps.logger.error({ code: errorCode(err) }, "retention: push tokens failed");
    deps.errors?.captureJobError(err, { job: "retention.push_tokens" });
  }
  for (const project of await projectContexts(deps.db)) {
    try {
      if (deps.files) {
        total.photos += await deletePhotos(deps.db, deps.files, project, now);
        total.examples += await deleteExamples(deps.db, deps.files, project, now);
      }
      // Messages first: an expired message makes its files due, and they go in the same run.
      total.messages += await clearMessages(deps.db, project, now);
      if (deps.files) total.chatFiles += await deleteChatFiles(deps.db, deps.files, project, now);
      const rows = await deleteServiceRows(deps.db, project, now);
      total.exports += rows.exports;
      total.rejections += rows.rejections;
      total.locationPoints += await deleteLocationPoints(deps.db, project, now);
    } catch (err) {
      total.failed += 1;
      deps.logger.error(
        { project_id: project.projectId, code: errorCode(err) },
        "retention: project failed",
      );
      deps.errors?.captureJobError(err, {
        job: "retention",
        tenant: project.tenantId,
        project: project.projectId,
      });
    }
  }
  if (Object.values(total).some((n) => n > 0)) {
    deps.logger.info({ ...total }, "retention: done");
  }
  return total;
}

/**
 * Photos of visits and task results past `expires_at`: their files and thumbnails go first, then
 * the rows are marked and their `fact_photo` rows rewritten. A crash in between leaves the rows
 * due, and the repeat deletes files that are already gone — nothing else. The mark does not check
 * `expires_at` again: once the file is gone, a retention extended meanwhile cannot bring it back.
 */
async function deletePhotos(
  db: AppDatabase,
  files: PhotoFiles,
  project: ProjectContext,
  now: Date,
): Promise<number> {
  let deleted = 0;
  for (;;) {
    const due = await db.withContext(project, async (tx) => {
      const rows = await tx.execute<{ id: string; storage_key: string }>(sql`
        SELECT id, storage_key FROM photo
         WHERE project_id = ${project.projectId} AND expires_at <= ${now.toISOString()}::timestamptz
           AND deleted_at IS NULL
         ORDER BY expires_at, id
         LIMIT ${PHOTO_BATCH}`);
      return rows.rows;
    });
    if (due.length === 0) return deleted;
    await files.remove(due.flatMap((p) => [p.storage_key, thumbKey(p.storage_key)]));
    const ids = due.map((p) => p.id);
    await db.withContext(project, async (tx) => {
      // The marts' lock (ADR-0064): no event of the project rewrites these rows meanwhile.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${projectLock(project.projectId)})`);
      await tx.execute(sql`
        UPDATE photo SET deleted_at = ${now.toISOString()}::timestamptz
         WHERE id = ANY(${uuids(ids)}) AND deleted_at IS NULL`);
      await refreshPhotos(tx, ids);
    });
    deleted += due.length;
    if (due.length < PHOTO_BATCH) return deleted;
  }
}

/** Example photos of tasks (ADR-0054) past their term, the same way; tasks are synchronised. */
async function deleteExamples(
  db: AppDatabase,
  files: PhotoFiles,
  project: ProjectContext,
  now: Date,
): Promise<number> {
  let deleted = 0;
  for (;;) {
    const due = await db.withContext(project, async (tx) => {
      const rows = await tx.execute<{ id: string; storage_key: string }>(sql`
        SELECT id, example_photo_storage_key AS storage_key FROM visit_task
         WHERE project_id = ${project.projectId}
           AND example_photo_expires_at <= ${now.toISOString()}::timestamptz
           AND example_photo_deleted_at IS NULL
         ORDER BY example_photo_expires_at, id
         LIMIT ${PHOTO_BATCH}`);
      return rows.rows;
    });
    if (due.length === 0) return deleted;
    await files.remove(due.map((t) => t.storage_key));
    await db.withContext(project, async (tx) => {
      // A writer of a synchronised table takes the project's `change_seq` lock first (ADR-0019).
      await lockChangeSeq(tx, project.projectId);
      await tx.execute(sql`
        UPDATE visit_task SET example_photo_deleted_at = ${now.toISOString()}::timestamptz
         WHERE id = ANY(${uuids(due.map((t) => t.id))}) AND example_photo_deleted_at IS NULL`);
    });
    deleted += due.length;
    if (due.length < PHOTO_BATCH) return deleted;
  }
}

/**
 * Messages of the messenger past `expires_at` (ADR-0100 п. 7): the text and the card go, the row
 * stays with `deleted_at` — the chat shows «Message deleted» and the numbers of the history do not
 * move. Their photos and files expire at the same moment, so `deleteChatFiles` takes them next. The
 * open chats are not told: a client sees it when it reads the history again (ADR-0104 п. 4).
 */
async function clearMessages(db: AppDatabase, project: ProjectContext, now: Date): Promise<number> {
  const at = sql`${now.toISOString()}::timestamptz`;
  let cleared = 0;
  for (;;) {
    const count = await db.withContext(project, async (tx) => {
      const { rows } = await tx.execute<{ id: string }>(sql`
        UPDATE chat_message m SET text = '', entity_kind = NULL, entity_id = NULL, deleted_at = ${at}
          FROM (SELECT id FROM chat_message
                 WHERE project_id = ${project.projectId} AND expires_at <= ${at}
                   AND deleted_at IS NULL
                 ORDER BY expires_at, id
                 LIMIT ${MESSAGE_BATCH}
                   FOR UPDATE SKIP LOCKED) due
         WHERE m.id = due.id
        RETURNING m.id`);
      if (rows.length > 0) {
        await tx.execute(sql`
          UPDATE chat_attachment SET expires_at = ${at}
           WHERE message_id = ANY(${uuids(rows.map((r) => r.id))})
             AND deleted_at IS NULL AND expires_at > ${at}`);
      }
      return rows.length;
    });
    cleared += count;
    if (count < MESSAGE_BATCH) return cleared;
  }
}

/**
 * Photos and files of the messenger past `expires_at` (ADR-0100 п. 7), sent or not: the objects go
 * first — a photo with its thumbnail `_400` — then the rows are marked; the chat shows «Deleted by
 * retention policy» in their place. A crash in between leaves the rows due, as for photos.
 */
async function deleteChatFiles(
  db: AppDatabase,
  files: PhotoFiles,
  project: ProjectContext,
  now: Date,
): Promise<number> {
  let deleted = 0;
  for (;;) {
    const due = await db.withContext(project, async (tx) => {
      const rows = await tx.execute<{ id: string; storage_key: string; kind: string }>(sql`
        SELECT id, storage_key, kind FROM chat_attachment
         WHERE project_id = ${project.projectId} AND expires_at <= ${now.toISOString()}::timestamptz
           AND deleted_at IS NULL
         ORDER BY expires_at, id
         LIMIT ${PHOTO_BATCH}`);
      return rows.rows;
    });
    if (due.length === 0) return deleted;
    await files.remove(
      due.flatMap((f) =>
        f.kind === "photo" ? [f.storage_key, thumbKey(f.storage_key)] : [f.storage_key],
      ),
    );
    await db.withContext(project, async (tx) => {
      await tx.execute(sql`
        UPDATE chat_attachment SET deleted_at = ${now.toISOString()}::timestamptz
         WHERE id = ANY(${uuids(due.map((f) => f.id))}) AND deleted_at IS NULL`);
    });
    deleted += due.length;
    if (due.length < PHOTO_BATCH) return deleted;
  }
}

async function expirePushTokens(db: AppDatabase): Promise<number> {
  return db.withContext({}, async (tx) => {
    const { rows } = await tx.execute<{ n: number }>(
      sql`SELECT push_tokens_expire(${PUSH_TOKEN_DAYS}) AS n`,
    );
    return rows[0]?.n ?? 0;
  });
}

/** Г2: rows of exports 30 days after their file expired, rejected uploads after 12 months. */
async function deleteServiceRows(
  db: AppDatabase,
  project: ProjectContext,
  now: Date,
): Promise<{ exports: number; rejections: number }> {
  return db.withContext(project, async (tx) => {
    const at = sql`${now.toISOString()}::timestamptz`;
    const exports = await tx.execute(sql`
      DELETE FROM report_export
       WHERE project_id = ${project.projectId}
         AND expires_at < ${at} - make_interval(days => ${EXPORT_ROW_DAYS})`);
    const rejections = await tx.execute(sql`
      DELETE FROM visit_rejection
       WHERE project_id = ${project.projectId}
         AND received_at < ${at} - make_interval(months => ${REJECTION_MONTHS})`);
    return { exports: exports.rowCount ?? 0, rejections: rejections.rowCount ?? 0 };
  });
}

/**
 * Points of the location log measured longer ago than `location_retention_days` of the project
 * (ADR-0124 п. 10), by the index `(project_id, measured_at)`. The term is read in each batch: a
 * term shortened meanwhile applies at once, a longer one does not bring deleted points back. With
 * the log switched off the points still go by their term. Visits keep their own coordinates.
 */
async function deleteLocationPoints(
  db: AppDatabase,
  project: ProjectContext,
  now: Date,
): Promise<number> {
  let deleted = 0;
  for (;;) {
    const count = await db.withContext(project, async (tx) => {
      const result = await tx.execute(sql`
        DELETE FROM location_point
         WHERE id IN (
           SELECT l.id FROM location_point l, project p
            WHERE p.id = ${project.projectId} AND l.project_id = p.id
              AND l.measured_at < ${now.toISOString()}::timestamptz
                                  - make_interval(days => p.location_retention_days)
            ORDER BY l.measured_at
            LIMIT ${LOCATION_BATCH})`);
      return result.rowCount ?? 0;
    });
    deleted += count;
    if (count < LOCATION_BATCH) return deleted;
  }
}

export interface RetentionSchedule {
  /** When the last run ended, failed or not (ms since epoch); the start of the schedule before. */
  lastRun(): number;
  /** Stops the timer and waits for a running pass. */
  stop(): Promise<void>;
}

/** Runs retention now and then every `intervalMs`; a failed run is logged, the next one retries. */
export function startRetention(deps: RetentionDeps, intervalMs: number): RetentionSchedule {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<unknown> | undefined;
  let stopped = false;
  let lastRun = Date.now();
  const tick = async () => {
    try {
      running = runRetention(deps);
      await running;
    } catch (err) {
      deps.logger.warn({ code: errorCode(err) }, "retention: run failed");
    } finally {
      running = undefined;
      lastRun = Date.now();
      if (!stopped) timer = setTimeout(() => void tick(), intervalMs);
    }
  };
  void tick();
  return {
    lastRun: () => lastRun,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running?.catch(() => undefined);
    },
  };
}
