// The BullMQ queue `push` (ADR-0116 п. 5, ADR-0117 п. 3–5): a job per recipient of an outbox row.
// The job reads the recipient's devices in the context of the project at send time, builds the
// message per device and sends one request per token. 429, 5xx and network errors are retried
// (Retry-After when FCM gives one) without sending again to devices already done; a gone token is
// cleared; a wrong key is an alert, at most once an hour. `sync` jobs of a user share one job per
// 2-minute window, sent at its end, so a batch of plan changes wakes the phone once.
import { type AppDatabase, sql } from "@sfa/db";
import { type Job, Queue, UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Logger } from "pino";
import type { ErrorReporter } from "../errors.ts";
import { errorCode } from "../marts/outbox.ts";
import { uuids } from "../marts/refresh.ts";
import type { FcmClient, SendResult } from "./fcm.ts";
import { type Composer, PUSH_TTL_MS, type PushDevice, type PushJob } from "./message.ts";
import type { PushQueue } from "./outbox.ts";
import type { PushStats } from "./stats.ts";

export const PUSH_QUEUE = "push";
/** The first attempt and three retries (ADR-0116 п. 5). */
export const PUSH_ATTEMPTS = 4;
/** First pause before a retry without Retry-After; doubles. */
export const RETRY_DELAY_MS = 10_000;
/** At most one `sync` push per user and project in this window (ADR-0116 п. 6). */
export const SYNC_WINDOW_MS = 120_000;
/** Requests to FCM at once: v1 has no batch send (ADR-0116 п. 5). */
export const PUSH_CONCURRENCY = 20;
/** A wrong key is reported to Sentry at most this often. */
export const AUTH_ALERT_MS = 3_600_000;
/** How long adding jobs may take before the dispatcher gives up for this round. */
const ADD_TIMEOUT_MS = 10_000;

/** Job id: a row and its recipient; for `sync`, the user's window. No `:` (BullMQ). */
export function pushJobId(job: PushJob, now: number): { id: string; delay: number } {
  if (job.kind !== "sync") return { id: `push-${job.outboxId}-${job.userId}`, delay: 0 };
  // The window of the time the row is queued, not of `created_at`: a job runs at the end of its
  // window, so a row queued later always lands in a window whose job has not run yet.
  const window = Math.floor(now / SYNC_WINDOW_MS);
  return {
    id: `sync-${job.projectId}-${job.userId}-${window}`,
    delay: (window + 1) * SYNC_WINDOW_MS - now,
  };
}

export function createPushQueue(redisUrl: string): PushQueue {
  // Like the other producers: fail fast while Valkey is down, the next round tries again.
  const connection = new Redis(redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: ADD_TIMEOUT_MS,
  });
  connection.on("error", () => {});
  const queue = new Queue<PushJob>(PUSH_QUEUE, { connection });
  queue.on("error", () => {});
  return {
    async add(jobs, now) {
      if (jobs.length === 0) return;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(Object.assign(new Error("valkey timeout"), { code: "ETIMEDOUT" })),
          ADD_TIMEOUT_MS,
        );
      });
      const add = async () => {
        await queue.waitUntilReady();
        await queue.addBulk(
          jobs.map((data) => {
            const { id, delay } = pushJobId(data, now);
            return {
              name: data.kind,
              data,
              opts: {
                jobId: id,
                delay,
                attempts: PUSH_ATTEMPTS,
                backoff: { type: "fcm" },
                // Kept for the life of a push: a row queued again after a lost commit, or a second
                // event in a `sync` window, finds the id and adds nothing.
                removeOnComplete: { age: PUSH_TTL_MS / 1000 },
                removeOnFail: { age: PUSH_TTL_MS / 1000 },
              },
            };
          }),
        );
      };
      try {
        await Promise.race([add(), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
    async close() {
      await queue.close();
      connection.disconnect();
    },
  };
}

export interface Delivery {
  /** Older than an hour: nothing was sent. */
  expired: boolean;
  /** Devices sent to by this attempt. */
  sent: string[];
  /** Devices without a message (setting off, kind not composed). */
  skipped: number;
  unregistered: number;
  /** Devices to retry and the longest Retry-After among them. */
  retry: { code: string; retryAfterMs?: number } | undefined;
  /** The key is wrong: the rest of the devices was not tried. */
  auth: string | undefined;
  /** FCM refused the message (our bug). */
  invalid: string[];
}

export interface DeliverDeps {
  db: AppDatabase;
  fcm: FcmClient;
  compose: Composer;
  stats?: PushStats;
  now?: () => number;
}

interface DeviceRow extends Record<string, unknown> {
  device_id: string;
  user_id: string;
  token: string;
  platform: "android" | "ios";
  locale: "en" | "ru";
  prefs: Record<string, unknown>;
}

/** One attempt of a job: every device of the recipient not done yet. */
export async function deliver(deps: DeliverDeps, job: PushJob): Promise<Delivery> {
  const now = (deps.now ?? Date.now)();
  const result: Delivery = {
    expired: false,
    sent: [],
    skipped: 0,
    unregistered: 0,
    retry: undefined,
    auth: undefined,
    invalid: [],
  };
  if (now - Date.parse(job.createdAt) > PUSH_TTL_MS) return { ...result, expired: true };
  const ctx = { tenantId: job.tenantId, projectId: job.projectId };
  const prepared = await deps.db.withContext(
    ctx,
    async (tx) => {
      const compose = await deps.compose(tx, job);
      if (!compose) return undefined;
      const { rows } = await tx.execute<DeviceRow>(
        sql`SELECT * FROM push_devices(${uuids([job.userId])})`,
      );
      return { compose, rows };
    },
    { accessMode: "read only" },
  );
  if (!prepared) return { ...result, skipped: 1 };
  const done = new Set(job.done ?? []);
  for (const row of prepared.rows) {
    if (done.has(row.device_id)) continue;
    const device: PushDevice = {
      deviceId: row.device_id,
      userId: row.user_id,
      token: row.token,
      platform: row.platform,
      locale: row.locale,
      prefs: row.prefs,
    };
    const message = prepared.compose(device);
    if (!message) {
      result.skipped += 1;
      continue;
    }
    const sent: SendResult = await deps.fcm.send(device.token, message);
    if (sent.outcome !== "sent") deps.stats?.error(sent.code);
    switch (sent.outcome) {
      case "sent":
        result.sent.push(device.deviceId);
        break;
      case "unregistered":
        try {
          await deps.db.withContext({}, (tx) =>
            tx.execute(sql`SELECT push_token_unregistered(${device.deviceId}, ${device.token})`),
          );
          result.unregistered += 1;
        } catch (err) {
          // Retried with the devices done so far kept; the error of the driver carries the token
          // among its parameters, so only its code goes on (BullMQ keeps the failure reason).
          result.retry = { code: `DB_${errorCode(err) ?? "ERROR"}`, ...retryAfterOf(result.retry) };
        }
        break;
      case "retry":
        result.retry = {
          code: sent.code,
          ...(sent.retryAfterMs !== undefined || result.retry?.retryAfterMs !== undefined
            ? { retryAfterMs: Math.max(sent.retryAfterMs ?? 0, result.retry?.retryAfterMs ?? 0) }
            : {}),
        };
        break;
      case "auth":
        // Every other device would fail the same way.
        result.auth = sent.code;
        return result;
      case "invalid":
        result.invalid.push(sent.code);
        break;
    }
  }
  return result;
}

const retryAfterOf = (retry: Delivery["retry"]) =>
  retry?.retryAfterMs === undefined ? {} : { retryAfterMs: retry.retryAfterMs };

/** Thrown to have BullMQ retry the job; the backoff reads `retryAfterMs`. */
export class RetryLater extends Error {
  readonly code: string;
  readonly retryAfterMs: number | undefined;
  constructor(code: string, retryAfterMs: number | undefined) {
    super(`fcm: retry later (${code})`);
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Pause before the retry `attemptsMade` (1, 2, 3): Retry-After of FCM, or 10 s, 20 s, 40 s. */
export function backoffMs(attemptsMade: number, err: Error | undefined): number {
  if (err instanceof RetryLater && err.retryAfterMs !== undefined) return err.retryAfterMs;
  return RETRY_DELAY_MS * 2 ** (attemptsMade - 1);
}

export interface PushWorkerDeps extends DeliverDeps {
  redisUrl: string;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  stats: PushStats;
  concurrency?: number;
}

export interface PushWorker {
  ready(): Promise<void>;
  close(): Promise<void>;
}

export function startPushWorker(deps: PushWorkerDeps): PushWorker {
  const now = deps.now ?? Date.now;
  const connection = new Redis(deps.redisUrl, { maxRetriesPerRequest: null });
  let alertedAt = Number.NEGATIVE_INFINITY;
  const worker = new Worker<PushJob>(
    PUSH_QUEUE,
    async (job: Job<PushJob>) => {
      const ids = { project: job.data.projectId, kind: job.data.kind };
      const result = await deliver(deps, job.data);
      deps.stats.add("sent", result.sent.length);
      deps.stats.add("skipped", result.skipped);
      deps.stats.add("unregistered", result.unregistered);
      if (result.expired) {
        deps.stats.add("job_expired");
        return "expired";
      }
      if (result.invalid.length > 0) {
        deps.logger.error({ ...ids, codes: result.invalid }, "push: FCM refused the message");
        deps.errors?.captureJobError(new Error(`fcm refused the message: ${result.invalid[0]}`), {
          job: "push.invalid",
          tenant: job.data.tenantId,
          project: job.data.projectId,
        });
      }
      if (result.auth) {
        if (now() - alertedAt >= AUTH_ALERT_MS) {
          alertedAt = now();
          deps.logger.error({ code: result.auth }, "push: FCM refused the key, check the secret");
          deps.errors?.captureJobError(new Error(`fcm refused the key: ${result.auth}`), {
            job: "push.fcm_auth",
          });
        }
        deps.stats.add("failed");
        throw new UnrecoverableError(`fcm auth ${result.auth}`);
      }
      if (result.retry) {
        const pause = backoffMs(
          job.attemptsMade + 1,
          new RetryLater("", result.retry.retryAfterMs),
        );
        const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
        if (lastAttempt || now() + pause - Date.parse(job.data.createdAt) > PUSH_TTL_MS) {
          deps.stats.add("failed");
          deps.logger.warn({ ...ids, code: result.retry.code }, "push: not delivered, gave up");
          throw new UnrecoverableError(`fcm ${result.retry.code}`);
        }
        await job.updateData({ ...job.data, done: [...(job.data.done ?? []), ...result.sent] });
        deps.stats.add("retried");
        throw new RetryLater(result.retry.code, result.retry.retryAfterMs);
      }
      return "done";
    },
    {
      connection,
      concurrency: deps.concurrency ?? PUSH_CONCURRENCY,
      settings: { backoffStrategy: (attemptsMade, _type, err) => backoffMs(attemptsMade, err) },
    },
  );
  worker.on("failed", (job, err) => {
    if (!job || err instanceof RetryLater || err instanceof UnrecoverableError) return;
    // Postgres down or a bug: BullMQ retries; the last failure goes to Sentry.
    const ids = { project: job.data.projectId, kind: job.data.kind, code: errorCode(err) };
    if (job.attemptsMade < (job.opts.attempts ?? 1)) {
      deps.logger.warn(ids, "push: job failed, retry later");
      return;
    }
    deps.stats.add("failed");
    deps.logger.error(ids, "push: job failed");
    deps.errors?.captureJobError(err, {
      job: "push",
      tenant: job.data.tenantId,
      project: job.data.projectId,
    });
  });
  let down = false;
  worker.on("error", (err) => {
    if (down) return;
    down = true;
    deps.logger.warn({ code: errorCode(err) }, "push: queue connection problem");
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
