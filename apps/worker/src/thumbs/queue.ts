// The BullMQ queue of thumbnails in Valkey (RFC-3, ADR-0066 п. 1–2): the mart worker adds a job per
// completed photo, `rebuild-reports --thumbs` adds the missing ones, the thumbnail worker runs them.
// Jobs carry ids only and can be made again from the database: Valkey has no point-in-time recovery.
import type { AppDatabase } from "@sfa/db";
import { type Job, Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import type { ErrorReporter } from "../errors.ts";
import type { ProjectContext } from "../marts/outbox.ts";
import { errorCode } from "../marts/outbox.ts";
import type { PhotoFiles } from "./files.ts";
import { makeThumbnail, type ThumbJob } from "./job.ts";

export const THUMBS_QUEUE = "thumbs";

/** Attempts of a job; between them 30 s, 1 min, 2 min, 4 min. */
export const THUMB_ATTEMPTS = 5;

export interface ThumbQueue {
  /** Adds a job per photo of the project; a photo whose job is still queued is not added twice. */
  add(project: ProjectContext, photoIds: readonly string[]): Promise<void>;
  close(): Promise<void>;
}

/** BullMQ needs `maxRetriesPerRequest: null` for the blocking connection of a worker. */
const connect = (redisUrl: string) => new Redis(redisUrl, { maxRetriesPerRequest: null });

export function createThumbQueue(redisUrl: string): ThumbQueue {
  const connection = connect(redisUrl);
  const queue = new Queue<ThumbJob>(THUMBS_QUEUE, { connection });
  return {
    async add(project, photoIds) {
      if (photoIds.length === 0) return;
      await queue.addBulk(
        photoIds.map((photoId) => ({
          name: "thumb",
          data: { tenantId: project.tenantId, projectId: project.projectId, photoId },
          opts: {
            jobId: photoId,
            attempts: THUMB_ATTEMPTS,
            backoff: { type: "exponential", delay: 30_000 },
            // A done job is forgotten, so a later `--thumbs` may add the photo again; a failed one
            // stays a week for a look in Valkey.
            removeOnComplete: true,
            removeOnFail: { age: 7 * 24 * 3600 },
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

export interface ThumbWorkerDeps {
  redisUrl: string;
  db: AppDatabase;
  files: PhotoFiles;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  /** Jobs at once: sharp is CPU-bound and the staging server is small. */
  concurrency?: number;
  /** Health beat of the process. */
  onBeat?: () => void;
}

export interface ThumbWorker {
  /** Resolves when the worker is connected and takes jobs. */
  ready(): Promise<void>;
  close(): Promise<void>;
}

export function startThumbWorker(deps: ThumbWorkerDeps): ThumbWorker {
  const connection = connect(deps.redisUrl);
  const worker = new Worker<ThumbJob>(
    THUMBS_QUEUE,
    async (job: Job<ThumbJob>) => {
      const result = await makeThumbnail(deps.db, deps.files, job.data);
      deps.onBeat?.();
      const ids = { project: job.data.projectId, photo: job.data.photoId };
      if (result.outcome === "file_missing") {
        deps.logger.warn(ids, "thumbs: no original in storage");
      } else {
        deps.logger.debug({ ...ids, outcome: result.outcome }, "thumbs: job done");
      }
      if (result.sha256Mismatch) {
        // ADR-0020: the file was replaced after `complete` by one of the same length.
        deps.logger.warn(ids, "thumbs: the stored file differs from its SHA-256");
        deps.errors?.captureJobError(new Error("photo file differs from its SHA-256"), {
          job: "thumbs.sha256",
          tenant: job.data.tenantId,
          project: job.data.projectId,
        });
      }
      return result.outcome;
    },
    { connection, concurrency: deps.concurrency ?? 2 },
  );
  worker.on("failed", (job, err) => {
    if (!job) return;
    const last = job.attemptsMade >= (job.opts.attempts ?? 1);
    const ids = { project: job.data.projectId, photo: job.data.photoId, code: errorCode(err) };
    if (!last) {
      deps.logger.warn({ ...ids, attempt: job.attemptsMade }, "thumbs: job failed, retry later");
      return;
    }
    deps.logger.error(ids, "thumbs: job failed, the photo report shows the original");
    deps.errors?.captureJobError(err, {
      job: "thumbs",
      tenant: job.data.tenantId,
      project: job.data.projectId,
    });
  });
  worker.on("error", (err) => {
    deps.logger.warn({ code: errorCode(err) }, "thumbs: queue connection problem");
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
