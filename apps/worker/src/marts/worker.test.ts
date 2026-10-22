// The loop of the mart worker (ADR-0064 п. 2, 4): a project that fails outside its savepoints or
// whose first filling fails does not hold up the other projects, and its events wait.
import { type AppDatabase, createAppDatabase } from "@sfa/db";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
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
});
