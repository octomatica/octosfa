// One export (ADR-0076 п. 3): read the row, mark it running, write the file to the photo bucket
// under `exports/{project}/{yyyy}/{mm}/{export}.xlsx|.zip`, mark it done with the key and size.
// Idempotent: a done, failed or expired export is left alone, and a repeated run writes the same
// key again. The row is the source of truth; the Valkey job only carries ids.
import { PassThrough } from "node:stream";
import { type AppDatabase, type ReportExportJob, sql } from "@sfa/db";
import type { ProjectContext } from "../marts/outbox.ts";
import type { PhotoFiles } from "../thumbs/files.ts";
import { type ExportLocale, TooManyRowsError, writeExcel, XLSX_TYPE } from "./excel.ts";
import { isTimeout, withCursor } from "./query.ts";
import { type PhotoRow, writeZip, ZIP_TYPE } from "./zip.ts";

/** What a job of the queue carries: ids only. */
export interface ExportJob extends ProjectContext {
  exportId: string;
}

export interface ExportLimits {
  /** RFC-5: an export runs up to 10 minutes. */
  timeoutMs: number;
  /** Rows per FETCH of the cursor. */
  batch: number;
  /** How often progress (and the heartbeat) is written at most. */
  progressMs: number;
}

export const EXPORT_LIMITS: ExportLimits = { timeoutMs: 600_000, batch: 2_000, progressMs: 1_000 };

/** A failure that a retry cannot fix: the export is marked failed with `code` at once. */
export class ExportRefused extends Error {
  readonly code: "too_many_rows" | "too_heavy";
  constructor(code: "too_many_rows" | "too_heavy") {
    super(`export refused: ${code}`);
    this.code = code;
  }
}

export type ExportOutcome =
  | { outcome: "done"; key: string; sizeBytes: number; count: number; missing: number }
  /** Done, failed, expired or gone: nothing to do. */
  | { outcome: "skipped" }
  /** Its runs were used up (EXPORT_MAX_RUNS): marked failed `stopped` now. */
  | { outcome: "stopped" };

/**
 * Runs of one export at most, whoever started them: retries of the queue and runs the dispatcher
 * starts again after a crash (a process killed during the export, e.g. out of memory, never gets
 * to mark it failed). The next pickup of an export that has used them marks it failed `stopped`.
 */
export const EXPORT_MAX_RUNS = 3;

interface Row extends Record<string, unknown> {
  /** `orders` — the orders of the admin list (task O.10, ADR-0136): an Excel job as a report's. */
  kind: "excel" | "zip" | "orders";
  status: string;
  attempts: number;
  job: ReportExportJob;
  locale: ExportLocale;
  created_at: Date;
  expired: boolean;
}

/** `exports/{project}/{yyyy}/{mm}/{export}.{ext}` by the month the export was created (UTC). */
export function exportKey(projectId: string, exportId: string, createdAt: Date, ext: string) {
  const yyyy = createdAt.getUTCFullYear();
  const mm = String(createdAt.getUTCMonth() + 1).padStart(2, "0");
  return `exports/${projectId}/${yyyy}/${mm}/${exportId}.${ext}`;
}

export interface ExportDeps {
  db: AppDatabase;
  files: PhotoFiles;
  limits?: ExportLimits | undefined;
  /** Health beat of the process. */
  onBeat?: (() => void) | undefined;
}

export async function runExport(deps: ExportDeps, job: ExportJob): Promise<ExportOutcome> {
  const { db } = deps;
  const limits = deps.limits ?? EXPORT_LIMITS;
  const project = { tenantId: job.tenantId, projectId: job.projectId };
  const [row] = await db.withContext(project, async (tx) => {
    const rows = (
      await tx.execute<Row>(sql`
        SELECT kind, status, attempts, job, locale, created_at, expires_at <= now() AS expired
          FROM report_export WHERE id = ${job.exportId}`)
    ).rows;
    const pending =
      rows[0] !== undefined && (rows[0].status === "queued" || rows[0].status === "running");
    if (pending && rows[0] !== undefined && rows[0].attempts >= EXPORT_MAX_RUNS) {
      await tx.execute(sql`
        UPDATE report_export
           SET status = 'failed', error = 'stopped', finished_at = now(), updated_at = now()
         WHERE id = ${job.exportId}`);
      return [{ ...rows[0], status: "stopped" }];
    }
    if (pending) {
      await tx.execute(sql`
        UPDATE report_export
           SET status = 'running', started_at = now(), updated_at = now(), done_count = 0,
               attempts = attempts + 1
         WHERE id = ${job.exportId}`);
    }
    return rows;
  });
  if (row?.status === "stopped") return { outcome: "stopped" };
  if (row === undefined || row.expired || row.status === "done" || row.status === "failed") {
    return { outcome: "skipped" };
  }
  const started = Date.now();
  let lastWrite = 0;
  const progress = async (done: number, force = false) => {
    deps.onBeat?.();
    if (!force && Date.now() - lastWrite < limits.progressMs) return;
    lastWrite = Date.now();
    await db.withContext(project, (tx) =>
      tx.execute(sql`
        UPDATE report_export SET done_count = ${done}, updated_at = now()
         WHERE id = ${job.exportId} AND status = 'running'`),
    );
  };
  // A heartbeat while a heavy query has not given its first rows yet.
  const heartbeat = setInterval(() => {
    void db
      .withContext(project, (tx) =>
        tx.execute(sql`
          UPDATE report_export SET updated_at = now()
           WHERE id = ${job.exportId} AND status = 'running'`),
      )
      .catch(() => {});
  }, 60_000);
  try {
    const ext = row.kind === "zip" ? "zip" : "xlsx";
    const key = exportKey(job.projectId, job.exportId, new Date(row.created_at), ext);
    const written =
      row.job.kind === "excel"
        ? await excelFile(deps, project, row.job, row.locale, key, limits, started, progress)
        : await zipFile(deps, project, row.job, key, limits, progress);
    await db.withContext(project, (tx) =>
      tx.execute(sql`
        UPDATE report_export
           SET status = 'done', storage_key = ${key}, size_bytes = ${written.sizeBytes},
               done_count = ${written.count}, finished_at = now(), updated_at = now()
         WHERE id = ${job.exportId}`),
    );
    return { outcome: "done", key, ...written };
  } catch (err) {
    if (err instanceof TooManyRowsError) throw new ExportRefused("too_many_rows");
    if (isTimeout(err)) throw new ExportRefused("too_heavy");
    throw err;
  } finally {
    clearInterval(heartbeat);
  }
}

/** Marks the export failed with `code` (a refusal, or the last attempt). */
export async function markFailed(db: AppDatabase, job: ExportJob, code: string): Promise<void> {
  await db.withContext({ tenantId: job.tenantId, projectId: job.projectId }, (tx) =>
    tx.execute(sql`
      UPDATE report_export
         SET status = 'failed', error = ${code}, finished_at = now(), updated_at = now()
       WHERE id = ${job.exportId} AND status IN ('queued', 'running')`),
  );
}

async function excelFile(
  deps: ExportDeps,
  project: ProjectContext,
  job: Extract<ReportExportJob, { kind: "excel" }>,
  locale: ExportLocale,
  key: string,
  limits: ExportLimits,
  started: number,
  progress: (done: number, force?: boolean) => Promise<void>,
) {
  const out = new PassThrough();
  const upload = deps.files.upload(key, XLSX_TYPE, out);
  // An upload that fails stops the query instead of filling memory.
  let uploadError: unknown;
  upload.catch((err) => {
    uploadError = err;
  });
  try {
    const count = await writeExcel(
      {
        // A sheet per view; each reads its stored query through its own cursor (and transaction).
        sheets: job.sheets.map((sheet) => ({
          name: sheet.name,
          columns: sheet.columns,
          labelled: sheet.labelled,
          read: (write) =>
            withCursor(
              deps.db,
              project,
              sheet.query,
              { batch: limits.batch, timeoutMs: limits.timeoutMs },
              (next) =>
                write(async () => {
                  if (uploadError !== undefined) throw uploadError;
                  // RFC-5: 10 minutes for the whole file, whatever the number of sheets.
                  if (Date.now() - started > limits.timeoutMs) throw new ExportRefused("too_heavy");
                  return next();
                }),
            ),
        })),
        maxRows: job.maxRows,
        timezone: job.timezone,
        parameters: job.parameters,
        locale,
        onRows: (rows) => progress(rows),
      },
      out,
    );
    const sizeBytes = await upload;
    return { sizeBytes, count, missing: 0 };
  } catch (err) {
    out.destroy(err as Error);
    await upload.catch(() => {});
    throw err;
  }
}

async function zipFile(
  deps: ExportDeps,
  project: ProjectContext,
  job: Extract<ReportExportJob, { kind: "zip" }>,
  key: string,
  limits: ExportLimits,
  progress: (done: number, force?: boolean) => Promise<void>,
) {
  const photos = await withCursor(
    deps.db,
    project,
    job.query,
    { batch: job.maxPhotos, timeoutMs: limits.timeoutMs },
    async (next) => (await next()) as unknown as PhotoRow[],
  );
  const archive = writeZip({
    photos: photos.slice(0, job.maxPhotos),
    open: (storageKey) => deps.files.stream(storageKey),
    onPhoto: (done) => progress(done),
  });
  const upload = deps.files.upload(key, ZIP_TYPE, archive.output as AsyncIterable<Uint8Array>);
  try {
    const [{ packed, missing }, sizeBytes] = await Promise.all([archive.done, upload]);
    return { sizeBytes, count: packed, missing };
  } catch (err) {
    // A failed upload stops the archive and closes the photo being read from storage; a failed
    // archive has already destroyed its output, and the upload aborts. Both settle before retry.
    archive.abort(err as Error);
    await Promise.allSettled([archive.done, upload]);
    throw err;
  }
}
