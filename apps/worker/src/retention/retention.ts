// Retention (task 7.4, RFC-0 «Масштаб», RFC-5 «Хранение», ADR-0086): photo files past `expires_at`
// and service rows past their term. The rows of photos stay with `deleted_at`, so visits and reports
// keep their counts. Runs per project as sfa_app with its context, like the marts (ADR-0064), and
// only from the database: a repeat after a crash finds exactly what is still due.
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
/** Г2: a row of `report_export` stays 30 days after its file expired. */
export const EXPORT_ROW_DAYS = 30;
/** Г2: rejected visit uploads are kept 12 months. */
export const REJECTION_MONTHS = 12;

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
  /** Projects where something failed: the next run tries them again. */
  failed: number;
}

/** One run over every project. A failure of one project does not stop the others. */
export async function runRetention(deps: RetentionDeps): Promise<RetentionResult> {
  const now = (deps.now ?? (() => new Date()))();
  const total: RetentionResult = { photos: 0, examples: 0, exports: 0, rejections: 0, failed: 0 };
  for (const project of await projectContexts(deps.db)) {
    try {
      if (deps.files) {
        total.photos += await deletePhotos(deps.db, deps.files, project, now);
        total.examples += await deleteExamples(deps.db, deps.files, project, now);
      }
      const rows = await deleteServiceRows(deps.db, project, now);
      total.exports += rows.exports;
      total.rejections += rows.rejections;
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
  if (total.photos + total.examples + total.exports + total.rejections + total.failed > 0) {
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
