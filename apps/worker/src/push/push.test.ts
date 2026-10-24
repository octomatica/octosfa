// Push (task P.3, ADR-0116 п. 4–5, ADR-0117, scenario P-8) against Postgres and Valkey in
// containers and a fake FCM: rows of push_outbox become one job per recipient and leave the table,
// two dispatchers never take the same row, old rows go unsent, push off deletes them; a job sends
// to every live device of a member, clears a gone token, retries a 5xx without sending twice,
// reports a wrong key once; `sync` jobs of a user share one job per window.
import { randomUUID } from "node:crypto";
import { createAppDatabase } from "@sfa/db";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import pino from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  addPush,
  addPushDevice,
  createWorld,
  migratedDatabase,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { type FakeFcm, fcmError, startFakeFcm } from "../../test/fcm.ts";
import { startValkey, type Valkey } from "../../test/storage.ts";
import type { ErrorReporter } from "../errors.ts";
import { composePush } from "./compose.ts";
import { createFcmClient, type FcmClient } from "./fcm.ts";
import { type Composer, type PushJob, syncMessage } from "./message.ts";
import { claimBatch, type PushQueue, startPushDispatcher } from "./outbox.ts";
import {
  backoffMs,
  createPushQueue,
  deliver,
  PUSH_QUEUE,
  pushJobId,
  RetryLater,
  SYNC_WINDOW_MS,
  startPushWorker,
} from "./queue.ts";
import { createPushStats, startStatsLog } from "./stats.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let valkey: Valkey;
let fake: FakeFcm;
let fcm: FcmClient;
let a: World;
let b: World;
const silent = pino({ level: "silent" });

beforeAll(async () => {
  [db, valkey, fake] = await Promise.all([migratedDatabase(), startValkey(), startFakeFcm()]);
  app = createAppDatabase({ connectionString: db.appUrl, max: 6 });
  fcm = createFcmClient(fake.account, { endpoint: fake.url });
  a = await createWorld(db.ownerUrl, "Push A");
  b = await createWorld(db.ownerUrl, "Push B");
});

afterAll(async () => {
  await app?.close();
  await Promise.all([valkey?.stop(), fake?.stop()]);
});

beforeEach(async () => {
  fake.reset();
  await query(db.ownerUrl, "DELETE FROM push_outbox");
  await query(db.ownerUrl, "DELETE FROM auth_session");
  await query(db.ownerUrl, "DELETE FROM device");
});

const rows = async () =>
  (await query<{ id: string }>(db.ownerUrl, "SELECT id FROM push_outbox ORDER BY id")).map((r) =>
    String(r.id),
  );
const collecting = () => {
  const jobs: PushJob[] = [];
  return { jobs, add: async (list: readonly PushJob[]) => void jobs.push(...list) };
};
const job = (w: World, over: Partial<PushJob> = {}): PushJob => ({
  tenantId: w.tenant,
  projectId: w.project,
  outboxId: "1",
  kind: "sync",
  entityId: null,
  userId: w.worker,
  createdAt: new Date().toISOString(),
  ...over,
});
/** Composes every kind as a data message: the queue is tested apart from the texts (compose.test.ts). */
const composeAll: Composer = async (_tx, j) => {
  const message = { ...syncMessage(j), data: { type: j.kind, project_id: j.projectId } };
  return () => message;
};
const tokenOf = async (device: string) =>
  (await query(db.ownerUrl, "SELECT push_token FROM device WHERE id = $1", [device]))[0]
    ?.push_token;
async function until(check: () => boolean | Promise<boolean>, timeoutMs = 15_000) {
  const end = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe("claimBatch", () => {
  test("a job per recipient of the project's rows; the rows leave the table", async () => {
    const task = await addPush(db.ownerUrl, a, "task.assigned", [a.worker, a.supervisor]);
    const sync = await addPush(db.ownerUrl, a, "sync", [a.worker]);
    const other = await addPush(db.ownerUrl, b, "sync", [b.worker]);
    const queue = collecting();

    const result = await claimBatch(app, a.ctx, queue, Date.now());

    expect(result).toEqual({ queued: 3, expired: 0, dropped: 0 });
    expect(queue.jobs.map((j) => [j.outboxId, j.kind, j.userId])).toEqual([
      [task, "task.assigned", a.worker],
      [task, "task.assigned", a.supervisor],
      [sync, "sync", a.worker],
    ]);
    expect(queue.jobs[0]).toMatchObject({
      tenantId: a.tenant,
      projectId: a.project,
      entityId: expect.any(String),
    });
    expect(queue.jobs[2]?.entityId).toBeNull();
    expect(await rows()).toEqual([other]);
  });

  test("a row older than an hour goes unsent", async () => {
    await addPush(db.ownerUrl, a, "sync", [a.worker], "61 minutes");
    const fresh = await addPush(db.ownerUrl, a, "sync", [a.worker], "59 minutes");
    const queue = collecting();
    expect(await claimBatch(app, a.ctx, queue, Date.now())).toEqual({
      queued: 1,
      expired: 1,
      dropped: 0,
    });
    expect(queue.jobs.map((j) => j.outboxId)).toEqual([fresh]);
  });

  test("push off: every row is deleted unsent", async () => {
    await addPush(db.ownerUrl, a, "task.assigned", [a.worker]);
    expect(await claimBatch(app, a.ctx, undefined, Date.now())).toEqual({
      queued: 0,
      expired: 0,
      dropped: 1,
    });
    expect(await rows()).toEqual([]);
  });

  test("Valkey refuses: the rows stay for the next round, old ones go anyway", async () => {
    await addPush(db.ownerUrl, a, "sync", [a.worker], "2 hours");
    const fresh = await addPush(db.ownerUrl, a, "sync", [a.worker]);
    const refusing: Pick<PushQueue, "add"> = {
      add: async () => {
        throw Object.assign(new Error("valkey timeout"), { code: "ETIMEDOUT" });
      },
    };
    await expect(claimBatch(app, a.ctx, refusing, Date.now())).rejects.toThrow("valkey timeout");
    expect(await rows()).toEqual([fresh]);
  });

  test("two dispatchers at once never take the same row (P-8)", async () => {
    for (let i = 0; i < 3; i++) await addPush(db.ownerUrl, a, "sync", [a.worker]);
    let locked!: () => void;
    const lockedNow = new Promise<void>((resolve) => {
      locked = resolve;
    });
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first: PushJob[] = [];
    const second = collecting();
    const slow = claimBatch(
      app,
      a.ctx,
      {
        add: async (list) => {
          first.push(...list);
          locked();
          await released;
        },
      },
      Date.now(),
    );
    await lockedNow;
    // The second one waits on the rows the first holds, then finds them gone.
    const other = claimBatch(app, a.ctx, second, Date.now());
    await new Promise((resolve) => setTimeout(resolve, 200));
    release();
    expect(await slow).toEqual({ queued: 3, expired: 0, dropped: 0 });
    expect(await other).toEqual({ queued: 0, expired: 0, dropped: 0 });
    expect(first).toHaveLength(3);
    expect(second.jobs).toEqual([]);
    expect(await rows()).toEqual([]);
  });
});

describe("pushJobId", () => {
  test("a row and its recipient; `sync` — one job per user and window, run at its end", () => {
    const now = 10 * SYNC_WINDOW_MS + 30_000;
    expect(pushJobId(job(a, { kind: "task.assigned", outboxId: "7" }), now)).toEqual({
      id: `push-7-${a.worker}`,
      delay: 0,
    });
    const sync = pushJobId(job(a, { outboxId: "8" }), now);
    expect(sync).toEqual({ id: `sync-${a.project}-${a.worker}-10`, delay: 90_000 });
    expect(pushJobId(job(a, { outboxId: "9" }), now + 89_999).id).toBe(sync.id);
    expect(pushJobId(job(a, { outboxId: "9" }), now + 90_000).id).toBe(
      `sync-${a.project}-${a.worker}-11`,
    );
  });

  test("backoff: Retry-After of FCM, otherwise 10 s doubling", () => {
    expect(backoffMs(1, new RetryLater("QUOTA_EXCEEDED", 30_000))).toBe(30_000);
    expect(backoffMs(1, new RetryLater("UNAVAILABLE", undefined))).toBe(10_000);
    expect(backoffMs(3, new Error("db down"))).toBe(40_000);
  });
});

describe("deliver", () => {
  test("every live device of the recipient, a done one is skipped", async () => {
    const one = await addPushDevice(db.ownerUrl, a.worker, "token-one");
    const two = await addPushDevice(db.ownerUrl, a.worker, "token-two");
    await addPushDevice(db.ownerUrl, a.supervisor, "token-other-user");

    const result = await deliver({ db: app, fcm, compose: composePush }, job(a));
    expect(result).toMatchObject({ expired: false, unregistered: 0, retry: undefined });
    expect(result.sent.sort()).toEqual([one, two].sort());
    expect(fake.requests.map((r) => r.token).sort()).toEqual(["token-one", "token-two"]);

    fake.reset();
    const again = await deliver({ db: app, fcm, compose: composePush }, job(a, { done: [one] }));
    expect(again.sent).toEqual([two]);
    expect(fake.requests.map((r) => r.token)).toEqual(["token-two"]);
  });

  test("not a member of the job's project: nothing is sent (P-8)", async () => {
    await addPushDevice(db.ownerUrl, b.worker, "token-b");
    const result = await deliver(
      { db: app, fcm, compose: composePush },
      job(a, { userId: b.worker }),
    );
    expect(result).toMatchObject({ sent: [], skipped: 0 });
    expect(fake.requests).toEqual([]);
  });

  test("a gone token is cleared, the others are sent", async () => {
    const gone = await addPushDevice(db.ownerUrl, a.worker, "token-gone");
    const bad = await addPushDevice(db.ownerUrl, a.worker, "token-bad");
    const live = await addPushDevice(db.ownerUrl, a.worker, "token-live");
    fake.answer("token-gone", fcmError(404, "NOT_FOUND", "UNREGISTERED"));
    fake.answer(
      "token-bad",
      fcmError(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT", "message.token"),
    );
    const stats = createPushStats();
    const result = await deliver({ db: app, fcm, compose: composePush, stats }, job(a));
    expect(result).toMatchObject({ sent: [live], unregistered: 2 });
    expect(await tokenOf(gone)).toBeNull();
    expect(await tokenOf(bad)).toBeNull();
    expect(await tokenOf(live)).toBe("token-live");
    expect(stats.flush().errors).toEqual({ UNREGISTERED: 1, INVALID_ARGUMENT: 1 });
  });

  test("5xx is a retry; a wrong key stops the rest; FCM refusing the message is noted", async () => {
    await addPushDevice(db.ownerUrl, a.worker, "token-1");
    await addPushDevice(db.ownerUrl, a.worker, "token-2");
    const tokens = (
      await query<{ push_token: string }>(
        db.ownerUrl,
        "SELECT push_token FROM device WHERE user_id = $1 ORDER BY id",
        [a.worker],
      )
    ).map((r) => r.push_token);
    const [first, second] = tokens as [string, string];
    fake.answer(first, {
      ...fcmError(503, "UNAVAILABLE", "UNAVAILABLE"),
      headers: { "retry-after": "5" },
    });
    expect(await deliver({ db: app, fcm, compose: composePush }, job(a))).toMatchObject({
      sent: [expect.any(String)],
      retry: { code: "UNAVAILABLE", retryAfterMs: 5_000 },
    });
    fake.reset();
    fake.answer(first, fcmError(403, "PERMISSION_DENIED"));
    expect(await deliver({ db: app, fcm, compose: composePush }, job(a))).toMatchObject({
      sent: [],
      auth: "PERMISSION_DENIED",
    });
    expect(fake.requests.map((r) => r.token)).toEqual([first]);
    fake.reset();
    fake.answer(second, fcmError(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT", "message.data"));
    expect(await deliver({ db: app, fcm, compose: composePush }, job(a))).toMatchObject({
      invalid: ["INVALID_ARGUMENT"],
      unregistered: 0,
    });
  });

  test("older than an hour, or a kind task P.3 does not compose: nothing is sent", async () => {
    await addPushDevice(db.ownerUrl, a.worker, "token-1");
    const old = new Date(Date.now() - 3_600_001).toISOString();
    expect(
      await deliver({ db: app, fcm, compose: composePush }, job(a, { createdAt: old })),
    ).toMatchObject({ expired: true, sent: [] });
    expect(
      await deliver(
        { db: app, fcm, compose: composePush },
        job(a, { kind: "task.assigned", entityId: randomUUID() }),
      ),
    ).toMatchObject({ sent: [], skipped: 1 });
    // A composer may skip a device (a setting off, task P.4).
    const none: Composer = async () => () => undefined;
    expect(await deliver({ db: app, fcm, compose: none }, job(a))).toMatchObject({
      sent: [],
      skipped: 1,
    });
    expect(fake.requests).toEqual([]);
  });
});

describe("queue and worker", () => {
  let inspect: Queue;
  let connection: Redis;
  beforeAll(() => {
    connection = new Redis(valkey.url, { maxRetriesPerRequest: null });
    inspect = new Queue(PUSH_QUEUE, { connection });
  });
  afterAll(async () => {
    await inspect?.close();
    connection?.disconnect();
  });
  beforeEach(async () => {
    await inspect.obliterate({ force: true });
  });

  test("`sync` events of a user in one window are one delayed job; a row queued again is no-op", async () => {
    const queue = createPushQueue(valkey.url);
    try {
      const now = Date.now();
      await queue.add([job(a, { outboxId: "1" }), job(a, { outboxId: "2" })], now);
      await queue.add([job(a, { outboxId: "3" })], now + 1);
      const task = job(a, { kind: "task.assigned", outboxId: "4", entityId: randomUUID() });
      await queue.add([task], now);
      await queue.add([task], now + 5_000);
      const counts = await inspect.getJobCounts("delayed", "waiting");
      expect(counts).toEqual({ delayed: 1, waiting: 1 });
    } finally {
      await queue.close();
    }
  });

  test("NOTIFY to the phone: a 5xx is retried only for its device, a gone token cleared", async () => {
    const one = await addPushDevice(db.ownerUrl, a.worker, "token-flaky");
    const two = await addPushDevice(db.ownerUrl, a.worker, "token-fine");
    const gone = await addPushDevice(db.ownerUrl, a.supervisor, "token-gone");
    fake.answer("token-flaky", {
      ...fcmError(503, "UNAVAILABLE", "UNAVAILABLE"),
      headers: { "retry-after": "0" },
    });
    fake.answer("token-gone", fcmError(404, "NOT_FOUND", "UNREGISTERED"));
    const stats = createPushStats();
    const queue = createPushQueue(valkey.url);
    const lines: string[] = [];
    const logger = pino({ level: "debug" }, { write: (l: string) => void lines.push(l) });
    const worker = startPushWorker({
      redisUrl: valkey.url,
      db: app,
      fcm,
      compose: composeAll,
      logger,
      stats,
    });
    const dispatcher = startPushDispatcher({
      db: app,
      queue,
      logger,
      stats,
      pollMs: 60_000,
    });
    try {
      await worker.ready();
      await dispatcher.idle();
      // No poll for a minute: the row reaches the queue by NOTIFY.
      await addPush(db.ownerUrl, a, "task.assigned", [a.worker, a.supervisor]);
      await until(() => fake.requests.length >= 4);
      await until(async () => (await tokenOf(gone)) === null);
      const tokens = fake.requests.map((r) => r.token).sort();
      expect(tokens).toEqual(["token-fine", "token-flaky", "token-flaky", "token-gone"]);
      expect(await tokenOf(one)).toBe("token-flaky");
      expect(await tokenOf(two)).toBe("token-fine");
      await until(async () => (await inspect.getJobCounts("completed")).completed === 2);
      expect(stats.flush().counters).toMatchObject({
        queued: 2,
        sent: 2,
        unregistered: 1,
        retried: 1,
      });
      expect(await rows()).toEqual([]);
      // P-8: tokens never reach the log.
      expect(lines.join("")).not.toContain("token-");
    } finally {
      await dispatcher.stop();
      await worker.close();
      await queue.close();
    }
  });

  test("a wrong key fails the jobs and reaches Sentry once; retries give up in the end", async () => {
    await addPushDevice(db.ownerUrl, a.worker, "token-a");
    await addPushDevice(db.ownerUrl, a.supervisor, "token-s");
    fake.answer("token-a", fcmError(403, "PERMISSION_DENIED"));
    fake.answer("token-s", fcmError(403, "PERMISSION_DENIED"));
    const errors = { captureJobError: vi.fn(), close: async () => {} } satisfies ErrorReporter;
    const stats = createPushStats();
    const queue = createPushQueue(valkey.url);
    const worker = startPushWorker({
      redisUrl: valkey.url,
      db: app,
      fcm,
      compose: composeAll,
      logger: silent,
      errors,
      stats,
    });
    try {
      await worker.ready();
      const now = Date.now();
      await queue.add(
        [
          job(a, { kind: "chat.message", outboxId: "11", entityId: randomUUID() }),
          job(a, {
            kind: "chat.message",
            outboxId: "11",
            userId: a.supervisor,
            entityId: randomUUID(),
          }),
        ],
        now,
      );
      await until(async () => (await inspect.getJobCounts("failed")).failed === 2);
      expect(errors.captureJobError).toHaveBeenCalledTimes(1);
      expect(errors.captureJobError.mock.calls[0]?.[1]).toEqual({ job: "push.fcm_auth" });
      expect(String(errors.captureJobError.mock.calls[0]?.[0])).not.toContain("token-");
      expect(stats.flush().counters).toMatchObject({ failed: 2 });

      // Always 503 with Retry-After 0: four attempts, then the job gives up.
      fake.reset();
      for (let i = 0; i < 4; i++) {
        fake.answer("token-a", {
          ...fcmError(503, "UNAVAILABLE"),
          headers: { "retry-after": "0" },
        });
      }
      await queue.add(
        [job(a, { kind: "chat.message", outboxId: "12", entityId: randomUUID() })],
        now,
      );
      await until(async () => (await inspect.getJobCounts("failed")).failed === 3);
      expect(fake.requests).toHaveLength(4);
      expect(stats.flush().counters).toMatchObject({ retried: 3, failed: 1 });
    } finally {
      await worker.close();
      await queue.close();
    }
  });
});

test("the stats line: counters only, written when something happened", () => {
  const lines: Record<string, unknown>[] = [];
  const logger = pino({ level: "info" }, { write: (l: string) => void lines.push(JSON.parse(l)) });
  const stats = createPushStats();
  const log = startStatsLog(stats, logger, 60_000);
  log.stop();
  expect(lines).toEqual([]);
  const again = startStatsLog(stats, logger, 60_000);
  stats.add("sent", 2);
  stats.add("sent", 0);
  stats.error("UNAVAILABLE");
  again.stop();
  expect(lines).toEqual([
    expect.objectContaining({ msg: "push: stats", sent: 2, fcm_errors: { UNAVAILABLE: 1 } }),
  ]);
});
