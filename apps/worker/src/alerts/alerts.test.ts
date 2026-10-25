// The alerts job (task 7.1, Г1, ADR-0092) against Postgres in a container: thresholds are read from
// the database of each project, a crossed one is sent once per window and again after it, a cleared
// one is forgotten, the window outlives a restart (ADR-0123); every run checks in, `error` when a
// loop is stuck or the database fails.
import { randomUUID } from "node:crypto";
import { createAppDatabase } from "@sfa/db";
import pino from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  addVisit,
  createWorld,
  migratedDatabase,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import type { AlertReporter, ThresholdWarning } from "../errors.ts";
import { createAlerts, REPEAT_AFTER_MS, startAlerts } from "./alerts.ts";
import { projectBreaches, REJECTED_MIN_UPLOADS } from "./thresholds.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let a: World;
let b: World;

const NOW = new Date("2026-11-01T12:00:00Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const lines: Record<string, unknown>[] = [];
const logger = pino(
  { level: "info" },
  { write: (line: string) => void lines.push(JSON.parse(line)) },
);

/** Keeps what the job would send to Sentry. */
function recorder() {
  const warnings: ThresholdWarning[] = [];
  const checkIns: string[] = [];
  const errors: AlertReporter = {
    captureThreshold: (w) => void warnings.push(w),
    checkIn: (status) => void checkIns.push(status),
  };
  return { warnings, checkIns, errors };
}

const alive = { name: "marts", lastBeat: () => NOW.getTime(), staleAfterMs: 300_000 };

beforeAll(async () => {
  db = await migratedDatabase();
  app = createAppDatabase({ connectionString: db.appUrl, max: 4 });
  a = await createWorld(db.ownerUrl, "Alerts A");
  b = await createWorld(db.ownerUrl, "Alerts B");
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  for (const table of [
    "alert_sent",
    "rpt_outbox",
    "report_export",
    "visit_rejection",
    "photo",
    "visit",
  ]) {
    await query(db.ownerUrl, `DELETE FROM ${table}`);
  }
});

const outboxEvent = (w: World, createdAt: string) =>
  query(
    db.ownerUrl,
    `INSERT INTO rpt_outbox (tenant_id, project_id, kind, payload, created_at)
     VALUES ($1, $2, 'outlet_changed', '{}', $3)`,
    [w.tenant, w.project, createdAt],
  );

const runningExport = (w: World, startedAt: string) =>
  query(
    db.ownerUrl,
    `INSERT INTO report_export (id, tenant_id, project_id, created_by, kind, title, job, status,
                                created_at, updated_at, started_at, expires_at)
     VALUES ($1, $2, $3, $4, 'zip', 'Photos', '{"kind": "zip"}', 'running', $5, $5, $5,
             $5::timestamptz + interval '7 days')`,
    [randomUUID(), w.tenant, w.project, w.admin, startedAt],
  );

/** Visits received at `receivedAt`; a pending photo in the first when `pendingPhoto`. */
async function visits(w: World, n: number, receivedAt: string, pendingPhoto = false) {
  for (let i = 0; i < n; i++) {
    const v = await addVisit(db.ownerUrl, w, {
      date: "2026-10-31",
      photos: pendingPhoto && i === 0 ? [{ key: "shelf_photo", pending: true }] : [],
    });
    await query(db.ownerUrl, `UPDATE visit SET received_at = $2 WHERE id = $1`, [v.id, receivedAt]);
    await query(db.ownerUrl, `UPDATE photo SET created_at = $2 WHERE visit_id = $1`, [
      v.id,
      receivedAt,
    ]);
  }
}

const rejections = async (w: World, n: number, receivedAt: string) => {
  for (let i = 0; i < n; i++) {
    await query(
      db.ownerUrl,
      `INSERT INTO visit_rejection (tenant_id, project_id, user_id, visit_id, status_code, code,
                                    received_at)
       VALUES ($1, $2, $3, $4, 422, 'invalid_answers', $5)`,
      [w.tenant, w.project, w.worker, randomUUID(), receivedAt],
    );
  }
};

describe("thresholds of Г1", () => {
  test("nothing is crossed in a quiet project", async () => {
    await outboxEvent(a, ago(1));
    await runningExport(a, ago(5));
    await visits(a, 2, ago(60), true);
    expect(await projectBreaches(app, a.ctx, NOW)).toEqual([]);
  });

  test("each threshold, by the database of its project only", async () => {
    await outboxEvent(a, ago(12));
    await outboxEvent(a, ago(2));
    await runningExport(a, ago(16));
    await runningExport(a, ago(20));
    await visits(a, 18, ago(25 * 60), true);
    await visits(a, REJECTED_MIN_UPLOADS - 2, ago(60));
    await rejections(a, 2, ago(30));
    const found = await projectBreaches(app, a.ctx, NOW);
    expect(found).toEqual([
      { threshold: "outbox_lag", project: a.ctx, value: 12, limit: 5 },
      { threshold: "export_stuck", project: a.ctx, value: 2, limit: 0 },
      { threshold: "photo_pending", project: a.ctx, value: 1, limit: 0 },
      // 2 refused of 18 accepted + 2 refused within the day; the visits of yesterday are not counted.
      { threshold: "rejected_share", project: a.ctx, value: 10, limit: 5 },
    ]);
    expect(await projectBreaches(app, b.ctx, NOW)).toEqual([]);
  });

  test("a refused share needs enough uploads; repeats of one visit count once", async () => {
    await visits(a, 3, ago(60));
    await rejections(a, 3, ago(30));
    expect(await projectBreaches(app, a.ctx, NOW)).toEqual([]);

    await visits(a, 40, ago(60));
    const visit = randomUUID();
    for (let i = 0; i < 3; i++) {
      await query(
        db.ownerUrl,
        `INSERT INTO visit_rejection (tenant_id, project_id, user_id, visit_id, status_code, code,
                                      received_at)
         VALUES ($1, $2, $3, $4, 409, 'conflict', $5)`,
        [a.tenant, a.project, a.worker, visit, ago(10)],
      );
    }
    // 4 visits refused of 47 uploads: 8.5 %.
    expect(await projectBreaches(app, a.ctx, NOW)).toEqual([
      { threshold: "rejected_share", project: a.ctx, value: 8.5, limit: 5 },
    ]);
  });

  test("a removed photo and an old refused upload are not counted", async () => {
    await visits(a, 1, ago(30 * 60), true);
    await query(db.ownerUrl, `UPDATE photo SET removed_at = $1`, [ago(60)]);
    await visits(a, REJECTED_MIN_UPLOADS, ago(60));
    await rejections(a, 5, ago(25 * 60));
    expect(await projectBreaches(app, a.ctx, NOW)).toEqual([]);
  });
});

describe("the job", () => {
  test("a crossed threshold is sent once per window and again after it", async () => {
    await outboxEvent(a, ago(30));
    await runningExport(b, ago(60));
    let now = NOW;
    const sentry = recorder();
    const alerts = createAlerts({
      db: app,
      logger,
      errors: sentry.errors,
      loops: [{ ...alive, lastBeat: () => now.getTime() }],
      now: () => now,
    });

    const first = await alerts.run();
    expect(first.sent.map((s) => s.threshold).sort()).toEqual(["export_stuck", "outbox_lag"]);
    expect(sentry.warnings).toContainEqual({
      threshold: "outbox_lag",
      tenant: a.tenant,
      project: a.project,
      value: 30,
      limit: 5,
    });
    expect(sentry.warnings).toContainEqual(
      expect.objectContaining({ threshold: "export_stuck", project: b.project, value: 1 }),
    );
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: "alerts: threshold crossed", threshold: "outbox_lag" }),
    );

    now = new Date(NOW.getTime() + 5 * 60_000);
    const second = await alerts.run();
    expect(second.breaches).toHaveLength(2);
    expect(second.sent).toEqual([]);
    expect(sentry.warnings).toHaveLength(2);

    now = new Date(NOW.getTime() + REPEAT_AFTER_MS);
    expect((await alerts.run()).sent).toHaveLength(2);
    expect(sentry.warnings).toHaveLength(4);
    expect(sentry.checkIns).toEqual(["ok", "ok", "ok"]);
  });

  test("a threshold that cleared is sent at once when crossed again", async () => {
    await outboxEvent(a, ago(30));
    const sentry = recorder();
    const alerts = createAlerts({
      db: app,
      logger,
      errors: sentry.errors,
      loops: [alive],
      now: () => NOW,
    });
    expect((await alerts.run()).sent).toHaveLength(1);
    await query(db.ownerUrl, `DELETE FROM rpt_outbox`);
    expect(await alerts.run()).toMatchObject({ breaches: [], sent: [] });
    await outboxEvent(a, ago(10));
    expect((await alerts.run()).sent).toEqual([
      { threshold: "outbox_lag", project: a.ctx, value: 10, limit: 5 },
    ]);
    expect(sentry.warnings).toHaveLength(2);
  });

  test("a restart keeps the window: the new process does not send it again", async () => {
    await outboxEvent(a, ago(30));
    const sentry = recorder();
    const started = (at: Date) =>
      createAlerts({ db: app, logger, errors: sentry.errors, loops: [alive], now: () => at });
    expect((await started(NOW).run()).sent).toHaveLength(1);

    // A deploy restarts the worker 10 minutes later: the threshold is still crossed.
    const later = new Date(NOW.getTime() + 10 * 60_000);
    expect(await started(later).run()).toMatchObject({ breaches: [{}], sent: [] });

    const windowEnd = new Date(NOW.getTime() + REPEAT_AFTER_MS);
    expect((await started(windowEnd).run()).sent).toHaveLength(1);
    expect(sentry.warnings).toHaveLength(2);
    expect(
      await query(db.ownerUrl, `SELECT project_id, threshold, sent_at FROM alert_sent`),
    ).toEqual([{ project_id: a.project, threshold: "outbox_lag", sent_at: windowEnd }]);
  });

  test("two workers at once send a threshold once", async () => {
    await outboxEvent(a, ago(30));
    const sentry = recorder();
    const worker = () =>
      createAlerts({ db: app, logger, errors: sentry.errors, loops: [alive], now: () => NOW });
    const runs = await Promise.all([worker().run(), worker().run()]);
    expect(runs.flatMap((r) => r.sent)).toHaveLength(1);
    expect(sentry.warnings).toHaveLength(1);
  });

  test("a cleared threshold leaves no row; others of the project keep theirs", async () => {
    await outboxEvent(a, ago(30));
    await runningExport(a, ago(60));
    const alerts = createAlerts({ db: app, logger, loops: [alive], now: () => NOW });
    expect((await alerts.run()).sent).toHaveLength(2);
    await query(db.ownerUrl, `DELETE FROM rpt_outbox`);
    await alerts.run();
    expect(await query(db.ownerUrl, `SELECT threshold FROM alert_sent`)).toEqual([
      { threshold: "export_stuck" },
    ]);
  });

  test("the check-in is `error` while a loop is stuck and `ok` when it is back", async () => {
    let beat = NOW.getTime() - 600_000;
    const sentry = recorder();
    const alerts = createAlerts({
      db: app,
      logger,
      errors: sentry.errors,
      loops: [alive, { name: "retention", lastBeat: () => beat, staleAfterMs: 300_000 }],
      now: () => NOW,
    });
    expect((await alerts.run()).stale).toEqual(["retention"]);
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: "alerts: worker unhealthy", stale: ["retention"] }),
    );
    beat = NOW.getTime();
    expect((await alerts.run()).stale).toEqual([]);
    expect(sentry.checkIns).toEqual(["error", "ok"]);
  });

  test("an unreachable database is an `error` check-in, not a crash", async () => {
    const broken = createAppDatabase({
      connectionString: db.appUrl.replace(/:\d+\//, ":1/"),
      connectionTimeoutMillis: 500,
      max: 1,
    });
    const sentry = recorder();
    try {
      const run = await createAlerts({
        db: broken,
        logger,
        errors: sentry.errors,
        loops: [alive],
        now: () => NOW,
      }).run();
      expect(run).toMatchObject({ failed: 1, sent: [] });
    } finally {
      await broken.close();
    }
    expect(sentry.checkIns).toEqual(["error"]);
    expect(lines).toContainEqual(expect.objectContaining({ msg: "alerts: projects not listed" }));
  });

  test("the schedule runs at once, then by the interval, and stops", async () => {
    const sentry = recorder();
    const schedule = startAlerts(
      { db: app, logger, errors: sentry.errors, loops: [alive], now: () => NOW },
      20,
    );
    await expect.poll(() => sentry.checkIns.length, { timeout: 5_000 }).toBeGreaterThanOrEqual(3);
    await schedule.stop();
    const after = sentry.checkIns.length;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(sentry.checkIns).toHaveLength(after);
  });
});
