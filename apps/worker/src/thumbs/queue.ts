// The BullMQ queue of thumbnails in Valkey (RFC-3, ADR-0067 п. 1–2): the mart worker adds a job per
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
import { makeChatThumbnail, makeThumbnail, type ThumbJob } from "./job.ts";

export const THUMBS_QUEUE = "thumbs";

/** Attempts of a job; between them 30 s, 1 min, 2 min, 4 min. */
export const THUMB_ATTEMPTS = 5;

export interface ThumbQueue {
  /**
   * Adds a job per photo of the project; a photo whose job is still queued is not added twice.
   * Fails within `addTimeoutMs` when Valkey is unreachable: the loop of the marts must not wait.
   */
  add(
    project: ProjectContext,
    photoIds: readonly string[],
    /** Photos of chats (ADR-0104 п. 7): jobs `chat-{id}`. */
    chatPhotoIds?: readonly string[],
  ): Promise<void>;
  close(): Promise<void>;
}

/** BullMQ needs `maxRetriesPerRequest: null` for the blocking connection of a worker. */
const connect = (redisUrl: string) => new Redis(redisUrl, { maxRetriesPerRequest: null });

/** How long adding jobs may take before the mart loop gives up on them (ADR-0067 п. 1). */
export const ADD_TIMEOUT_MS = 10_000;

export function createThumbQueue(redisUrl: string, addTimeoutMs = ADD_TIMEOUT_MS): ThumbQueue {
  // The producer fails fast instead of queueing commands offline until Valkey is back: otherwise
  // `add` would wait forever and hold up the marts of every project.
  const connection = new Redis(redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: addTimeoutMs,
  });
  connection.on("error", () => {
    // Reported by `add` when it fails; ioredis reconnects by itself.
  });
  const queue = new Queue<ThumbJob>(THUMBS_QUEUE, { connection });
  queue.on("error", () => {});
  return {
    async add(project, photoIds, chatPhotoIds = []) {
      if (photoIds.length + chatPhotoIds.length === 0) return;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(Object.assign(new Error("valkey timeout"), { code: "ETIMEDOUT" })),
          addTimeoutMs,
        );
      });
      try {
        await Promise.race([queue.waitUntilReady().then(() => addAll()), timeout]);
      } finally {
        clearTimeout(timer);
      }

      function addAll() {
        const context = { tenantId: project.tenantId, projectId: project.projectId };
        const opts = {
          attempts: THUMB_ATTEMPTS,
          backoff: { type: "exponential", delay: 30_000 },
          // Done and failed jobs are forgotten, so a later event or `--thumbs` adds the photo
          // again (BullMQ ignores a jobId it still keeps); failures are in the log and Sentry.
          removeOnComplete: true,
          removeOnFail: true,
        };
        return queue.addBulk([
          ...photoIds.map((photoId) => ({
            name: "thumb",
            data: { ...context, photoId },
            opts: { ...opts, jobId: photoId },
          })),
          ...chatPhotoIds.map((chatAttachmentId) => ({
            name: "thumb",
            data: { ...context, chatAttachmentId },
            opts: { ...opts, jobId: `chat-${chatAttachmentId}` },
          })),
        ]);
      }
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
      const data = job.data;
      if ("chatAttachmentId" in data) {
        const outcome = await makeChatThumbnail(deps.db, deps.files, data);
        deps.onBeat?.();
        const ids = { project: data.projectId, attachment: data.chatAttachmentId };
        if (outcome === "file_missing") deps.logger.warn(ids, "thumbs: no original in storage");
        else deps.logger.debug({ ...ids, outcome }, "thumbs: job done");
        return outcome;
      }
      const result = await makeThumbnail(deps.db, deps.files, data);
      deps.onBeat?.();
      const ids = { project: data.projectId, photo: data.photoId };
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
          tenant: data.tenantId,
          project: data.projectId,
        });
      }
      return result.outcome;
    },
    { connection, concurrency: deps.concurrency ?? 2 },
  );
  worker.on("failed", (job, err) => {
    if (!job) return;
    const last = job.attemptsMade >= (job.opts.attempts ?? 1);
    const ids = {
      project: job.data.projectId,
      ...("chatAttachmentId" in job.data
        ? { attachment: job.data.chatAttachmentId }
        : { photo: job.data.photoId }),
      code: errorCode(err),
    };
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
  // One line per outage, not one per reconnect attempt of ioredis.
  let down = false;
  worker.on("error", (err) => {
    if (down) return;
    down = true;
    deps.logger.warn({ code: errorCode(err) }, "thumbs: queue connection problem");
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
