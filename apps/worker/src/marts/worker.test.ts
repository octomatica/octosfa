// The loop of the mart worker (ADR-0064 п. 2, 4): a project that fails outside its savepoints or
// whose first filling fails does not hold up the other projects, and its events wait; last prices
// of a project filled before them come at the start (ADR-0068 п. 5).
import { type AppDatabase, createAppDatabase } from "@sfa/db";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addOrder,
  addOrderDirectories,
  addVisit,
  createWorld,
  enqueue,
  mart,
  migratedDatabase,
  query,
  setAnswers,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { rebuildProject } from "./rebuild.ts";
import { createMartWorker } from "./worker.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;

beforeAll(async () => {
  db = await migratedDatabase();
  app = createAppDatabase({ connectionString: db.appUrl, max: 4 });
});

afterAll(async () => {
  await app?.close();
});

const silent = pino({ level: "silent" });
const queued = async (w: World) =>
  (await query(db.ownerUrl, `SELECT kind FROM rpt_outbox WHERE project_id = $1`, [w.project])).map(
    (r) => r.kind,
  );

/** Every transaction of `bad` fails before it starts, as with a lost connection. */
function failing(bad: () => string | undefined): AppDatabase {
  return {
    ...app,
    withContext: (ctx, fn) =>
      ctx.projectId !== undefined && ctx.projectId === bad()
        ? Promise.reject(Object.assign(new Error("connection terminated"), { code: "57P01" }))
        : app.withContext(ctx, fn),
  };
}

function reporter() {
  const jobs: { job: string; project?: string | undefined }[] = [];
  return {
    jobs,
    errors: {
      captureJobError: (_err: unknown, tags: { job: string; project?: string | undefined }) => {
        jobs.push({ job: tags.job, project: tags.project });
      },
      close: async () => {},
    },
  };
}

describe("createMartWorker", () => {
  test("a project whose batch fails sits out the round, the others are applied", async () => {
    const broken = await createWorld(db.ownerUrl, "Broken");
    const fine = await createWorld(db.ownerUrl, "Fine");
    await enqueue(db.ownerUrl, broken, "outlet_changed", { outlet_ids: [broken.outlet] });
    await enqueue(db.ownerUrl, fine, "outlet_changed", { outlet_ids: [fine.outlet] });
    const { jobs, errors } = reporter();
    const worker = createMartWorker({
      db: failing(() => broken.project),
      logger: silent,
      errors,
      pollSeconds: 3600,
    });
    worker.wake();
    await worker.idle();
    await worker.stop();
    expect(await mart(db.ownerUrl, "dim_outlet", fine, "outlet_id")).toHaveLength(1);
    expect(await queued(broken)).toEqual(["outlet_changed"]);
    // Once per round, not once per pass of the round.
    expect(jobs).toEqual([{ job: "marts.batch", project: broken.project }]);
    await query(db.ownerUrl, `DELETE FROM rpt_outbox WHERE project_id = $1`, [broken.project]);
  });

  test("a failed first filling keeps the project's events until a retry fills it", async () => {
    const bad = await createWorld(db.ownerUrl, "Bad data");
    const good = await createWorld(db.ownerUrl, "Good data");
    // A value the question type cannot take: the filling of this project fails.
    const visit = await addVisit(db.ownerUrl, bad, {
      date: "2026-10-10",
      answers: [{ key: "facings", value: "many" }],
    });
    await addVisit(db.ownerUrl, good, { date: "2026-10-10" });
    await enqueue(db.ownerUrl, bad, "member_changed", { user_ids: [bad.worker] });
    const { jobs, errors } = reporter();
    const worker = createMartWorker({
      db: app,
      logger: silent,
      errors,
      pollSeconds: 3600,
      firstFill: true,
      fillRetryMs: 0,
    });
    worker.wake();
    await worker.idle();
    expect(await mart(db.ownerUrl, "fact_visit", good, "visit_id")).toHaveLength(1);
    expect(jobs).toContainEqual({ job: "marts.first_fill", project: bad.project });
    // Its member_changed would make it look filled for good: it waits, dim_user stays empty.
    expect(await queued(bad)).toEqual(["member_changed"]);
    expect(await mart(db.ownerUrl, "dim_user", bad, "user_id")).toEqual([]);

    await setAnswers(db.ownerUrl, bad, visit.id, "2026-10-10", []);
    worker.wake();
    await worker.idle();
    await worker.stop();
    expect(await mart(db.ownerUrl, "fact_visit", bad, "visit_id")).toHaveLength(1);
    expect(await mart(db.ownerUrl, "dim_user", bad, "user_id")).not.toEqual([]);
    expect(await queued(bad)).toEqual([]);
  });

  test("events wait while the projects to fill cannot be listed", async () => {
    const w = await createWorld(db.ownerUrl, "Unlisted");
    await enqueue(db.ownerUrl, w, "outlet_changed", { outlet_ids: [w.outlet] });
    const { jobs, errors } = reporter();
    let down = true;
    const worker = createMartWorker({
      db: {
        ...app,
        withContext: (ctx, fn) =>
          down && ctx.projectId === undefined
            ? Promise.reject(new Error("connection refused"))
            : app.withContext(ctx, fn),
      },
      logger: silent,
      errors,
      pollSeconds: 3600,
      firstFill: true,
    });
    worker.wake();
    await worker.idle();
    expect(jobs).toEqual([{ job: "marts.round", project: undefined }]);
    expect(await queued(w)).toEqual(["outlet_changed"]);
    down = false;
    worker.wake();
    await worker.idle();
    await worker.stop();
    expect(await queued(w)).toEqual([]);
  });

  test("a filled project without last prices gets them at the start; a failure holds no events", async () => {
    const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const filled = async (name: string) => {
      const w = await createWorld(db.ownerUrl, name);
      await addVisit(db.ownerUrl, w, {
        date: yesterday,
        answers: [{ key: "price", value: "4.99", product: w.products[0] }],
      });
      await rebuildProject(app, w.ctx);
      // As the marts of staging were before task 5.12.
      await query(db.ownerUrl, `DELETE FROM rpt.last_price WHERE project_id = $1`, [w.project]);
      return w;
    };
    const ok = await filled("Prices");
    const bad = await filled("No prices");
    await enqueue(db.ownerUrl, bad, "outlet_changed", { outlet_ids: [bad.outlet] });
    const { jobs, errors } = reporter();
    // The filling check of `bad` passes, its filling of last prices fails.
    let calls = 0;
    const worker = createMartWorker({
      db: {
        ...app,
        withContext: (ctx, fn) =>
          ctx.projectId === bad.project && ++calls === 2
            ? Promise.reject(new Error("connection terminated"))
            : app.withContext(ctx, fn),
      },
      logger: silent,
      errors,
      pollSeconds: 3600,
      firstFill: true,
    });
    worker.wake();
    await worker.idle();
    await worker.stop();
    expect(await mart(db.ownerUrl, "last_price", ok, "outlet_id")).toHaveLength(1);
    expect(await mart(db.ownerUrl, "last_price", bad, "outlet_id")).toEqual([]);
    expect(jobs).toEqual([{ job: "marts.last_prices", project: bad.project }]);
    expect(await queued(bad)).toEqual([]);
  });

  test("orders without their marts get them at the start; a failure holds no events", async () => {
    const withOrder = async (name: string) => {
      const w = await createWorld(db.ownerUrl, name);
      await rebuildProject(app, w.ctx);
      // As an order accepted before task O.16: no event, no rows in the marts.
      await addOrder(db.ownerUrl, w, await addOrderDirectories(db.ownerUrl, w), 1, {
        status: null,
        nextAt: null,
      });
      return w;
    };
    const ok = await withOrder("Orders");
    const bad = await withOrder("No orders");
    await enqueue(db.ownerUrl, bad, "outlet_changed", { outlet_ids: [bad.outlet] });
    const { jobs, errors } = reporter();
    // The filling check and last prices of `bad` pass, its filling of orders fails.
    let calls = 0;
    const worker = createMartWorker({
      db: {
        ...app,
        withContext: (ctx, fn) =>
          ctx.projectId === bad.project && ++calls === 3
            ? Promise.reject(new Error("connection terminated"))
            : app.withContext(ctx, fn),
      },
      logger: silent,
      errors,
      pollSeconds: 3600,
      firstFill: true,
    });
    worker.wake();
    await worker.idle();
    await worker.stop();
    expect(await mart(db.ownerUrl, "fact_order", ok, "order_id")).toHaveLength(1);
    expect(await mart(db.ownerUrl, "fact_order_line", ok, "order_id")).toHaveLength(1);
    expect(await mart(db.ownerUrl, "fact_order", bad, "order_id")).toEqual([]);
    expect(jobs).toEqual([{ job: "marts.orders", project: bad.project }]);
    expect(await queued(bad)).toEqual([]);
  });
});
