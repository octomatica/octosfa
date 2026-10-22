// The BullMQ queue of exports in Valkey (ADR-0074 п. 3). The API writes a `report_export` row and
// knows nothing of Valkey; the dispatcher of the worker finds queued (and stalled running) exports
// with `report_export_pending` and adds a job per export, `jobId` = the export. A job lost with
// Valkey is added again from the row. The export worker runs the jobs one at a time.
import { type AppDatabase, sql } from "@sfa/db";
import { type Job, Queue, UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import type { ErrorReporter } from "../errors.ts";
import { errorCode } from "../marts/outbox.ts";
import type { PhotoFiles } from "../thumbs/files.ts";
import {
  EXPORT_MAX_RUNS,
  type ExportJob,
  type ExportLimits,
  ExportRefused,
  markFailed,
  runExport,
} from "./job.ts";

export const EXPORTS_QUEUE = "exports";

/** Attempts of a job; between them 30 s, 1 min. */
export const EXPORT_ATTEMPTS = EXPORT_MAX_RUNS;

/** A running export whose heartbeat is older is picked up again (job max 10 min + upload). */
export const STALE_SECONDS = 900;

export interface ExportQueue {
  /** Adds a job per export; an export whose job is still known to Valkey is not added twice. */
  add(jobs: readonly ExportJob[]): Promise<void>;
  close(): Promise<void>;
}

export interface ExportQueueOptions {
  attempts?: number;
  /** First pause before a retry; doubles. */
  backoffMs?: number;
}

export function createExportQueue(redisUrl: string, options: ExportQueueOptions = {}): ExportQueue {
  // Like the thumbnail queue: fail fast while Valkey is down, the next poll tries again.
  const connection = new Redis(redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 10_000,
  });
  connection.on("error", () => {});
  const queue = new Queue<ExportJob>(EXPORTS_QUEUE, { connection });
  queue.on("error", () => {});
  return {
    async add(jobs) {
      if (jobs.length === 0) return;
      await queue.waitUntilReady();
      await queue.addBulk(
        jobs.map((data) => ({
          name: "export",
          data,
          opts: {
            jobId: data.exportId,
            attempts: options.attempts ?? EXPORT_ATTEMPTS,
            backoff: { type: "exponential", delay: options.backoffMs ?? 30_000 },
            // The row keeps the outcome; a forgotten job is never added again for a done or failed
            // export (the dispatcher only adds queued and stalled ones).
            removeOnComplete: true,
            removeOnFail: true,
          },
        })),
      );
    },
    async close() {
      await queue.close();
      connection.disconnect();
    },
  };
}

export interface ExportWorkerDeps {
  redisUrl: string;
  db: AppDatabase;
  files: PhotoFiles;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  limits?: ExportLimits | undefined;
  /** Exports at once: a heavy query and an upload each; the staging server is small. */
  concurrency?: number;
  onBeat?: () => void;
}

export interface ExportWorker {
  ready(): Promise<void>;
  close(): Promise<void>;
}

export function startExportWorker(deps: ExportWorkerDeps): ExportWorker {
  const connection = new Redis(deps.redisUrl, { maxRetriesPerRequest: null });
  const worker = new Worker<ExportJob>(
    EXPORTS_QUEUE,
    async (job: Job<ExportJob>) => {
      const ids = { project: job.data.projectId, export: job.data.exportId };
      try {
        const result = await runExport(
          { db: deps.db, files: deps.files, limits: deps.limits, onBeat: deps.onBeat },
          job.data,
        );
        if (result.outcome === "stopped") {
          deps.logger.warn(ids, "exports: stopped after too many runs");
        }
        if (result.outcome === "done") {
          deps.logger.info(
            { ...ids, rows: result.count, missing: result.missing, bytes: result.sizeBytes },
            "exports: file ready",
          );
        }
        return result.outcome;
      } catch (err) {
        if (err instanceof ExportRefused) {
          await markFailed(deps.db, job.data, err.code);
          deps.logger.warn({ ...ids, code: err.code }, "exports: refused");
          throw new UnrecoverableError(err.code);
        }
        if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
          await markFailed(deps.db, job.data, "failed");
        }
        throw err;
      }
    },
    { connection, concurrency: deps.concurrency ?? 1 },
  );
  worker.on("failed", (job, err) => {
    if (!job || err instanceof UnrecoverableError) return;
    const ids = { project: job.data.projectId, export: job.data.exportId, code: errorCode(err) };
    if (job.attemptsMade < (job.opts.attempts ?? 1)) {
      deps.logger.warn({ ...ids, attempt: job.attemptsMade }, "exports: job failed, retry later");
      return;
    }
    deps.logger.error(ids, "exports: job failed");
    deps.errors?.captureJobError(err, {
      job: "exports",
      tenant: job.data.tenantId,
      project: job.data.projectId,
    });
  });
  let down = false;
  worker.on("error", (err) => {
    if (down) return;
    down = true;
    deps.logger.warn({ code: errorCode(err) }, "exports: queue connection problem");
  });
  connection.on("ready", () => {
    down = false;
  });
  return {
    ready: async () => {
      await worker.waitUntilReady();
    },
    async close() {
      await worker.close();
      connection.disconnect();
    },
  };
}

export interface ExportDispatcherDeps {
  db: AppDatabase;
  queue: Pick<ExportQueue, "add">;
  logger: Logger;
  /** How often the table is looked at (and at start). */
  pollMs?: number;
  staleSeconds?: number;
}

export interface ExportDispatcher {
  /** One look now: queued and stalled exports go to the queue. Returns how many. */
  dispatch(): Promise<number>;
  stop(): Promise<void>;
}

/**
 * Finds exports to run without a context (ids only) and queues them; first at start, so jobs lost
 * with Valkey or a restart are picked up, then every `pollMs`.
 */
export function startExportDispatcher(deps: ExportDispatcherDeps): ExportDispatcher {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<number> | undefined;
  let stopped = false;
  let failing = false;
  const dispatch = async () => {
    const rows = await deps.db.withContext(
      {},
      async (tx) =>
        (
          await tx.execute<{ tenant_id: string; project_id: string; id: string }>(
            sqlPending(deps.staleSeconds ?? STALE_SECONDS),
          )
        ).rows,
    );
    await deps.queue.add(
      rows.map((r) => ({ tenantId: r.tenant_id, projectId: r.project_id, exportId: r.id })),
    );
    return rows.length;
  };
  const tick = async () => {
    try {
      running = dispatch();
      await running;
      failing = false;
    } catch (err) {
      // One line per outage: Valkey or Postgres is down, the next poll tries again.
      if (!failing) deps.logger.warn({ code: errorCode(err) }, "exports: cannot queue exports");
      failing = true;
    } finally {
      running = undefined;
      if (!stopped) timer = setTimeout(() => void tick(), deps.pollMs ?? 2_000);
    }
  };
  void tick();
  return {
    dispatch,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running?.catch(() => 0);
    },
  };
}

const sqlPending = (staleSeconds: number) =>
  sql`SELECT * FROM report_export_pending(50, ${staleSeconds})`;
