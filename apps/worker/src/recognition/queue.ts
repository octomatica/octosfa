// The BullMQ queue of shelf recognition in Valkey (RFC-6 «Архитектура», ADR-0113 п. 5–7). The
// dispatcher plans each project from its working tables (`planProject`) and adds a job per queued
// `shelf_recognition` row, `jobId` = the row; a job lost with Valkey is added again from the row
// on the next round. The recognition worker runs the jobs at a limited rate: the provider bills
// per photo and throttles per minute.
import type { AppDatabase } from "@sfa/db";
import { DelayedError, type Job, Queue, UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import type { ErrorReporter } from "../errors.ts";
import { errorCode } from "../marts/outbox.ts";
import { projectContexts } from "../marts/rebuild.ts";
import type { PhotoFiles } from "../thumbs/files.ts";
import { failureCode, markFailed, type RecognitionJob, runRecognition } from "./job.ts";
import { planProject } from "./plan.ts";
import { RecognitionProviderError, type ShelfRecognitionProvider } from "./provider.ts";

export const RECOGNITION_QUEUE = "recognition";

/** Attempts of a job; between them 1, 2, 4, 8 min. */
export const RECOGNITION_ATTEMPTS = 5;

export interface RecognitionQueue {
  /** Adds a job per row; a row whose job Valkey still keeps (waiting, delayed, active) is not added twice. */
  add(jobs: readonly RecognitionJob[]): Promise<void>;
  close(): Promise<void>;
}

export interface RecognitionQueueOptions {
  attempts?: number;
  /** First pause before a retry; doubles. */
  backoffMs?: number;
}

export function createRecognitionQueue(
  redisUrl: string,
  options: RecognitionQueueOptions = {},
): RecognitionQueue {
  // Like the other queues: fail fast while Valkey is down, the next round tries again.
  const connection = new Redis(redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 10_000,
  });
  connection.on("error", () => {});
  const queue = new Queue<RecognitionJob>(RECOGNITION_QUEUE, { connection });
  queue.on("error", () => {});
  return {
    async add(jobs) {
      if (jobs.length === 0) return;
      await queue.waitUntilReady();
      await queue.addBulk(
        jobs.map((data) => ({
          name: "recognize",
          data,
          opts: {
            jobId: data.recognitionId,
            attempts: options.attempts ?? RECOGNITION_ATTEMPTS,
            backoff: { type: "exponential", delay: options.backoffMs ?? 60_000 },
            // The row keeps the outcome; a forgotten job is never added again for a finished row
            // (the dispatcher only adds queued ones).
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

export interface RecognitionWorkerDeps {
  redisUrl: string;
  db: AppDatabase;
  files: Pick<PhotoFiles, "get">;
  provider: ShelfRecognitionProvider;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  /** Calls to the provider at once. */
  concurrency?: number;
  /** Calls to the provider per minute, for all workers (BullMQ keeps the count in Valkey). */
  ratePerMinute: number;
  callTimeoutMs?: number;
  pendingTimeoutMs?: number;
  onBeat?: () => void;
}

export interface RecognitionWorker {
  ready(): Promise<void>;
  close(): Promise<void>;
}

export function startRecognitionWorker(deps: RecognitionWorkerDeps): RecognitionWorker {
  const connection = new Redis(deps.redisUrl, { maxRetriesPerRequest: null });
  const worker = new Worker<RecognitionJob>(
    RECOGNITION_QUEUE,
    async (job: Job<RecognitionJob>, token?: string) => {
      const ids = { project: job.data.projectId, recognition: job.data.recognitionId };
      try {
        const result = await runRecognition(
          {
            db: deps.db,
            files: deps.files,
            provider: deps.provider,
            callTimeoutMs: deps.callTimeoutMs,
            pendingTimeoutMs: deps.pendingTimeoutMs,
          },
          job.data,
        );
        deps.onBeat?.();
        if (result.outcome === "pending") {
          // Asynchronous provider: the job waits in the delayed set, not in a slot of the worker.
          await job.moveToDelayed(Date.now() + result.retryAfterSeconds * 1000, token);
          throw new DelayedError();
        }
        if (result.outcome === "finished") {
          deps.logger.info({ ...ids, status: result.status }, "recognition: question done");
          return result.status;
        }
        return result.outcome;
      } catch (err) {
        if (err instanceof DelayedError) throw err;
        if (err instanceof RecognitionProviderError && !err.retryable) {
          await markFailed(deps.db, job.data, "rejected");
          deps.logger.warn(ids, "recognition: refused by the provider");
          deps.errors?.captureJobError(err, {
            job: "recognition.rejected",
            tenant: job.data.tenantId,
            project: job.data.projectId,
          });
          throw new UnrecoverableError(err.message);
        }
        if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
          await markFailed(deps.db, job.data, failureCode(err));
        }
        throw err;
      }
    },
    {
      connection,
      concurrency: deps.concurrency ?? 2,
      limiter: { max: deps.ratePerMinute, duration: 60_000 },
    },
  );
  worker.on("failed", (job, err) => {
    if (!job || err instanceof UnrecoverableError || err instanceof DelayedError) return;
    const ids = {
      project: job.data.projectId,
      recognition: job.data.recognitionId,
      code: errorCode(err) ?? failureCode(err),
    };
    if (job.attemptsMade < (job.opts.attempts ?? 1)) {
      deps.logger.warn(
        { ...ids, attempt: job.attemptsMade },
        "recognition: job failed, retry later",
      );
      return;
    }
    deps.logger.error(ids, "recognition: job failed, the question has no result");
    deps.errors?.captureJobError(err, {
      job: "recognition",
      tenant: job.data.tenantId,
      project: job.data.projectId,
    });
  });
  let down = false;
  worker.on("error", (err) => {
    if (down) return;
    down = true;
    deps.logger.warn({ code: errorCode(err) }, "recognition: queue connection problem");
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

export interface RecognitionDispatcherDeps {
  db: AppDatabase;
  queue: Pick<RecognitionQueue, "add">;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  /** How often the projects are planned (and at start). */
  intervalMs: number;
}

export interface RecognitionDispatcher {
  /** One round now: plans every project and queues its rows. Returns the jobs added. */
  dispatch(): Promise<number>;
  /** When the last round ended (ms since epoch): the loop's heartbeat for the alerts. */
  lastRun(): number;
  stop(): Promise<void>;
}

/** Plans every project and queues its rows; first at start, then every `intervalMs`. */
export function startRecognitionDispatcher(deps: RecognitionDispatcherDeps): RecognitionDispatcher {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<number> | undefined;
  let stopped = false;
  let failing = false;
  let lastRun = Date.now();

  const dispatch = async () => {
    // Projects are planned one by one (a broken one does not hold the others), then every queued
    // row goes to Valkey in one call: Valkey down fails the round once, not once per project.
    const jobs: RecognitionJob[] = [];
    for (const project of await projectContexts(deps.db)) {
      if (stopped) break;
      try {
        const plan = await planProject(deps.db, project);
        const { queued, over_limit, bad_photo } = plan.planned;
        if (queued + over_limit + bad_photo > 0) {
          deps.logger.info(
            { project: project.projectId, queued, over_limit, bad_photo },
            "recognition: questions planned",
          );
        }
        jobs.push(...plan.queued.map((recognitionId) => ({ ...project, recognitionId })));
      } catch (err) {
        deps.logger.error(
          { project: project.projectId, code: errorCode(err) },
          "recognition: planning failed",
        );
        deps.errors?.captureJobError(err, {
          job: "recognition.plan",
          tenant: project.tenantId,
          project: project.projectId,
        });
      }
    }
    await deps.queue.add(jobs);
    return jobs.length;
  };
  const tick = async () => {
    try {
      running = dispatch();
      await running;
      failing = false;
    } catch (err) {
      if (!failing) deps.logger.warn({ code: errorCode(err) }, "recognition: cannot plan or queue");
      failing = true;
    } finally {
      running = undefined;
      lastRun = Date.now();
      if (!stopped) timer = setTimeout(() => void tick(), deps.intervalMs);
    }
  };
  void tick();
  return {
    dispatch,
    lastRun: () => lastRun,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running?.catch(() => 0);
    },
  };
}
