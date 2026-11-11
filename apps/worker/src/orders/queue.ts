// The BullMQ queue `order-transfers` (task O.8, RFC-7 «Коннекторы», ADR-0134 п. 3). Like exports
// (ADR-0076 п. 3): the API knows nothing of Valkey — acceptance and «Повторить» only set
// `transfer_next_at` on the order. The dispatcher finds due orders without a context
// (`sales_order_transfer_due`, ids only, at most `TRANSFER_PER_PROJECT` of a project in the queue)
// every few seconds and adds a job per order and due time
// (`jobId` = order and time, so the same due time is never queued twice); the transfer worker runs
// them. Retries are not BullMQ's: the schedule is in the order (`transfer.ts`), so a lost Valkey
// loses nothing — the next poll queues the due orders again.
import { type AppDatabase, sql } from "@sfa/db";
import { type Job, Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import type { ErrorReporter } from "../errors.ts";
import { errorCode } from "../marts/outbox.ts";
import { runTransfer, type TransferDeps, type TransferJob } from "./transfer.ts";

export const TRANSFERS_QUEUE = "order-transfers";
/** Requests to receivers at once: each waits at most 30 s. */
export const TRANSFER_CONCURRENCY = 4;
/** Due orders taken per poll. */
const BATCH = 100;
/**
 * Jobs of one project in the queue at once (waiting or running): a project with a long queue and
 * a slow receiver holds at most this many of the `TRANSFER_CONCURRENCY` slots, the other projects
 * get the rest (ADR-0134 п. 3).
 */
export const TRANSFER_PER_PROJECT = 2;
/** One event in Sentry per project this often for a secret the keys do not open. */
const UNREADABLE_REPORT_MS = 6 * 60 * 60 * 1000;

/** No `:` (BullMQ). */
export const transferJobId = (job: TransferJob) => `transfer-${job.orderId}-${job.dueUs}`;

export interface TransferQueue {
  add(jobs: readonly TransferJob[]): Promise<void>;
  /** Jobs waiting or running, by project. */
  inFlight(): Promise<Map<string, number>>;
  close(): Promise<void>;
}

export function createTransferQueue(redisUrl: string): TransferQueue {
  // Like the other producers: fail fast while Valkey is down, the next poll tries again.
  const connection = new Redis(redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 10_000,
  });
  connection.on("error", () => {});
  const queue = new Queue<TransferJob>(TRANSFERS_QUEUE, { connection });
  queue.on("error", () => {});
  return {
    async add(jobs) {
      if (jobs.length === 0) return;
      await queue.waitUntilReady();
      await queue.addBulk(
        jobs.map((data) => ({
          name: "transfer",
          data,
          // One attempt: a failure of ours (the database) leaves the order due, the next poll adds
          // it again under the same id once this job is gone.
          opts: {
            jobId: transferJobId(data),
            attempts: 1,
            removeOnComplete: true,
            removeOnFail: true,
          },
        })),
      );
    },
    async inFlight() {
      await queue.waitUntilReady();
      const jobs = await queue.getJobs(["waiting", "active", "delayed", "prioritized"]);
      const counts = new Map<string, number>();
      for (const job of jobs) {
        const project = job?.data.projectId;
        if (project) counts.set(project, (counts.get(project) ?? 0) + 1);
      }
      return counts;
    },
    async close() {
      await queue.close();
      connection.disconnect();
    },
  };
}

export interface TransferWorkerDeps extends TransferDeps {
  redisUrl: string;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  concurrency?: number;
  /** Tests: the window of Sentry events about unreadable secrets. */
  unreadableReportMs?: number;
}

export interface TransferWorker {
  ready(): Promise<void>;
  close(): Promise<void>;
}

export function startTransferWorker(deps: TransferWorkerDeps): TransferWorker {
  const connection = new Redis(deps.redisUrl, { maxRetriesPerRequest: null });
  // After a key change without resealing every attempt of every order fails the same way: one event
  // per project and window, the log keeps each attempt.
  const unreadableReported = new Map<string, number>();
  const worker = new Worker<TransferJob>(
    TRANSFERS_QUEUE,
    async (job: Job<TransferJob>) => {
      const ids = { project: job.data.projectId, order: job.data.orderId };
      const result = await runTransfer(deps, job.data);
      // The address, the body and the answer of the receiver are not logged (ADR-0134 п. 7).
      switch (result.outcome) {
        case "sent":
          deps.logger.info({ ...ids, attempt: result.attempt }, "orders.transfer.sent");
          break;
        case "failed":
          deps.logger.warn(
            { ...ids, attempt: result.attempt, retry: result.retry },
            result.retry ? "orders.transfer.failed" : "orders.transfer.gave_up",
          );
          break;
        case "unreadable":
          deps.logger.error(
            { ...ids, attempt: result.attempt },
            "orders.transfer.secret_unreadable",
          );
          {
            const now = Date.now();
            const last = unreadableReported.get(job.data.projectId);
            const window = deps.unreadableReportMs ?? UNREADABLE_REPORT_MS;
            if (last === undefined || now - last >= window) {
              unreadableReported.set(job.data.projectId, now);
              deps.errors?.captureJobError(new Error("webhook secret cannot be opened"), {
                job: "order-transfers",
                tenant: job.data.tenantId,
                project: job.data.projectId,
              });
            }
          }
          break;
        case "crashed":
          deps.logger.error(
            { ...ids, attempt: result.attempt, retry: result.retry, code: errorCode(result.error) },
            "orders.transfer.crashed",
          );
          deps.errors?.captureJobError(result.error, {
            job: "order-transfers",
            tenant: job.data.tenantId,
            project: job.data.projectId,
          });
          break;
        case "off":
          deps.logger.info(ids, "orders.transfer.connector_off");
          break;
        case "superseded":
          deps.logger.info({ ...ids, attempt: result.attempt }, "orders.transfer.superseded");
          break;
        case "skipped":
          break;
      }
      return result.outcome;
    },
    { connection, concurrency: deps.concurrency ?? TRANSFER_CONCURRENCY },
  );
  worker.on("failed", (job, err) => {
    if (!job) return;
    deps.logger.error(
      { project: job.data.projectId, order: job.data.orderId, code: errorCode(err) },
      "orders.transfer.job_failed",
    );
    deps.errors?.captureJobError(err, {
      job: "order-transfers",
      tenant: job.data.tenantId,
      project: job.data.projectId,
    });
  });
  let down = false;
  worker.on("error", (err) => {
    if (down) return;
    down = true;
    deps.logger.warn({ code: errorCode(err) }, "orders: queue connection problem");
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

export interface TransferDispatcherDeps {
  db: AppDatabase;
  queue: Pick<TransferQueue, "add" | "inFlight">;
  perProject?: number;
  logger: Logger;
  pollMs?: number;
}

export interface TransferDispatcher {
  /** One look now: due orders go to the queue. Returns how many. */
  dispatch(): Promise<number>;
  /** Time of the last finished poll: the alerts watch it. */
  lastBeat(): number;
  stop(): Promise<void>;
}

export function startTransferDispatcher(deps: TransferDispatcherDeps): TransferDispatcher {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<number> | undefined;
  let stopped = false;
  let failing = false;
  let beat = Date.now();
  const perProject = deps.perProject ?? TRANSFER_PER_PROJECT;
  const dispatch = async () => {
    const busy = await deps.queue.inFlight();
    const found = await deps.db.withContext(
      {},
      async (tx) =>
        (
          await tx.execute<{ tenant_id: string; project_id: string; id: string; due_us: string }>(
            sql`SELECT tenant_id, project_id, id, due_us::text AS due_us
                  FROM sales_order_transfer_due(${BATCH}, ${perProject})`,
          )
        ).rows,
    );
    // Room of each project: its jobs already in the queue count (they are among its due orders).
    const room = new Map<string, number>();
    const rows = found.filter((r) => {
      const left = room.get(r.project_id) ?? perProject - (busy.get(r.project_id) ?? 0);
      room.set(r.project_id, left - 1);
      return left > 0;
    });
    await deps.queue.add(
      rows.map((r) => ({
        tenantId: r.tenant_id,
        projectId: r.project_id,
        orderId: r.id,
        dueUs: r.due_us,
      })),
    );
    return rows.length;
  };
  const tick = async () => {
    try {
      running = dispatch();
      await running;
      failing = false;
      beat = Date.now();
    } catch (err) {
      if (!failing) deps.logger.warn({ code: errorCode(err) }, "orders: cannot queue transfers");
      failing = true;
    } finally {
      running = undefined;
      if (!stopped) timer = setTimeout(() => void tick(), deps.pollMs ?? 5_000);
    }
  };
  void tick();
  return {
    dispatch,
    lastBeat: () => beat,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running?.catch(() => 0);
    },
  };
}
