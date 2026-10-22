// `rebuild-reports` (RFC-5 «Перестройка», S5-11, ADR-0064 п. 4): the marts from the working tables
// give the same rows as the events did; `--from` leaves earlier days alone; the first filling.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addPlan,
  addTask,
  addVisit,
  allMarts,
  createWorld,
  enqueue,
  migratedDatabase,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { processBatch } from "./outbox.ts";
import { needsFirstFill, projectContexts, rebuildProject } from "./rebuild.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let w: World;
let other: World;

beforeAll(async () => {
  db = await migratedDatabase();
  app = createAppDatabase({ connectionString: db.appUrl, max: 3 });
  w = await createWorld(db.ownerUrl, "Rebuild");
  other = await createWorld(db.ownerUrl, "Untouched");
});

afterAll(async () => {
  await app?.close();
});

const q = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);

/** Two days of visits, plans, photos and a task, each with the event the API would write. */
async function history(world: World) {
  const [p1] = world.products;
  for (const day of ["2026-10-12", "2026-10-13"]) {
    const plan = await addPlan(db.ownerUrl, world, day);
    await addPlan(db.ownerUrl, world, day, world.outlet2);
    const visit = await addVisit(db.ownerUrl, world, {
      date: day,
      plan,
      answers: [
        { key: "displays", value: ["a", "b"] },
        { key: "price", value: "4.99", product: p1 },
      ],
      photos: [{ key: "shelf_photo" }],
    });
    await enqueue(db.ownerUrl, world, "visit_accepted", { visit_id: visit.id, local_date: day });
    await enqueue(db.ownerUrl, world, "plan_changed", { dates: [day] });
  }
  const task = await addTask(db.ownerUrl, world, "2026-10-12 08:00Z", "2026-10-14");
  await enqueue(db.ownerUrl, world, "task_changed", { task_ids: [task] });
  await enqueue(db.ownerUrl, world, "outlet_changed");
  await enqueue(db.ownerUrl, world, "product_changed");
  await enqueue(db.ownerUrl, world, "member_changed", {
    user_ids: [world.worker, world.supervisor, world.admin],
  });
}

describe("rebuildProject", () => {
  test("gives the rows the events gave, and only for its project", async () => {
    await history(w);
    await history(other);
    for (let r = await processBatch(app, w.ctx); r.done > 0; r = await processBatch(app, w.ctx)) {}
    for (
      let r = await processBatch(app, other.ctx);
      r.done > 0;
      r = await processBatch(app, other.ctx)
    ) {}
    const fromEvents = await allMarts(db.ownerUrl, w);
    const untouched = await allMarts(db.ownerUrl, other);
    expect(fromEvents.fact_visit).toHaveLength(2);
    expect(fromEvents.fact_answer).toHaveLength(6);
    expect(fromEvents.fact_plan).toHaveLength(4);

    // Stray and stale rows of the project are replaced too.
    await q(`UPDATE rpt.dim_outlet SET chain = 'stale' WHERE project_id = $1`, [w.project]);
    await q(`DELETE FROM rpt.fact_answer WHERE project_id = $1 AND val_option = 'a'`, [w.project]);
    await q(`UPDATE rpt.fact_task SET status = 'done' WHERE project_id = $1`, [w.project]);
    const progress: number[] = [];
    const result = await rebuildProject(app, w.ctx, { onProgress: () => progress.push(1) });
    expect(result.days).toBe(2);
    expect(progress).toHaveLength(2);
    expect(await allMarts(db.ownerUrl, w)).toEqual(fromEvents);
    expect(await allMarts(db.ownerUrl, other)).toEqual(untouched);
  });

  test("--from rebuilds the facts of later days only", async () => {
    await q(`DELETE FROM rpt.fact_answer WHERE project_id = $1`, [w.project]);
    const result = await rebuildProject(app, w.ctx, { from: "2026-10-13" });
    expect(result.days).toBe(1);
    const days = await q(
      `SELECT DISTINCT visit_date::text AS d FROM rpt.fact_answer WHERE project_id = $1`,
      [w.project],
    );
    expect(days).toEqual([{ d: "2026-10-13" }]);
    await expect(rebuildProject(app, w.ctx, { from: "13.10.2026" })).rejects.toThrow("--from");
  });

  test("a project without visits or plans gets its dimensions", async () => {
    const empty = await createWorld(db.ownerUrl, "Empty");
    expect(await needsFirstFill(app, empty.ctx)).toBe(true);
    expect(await rebuildProject(app, empty.ctx)).toEqual({ days: 0 });
    expect(await needsFirstFill(app, empty.ctx)).toBe(false);
    expect((await allMarts(db.ownerUrl, empty)).dim_user).toHaveLength(3);
  });
});

describe("projectContexts", () => {
  test("every project with its tenant, or the one asked for", async () => {
    expect(await projectContexts(app, w.project)).toEqual([w.ctx]);
    expect(await projectContexts(app)).toEqual(expect.arrayContaining([w.ctx, other.ctx]));
    expect(await projectContexts(app, "00000000-0000-4000-8000-000000000000")).toEqual([]);
  });
});
