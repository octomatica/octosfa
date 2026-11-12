// Events of rpt_outbox applied to the marts (task 5.2: S5-2, S5-W1; ADR-0062, ADR-0064). Working
// rows are written as the owner, events as `reportsOutbox.enqueue` writes them; the worker's batch
// runs as sfa_app with the project's context — «a visit within a minute» is one call of the handler.
import { createAppDatabase } from "@sfa/db";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addOrder,
  addOrderDirectories,
  addPlan,
  addTask,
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
import { pendingProjects, processBatch } from "./outbox.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let w: World;
let other: World;

beforeAll(async () => {
  db = await migratedDatabase();
  app = createAppDatabase({ connectionString: db.appUrl, max: 4 });
  w = await createWorld(db.ownerUrl, "Main");
  other = await createWorld(db.ownerUrl, "Other");
});

afterAll(async () => {
  await app?.close();
});

const q = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);
const queued = async (world: World) =>
  (
    await q(`SELECT kind, attempts, last_error FROM rpt_outbox WHERE project_id = $1 ORDER BY id`, [
      world.project,
    ])
  ).map((r) => ({ kind: r.kind, attempts: r.attempts }));
/** Everything due of the project, as the loop would: batches until none is left. */
async function drain(world: World) {
  let done = 0;
  for (;;) {
    const result = await processBatch(app, world.ctx);
    expect(result.busy).toBe(false);
    done += result.done;
    if (result.done === 0) return done;
  }
}
const answersOf = async (visit: string) =>
  q(
    `SELECT question_key, product_id, val_bool, val_num::text, val_text, val_date_from::text,
            val_date_to::text, val_option, visit_date::text, user_id, outlet_id
       FROM rpt.fact_answer WHERE visit_id = $1
      ORDER BY question_key, product_id NULLS FIRST, val_option NULLS FIRST`,
    [visit],
  );

const DAY = "2026-10-14";

describe("visit_accepted (S5-2)", () => {
  test("a visit becomes facts: one row per answer, SKU and chosen option; photos uploaded", async () => {
    const plan = await addPlan(db.ownerUrl, w, DAY);
    const [p1, p2] = w.products;
    const visit = await addVisit(db.ownerUrl, w, {
      date: DAY,
      plan,
      answers: [
        { key: "visited", value: true },
        { key: "facings", value: 12 },
        { key: "comment", value: "All good" },
        { key: "format", value: "small" },
        { key: "displays", value: ["gondola", "fridge"] },
        { key: "delivery", value: "2026-10-10" },
        { key: "promo_period", value: { from: "2026-10-01", to: "2026-10-31" } },
        { key: "on_shelf", value: true, product: p1 },
        { key: "on_shelf", value: false, product: p2 },
        { key: "price", value: "12.50", product: p1 },
        { key: "shelf_photo", value: ["ignored"] },
      ],
      photos: [
        { key: "shelf_photo" },
        { key: "shelf_photo", takenAt: "2026-10-13 21:00Z" }, // 23:00 on the 13th in Warsaw: old
        { key: "shelf_photo", pending: true },
        { key: "shelf_photo", removed: true },
      ],
    });
    await enqueue(db.ownerUrl, w, "visit_accepted", { visit_id: visit.id, local_date: DAY });
    expect(await drain(w)).toBe(1);
    expect(await queued(w)).toEqual([]);

    const [fact] = await mart(db.ownerUrl, "fact_visit", w, "visit_id");
    expect(fact).toMatchObject({
      visit_id: visit.id,
      user_id: w.worker,
      supervisor_id: w.supervisor,
      outlet_id: w.outlet,
      visit_plan_id: plan,
      planned: true,
      status: "completed",
      cancel_reason_key: null,
      revision: 1,
      corrected: false,
      duration_seconds: 1200,
      template_key: "standard",
    });
    const common = { visit_date: DAY, user_id: w.worker, outlet_id: w.outlet };
    const none = {
      product_id: null,
      val_bool: null,
      val_num: null,
      val_text: null,
      val_date_from: null,
      val_date_to: null,
      val_option: null,
    };
    expect(await answersOf(visit.id)).toEqual(
      [
        { ...none, question_key: "comment", val_text: "All good" },
        {
          ...none,
          question_key: "delivery",
          val_date_from: "2026-10-10",
          val_date_to: "2026-10-10",
        },
        { ...none, question_key: "displays", val_option: "fridge" },
        { ...none, question_key: "displays", val_option: "gondola" },
        { ...none, question_key: "facings", val_num: "12" },
        { ...none, question_key: "format", val_option: "small" },
        { ...none, question_key: "on_shelf", product_id: p1, val_bool: true },
        { ...none, question_key: "on_shelf", product_id: p2, val_bool: false },
        { ...none, question_key: "price", product_id: p1, val_num: "12.50" },
        {
          ...none,
          question_key: "promo_period",
          val_date_from: "2026-10-01",
          val_date_to: "2026-10-31",
        },
        { ...none, question_key: "visited", val_bool: true },
      ]
        .map((row) => ({ ...row, ...common }))
        .sort((a, b) =>
          `${a.question_key}${a.product_id ?? ""}${a.val_option ?? ""}`.localeCompare(
            `${b.question_key}${b.product_id ?? ""}${b.val_option ?? ""}`,
          ),
        ),
    );
    const photos = await mart(db.ownerUrl, "fact_photo", w, "taken_at");
    expect(photos.map((p) => [p.photo_id, p.old_photo, p.question_key])).toEqual([
      [visit.photos[1], true, "shelf_photo"],
      [visit.photos[0], false, "shelf_photo"],
    ]);
    const [planFact] = await mart(db.ownerUrl, "fact_plan", w, "plan_id");
    expect(planFact).toMatchObject({
      plan_id: plan,
      visit_id: visit.id,
      visit_status: "completed",
    });
  });

  test("S5-W1: a repeated event, a correction and a cancellation give the rows of the last revision", async () => {
    const plan = await addPlan(db.ownerUrl, w, "2026-10-15");
    const visit = await addVisit(db.ownerUrl, w, {
      date: "2026-10-15",
      plan,
      answers: [{ key: "displays", value: ["gondola", "fridge"] }],
    });
    const event = { visit_id: visit.id, local_date: "2026-10-15" };
    await enqueue(db.ownerUrl, w, "visit_accepted", event);
    await enqueue(db.ownerUrl, w, "visit_accepted", event);
    await drain(w);
    await enqueue(db.ownerUrl, w, "visit_accepted", event);
    await drain(w);
    expect((await answersOf(visit.id)).map((a) => a.val_option)).toEqual(["fridge", "gondola"]);

    // Revision 2: one option, a new question.
    await q(`UPDATE visit SET revision = 2, corrected_at = now() WHERE id = $1`, [visit.id]);
    await setAnswers(db.ownerUrl, w, visit.id, "2026-10-15", [
      { key: "displays", value: ["fridge"] },
      { key: "visited", value: false },
    ]);
    await enqueue(db.ownerUrl, w, "visit_accepted", event);
    await drain(w);
    expect(
      (await answersOf(visit.id)).map((a) => [a.question_key, a.val_option, a.val_bool]),
    ).toEqual([
      ["displays", "fridge", null],
      ["visited", null, false],
    ]);
    const facts = await mart(db.ownerUrl, "fact_visit", w, "visit_id");
    expect(facts.filter((f) => f.visit_id === visit.id)).toEqual([
      expect.objectContaining({ revision: 2, corrected: true }),
    ]);

    // Cancelled: the reason, no answers, and the plan is not done by it.
    await setAnswers(db.ownerUrl, w, visit.id, "2026-10-15", []);
    await q(
      `UPDATE visit SET status = 'cancelled', cancel_reason_key = 'outlet_closed', cancelled_at = now(),
              revision = 3 WHERE id = $1`,
      [visit.id],
    );
    await enqueue(db.ownerUrl, w, "visit_accepted", event);
    await drain(w);
    expect(await answersOf(visit.id)).toEqual([]);
    const cancelled = (await mart(db.ownerUrl, "fact_visit", w, "visit_id")).find(
      (f) => f.visit_id === visit.id,
    );
    expect(cancelled).toMatchObject({ status: "cancelled", cancel_reason_key: "outlet_closed" });
    const planFact = (await mart(db.ownerUrl, "fact_plan", w, "plan_id")).find(
      (p) => p.plan_id === plan,
    );
    expect(planFact).toMatchObject({ visit_id: visit.id, visit_status: "cancelled" });

    // A second visit on the same plan serves it; the cancelled one does not.
    const redo = await addVisit(db.ownerUrl, w, { date: "2026-10-15", plan });
    await enqueue(db.ownerUrl, w, "visit_accepted", {
      visit_id: redo.id,
      local_date: "2026-10-15",
    });
    await drain(w);
    expect(
      (await mart(db.ownerUrl, "fact_plan", w, "plan_id")).find((p) => p.plan_id === plan),
    ).toMatchObject({ visit_id: redo.id, visit_status: "completed" });
  });

  test("S5-W1: two workers on the same events write the rows once", async () => {
    const visit = await addVisit(db.ownerUrl, w, {
      date: "2026-10-16",
      answers: [{ key: "displays", value: ["a", "b", "c"] }],
    });
    for (let i = 0; i < 5; i++) {
      await enqueue(db.ownerUrl, w, "visit_accepted", {
        visit_id: visit.id,
        local_date: "2026-10-16",
      });
    }
    // While another worker holds the project, a batch claims nothing.
    const holder = new pg.Client({ connectionString: db.appUrl });
    await holder.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `rpt:${w.project}`,
      ]);
      expect(await processBatch(app, w.ctx, 2)).toEqual({
        busy: true,
        done: 0,
        failed: [],
        photos: [],
        chatPhotos: [],
      });
    } finally {
      await holder.query("COMMIT");
      await holder.end();
    }
    // Racing batches: whichever order they take the lock in, the rows are written once.
    await Promise.all([processBatch(app, w.ctx, 2), processBatch(app, w.ctx, 2)]);
    await drain(w);
    expect(await answersOf(visit.id)).toHaveLength(3);
    expect(
      (await mart(db.ownerUrl, "fact_visit", w, "visit_id")).filter((f) => f.visit_id === visit.id),
    ).toHaveLength(1);
  });
});

describe("other events", () => {
  test("photo_completed writes the photo independently of its visit", async () => {
    const visit = await addVisit(db.ownerUrl, w, {
      date: "2026-10-17",
      photos: [{ key: "shelf_photo", pending: true }],
    });
    await enqueue(db.ownerUrl, w, "visit_accepted", {
      visit_id: visit.id,
      local_date: "2026-10-17",
    });
    await drain(w);
    const has = async () =>
      (await mart(db.ownerUrl, "fact_photo", w, "photo_id")).some(
        (p) => p.photo_id === visit.photos[0],
      );
    expect(await has()).toBe(false);
    await q(
      `UPDATE photo SET upload_status = 'uploaded', size_bytes = 10, sha256 = $2, uploaded_at = now(),
              expires_at = now() + interval '1 year' WHERE id = $1`,
      [visit.photos[0], "b".repeat(64)],
    );
    await enqueue(db.ownerUrl, w, "photo_completed", {
      photo_id: visit.photos[0],
      local_date: "2026-10-17",
    });
    await enqueue(db.ownerUrl, w, "photo_completed", {
      photo_id: visit.photos[0],
      local_date: "2026-10-17",
    });
    await drain(w);
    expect(await has()).toBe(true);
  });

  test("plan_changed: the plan of the dates and the link of their visits", async () => {
    const day = "2026-10-18";
    const visit = await addVisit(db.ownerUrl, w, { date: day });
    const plan = await addPlan(db.ownerUrl, w, day);
    const dropped = await addPlan(db.ownerUrl, w, day, w.outlet2);
    await enqueue(db.ownerUrl, w, "visit_accepted", { visit_id: visit.id, local_date: day });
    await enqueue(db.ownerUrl, w, "plan_changed", { dates: [day] });
    await drain(w);
    const plans = async () =>
      (await mart(db.ownerUrl, "fact_plan", w, "plan_id")).filter((p) =>
        [plan, dropped].includes(p.plan_id),
      );
    expect((await plans()).map((p) => p.plan_id).sort()).toEqual([plan, dropped].sort());
    expect((await plans()).find((p) => p.plan_id === plan)).toMatchObject({ visit_id: null });

    // An expansion links the visit to its plan and deactivates the other planned visit.
    await q(`UPDATE visit SET visit_plan_id = $2 WHERE id = $1`, [visit.id, plan]);
    await q(`UPDATE visit_plan SET active = false WHERE id = $1`, [dropped]);
    await enqueue(db.ownerUrl, w, "plan_changed", { dates: [day] });
    await drain(w);
    expect(await plans()).toEqual([
      expect.objectContaining({ plan_id: plan, visit_id: visit.id, visit_status: "completed" }),
    ]);
    expect(
      (await mart(db.ownerUrl, "fact_visit", w, "visit_id")).find((f) => f.visit_id === visit.id),
    ).toMatchObject({ visit_plan_id: plan, planned: true });
  });

  test("task_changed: status and the day it was set in the project's zone", async () => {
    // 23:30 UTC is already the next day in Warsaw.
    const task = await addTask(db.ownerUrl, w, "2026-10-18 23:30Z", "2026-10-20");
    await enqueue(db.ownerUrl, w, "task_changed", { task_ids: [task] });
    await drain(w);
    const row = async () =>
      (await mart(db.ownerUrl, "fact_task", w, "task_id")).find((t) => t.task_id === task);
    expect(await row()).toMatchObject({
      status: "open",
      author_id: w.supervisor,
      assignee_id: w.worker,
      photo_required: false,
    });
    const [created] = await q(
      `SELECT created_date::text AS d FROM rpt.fact_task WHERE task_id = $1`,
      [task],
    );
    expect(created?.d).toBe("2026-10-19");
    await q(`UPDATE visit_task SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [
      task,
    ]);
    await enqueue(db.ownerUrl, w, "task_changed", { task_ids: [task] });
    await drain(w);
    expect(await row()).toMatchObject({ status: "cancelled" });
  });

  test("order_accepted: the order and its lines with the server's sums (O.16, ADR-0140)", async () => {
    const dirs = await addOrderDirectories(db.ownerUrl, w);
    const order = await addOrder(
      db.ownerUrl,
      w,
      dirs,
      3,
      { status: null, nextAt: null },
      {
        acceptedAt: "2026-10-18T23:30:00Z",
        lines: [
          {
            product: w.products[0] as string,
            quantity: 4,
            lineSum: "40.00",
            vat: "7.48",
            weightKg: "1",
          },
        ],
      },
    );
    await enqueue(db.ownerUrl, w, "order_accepted", { order_id: order });
    await drain(w);
    const [fact] = await q(
      `SELECT order_date::text AS day, number, total_sum::text AS sum, line_count
         FROM rpt.fact_order WHERE order_id = $1`,
      [order],
    );
    // 23:30 UTC is already the next day in Warsaw.
    expect(fact).toEqual({ day: "2026-10-19", number: 3, sum: "40.0000", line_count: 1 });
    const lines = await q(
      `SELECT quantity, line_sum::text AS sum FROM rpt.fact_order_line WHERE order_id = $1`,
      [order],
    );
    expect(lines).toEqual([{ quantity: 4, sum: "40.0000" }]);
    expect(await queued(w)).toEqual([]);
  });

  test("outlet moved to another chain: only dim_outlet changes, facts stay", async () => {
    await enqueue(db.ownerUrl, w, "outlet_changed");
    await enqueue(db.ownerUrl, w, "product_changed");
    await drain(w);
    const facts = await mart(db.ownerUrl, "fact_visit", w, "visit_id");
    const answers = await mart(db.ownerUrl, "fact_answer", w, "visit_id, question_key, val_option");
    expect((await mart(db.ownerUrl, "dim_outlet", w, "external_code")).map((o) => o.chain)).toEqual(
      ["Biedronka", "Lidl"],
    );
    expect(await mart(db.ownerUrl, "dim_product", w, "external_code")).toHaveLength(2);

    await q(`UPDATE outlet SET chain = 'Żabka' WHERE id = $1`, [w.outlet]);
    await enqueue(db.ownerUrl, w, "outlet_changed", { outlet_ids: [w.outlet] });
    await drain(w);
    const outlets = await mart(db.ownerUrl, "dim_outlet", w, "external_code");
    expect(outlets.map((o) => o.chain)).toEqual(["Żabka", "Lidl"]);
    expect(outlets[0]).toMatchObject({ attributes: { Format: "S" }, timezone: "Europe/Warsaw" });
    expect(await mart(db.ownerUrl, "fact_visit", w, "visit_id")).toEqual(facts);
    expect(await mart(db.ownerUrl, "fact_answer", w, "visit_id, question_key, val_option")).toEqual(
      answers,
    );
  });

  test("member_changed: name, role, supervisor; a removed member keeps the name", async () => {
    await enqueue(db.ownerUrl, w, "member_changed", { user_ids: [w.worker, w.admin] });
    await drain(w);
    const users = async () => mart(db.ownerUrl, "dim_user", w, "user_id");
    expect((await users()).find((u) => u.user_id === w.worker)).toMatchObject({
      name: "Worker Main",
      role: "field_worker",
      supervisor_id: w.supervisor,
      is_member: true,
      deactivated_at: null,
    });
    await q(`UPDATE "user" SET name = 'Renamed', deactivated_at = now() WHERE id = $1`, [w.worker]);
    await q(`DELETE FROM project_membership WHERE project_id = $1 AND user_id = $2`, [
      w.project,
      w.admin,
    ]);
    await enqueue(db.ownerUrl, w, "member_changed", { user_ids: [w.worker, w.admin] });
    await drain(w);
    const after = await users();
    expect(after.find((u) => u.user_id === w.worker)).toMatchObject({
      name: "Renamed",
      is_member: true,
    });
    expect(after.find((u) => u.user_id === w.worker)?.deactivated_at).not.toBeNull();
    expect(after.find((u) => u.user_id === w.admin)).toMatchObject({
      name: "Admin Main",
      is_member: false,
    });
    expect(after).toHaveLength(2);
  });
});

describe("queue", () => {
  test("events of another project are neither seen nor applied under this project's context", async () => {
    const visit = await addVisit(db.ownerUrl, other, { date: DAY });
    await enqueue(db.ownerUrl, other, "visit_accepted", { visit_id: visit.id, local_date: DAY });
    expect(await drain(w)).toBe(0);
    expect(await queued(other)).toEqual([{ kind: "visit_accepted", attempts: 0 }]);
    // A visit id of another project in this project's event: RLS hides it, nothing is written.
    await enqueue(db.ownerUrl, w, "visit_accepted", { visit_id: visit.id, local_date: DAY });
    await drain(w);
    expect(await q(`SELECT 1 FROM rpt.fact_visit WHERE visit_id = $1`, [visit.id])).toEqual([]);
    expect(await pendingProjects(app)).toEqual([other.ctx]);
    await drain(other);
    expect(await mart(db.ownerUrl, "fact_visit", other, "visit_id")).toHaveLength(1);
    expect(await pendingProjects(app)).toEqual([]);
  });

  test("a broken event is put off with its error; the others of the batch are applied", async () => {
    const good = await addTask(db.ownerUrl, w, "2026-10-19 10:00Z", "2026-10-21");
    await enqueue(db.ownerUrl, w, "task_changed", { task_ids: [good] });
    await enqueue(db.ownerUrl, w, "task_changed", { task_ids: ["not-a-uuid"] });
    await enqueue(db.ownerUrl, w, "plan_changed", {});
    await enqueue(db.ownerUrl, w, "outlet_changed", { outlet_ids: [w.outlet] });
    const result = await processBatch(app, w.ctx);
    expect(result).toMatchObject({ busy: false, done: 2 });
    expect(result.failed.map((f) => f.kind).sort()).toEqual(["plan_changed", "task_changed"]);
    expect(
      (await mart(db.ownerUrl, "fact_task", w, "task_id")).some((t) => t.task_id === good),
    ).toBe(true);
    const left = await q(
      `SELECT kind, attempts, last_error, available_at > now() + interval '20 s' AS later
         FROM rpt_outbox WHERE project_id = $1 ORDER BY id`,
      [w.project],
    );
    expect(left).toEqual([
      { kind: "task_changed", attempts: 1, last_error: "not a uuid: not-a-uuid", later: true },
      {
        kind: "plan_changed",
        attempts: 1,
        last_error: "event payload: dates is missing",
        later: true,
      },
    ]);
    // Not due yet: the next batch leaves them alone.
    expect(await processBatch(app, w.ctx)).toMatchObject({ done: 0, failed: [] });
    expect(await pendingProjects(app)).toEqual([]);
    await q(`DELETE FROM rpt_outbox WHERE project_id = $1`, [w.project]);
  });

  test("a failing statement is put off with its SQLSTATE; a retry doubles the wait", async () => {
    // A value the question type cannot take: the SQL of the visit fails, with its SQLSTATE.
    const visit = await addVisit(db.ownerUrl, w, {
      date: "2026-10-19",
      answers: [{ key: "facings", value: "many" }],
    });
    await enqueue(db.ownerUrl, w, "visit_accepted", {
      visit_id: visit.id,
      local_date: "2026-10-19",
    });
    await q(`UPDATE rpt_outbox SET attempts = 3 WHERE project_id = $1`, [w.project]);
    const result = await processBatch(app, w.ctx);
    expect(result.failed).toHaveLength(1);
    const [row] = await q(
      `SELECT attempts, last_error,
              available_at - now() BETWEEN interval '230 s' AND interval '241 s' AS waits
         FROM rpt_outbox WHERE project_id = $1`,
      [w.project],
    );
    expect(row).toMatchObject({ attempts: 4, waits: true });
    expect(row?.last_error).toMatch(/^22P02: invalid input syntax for type numeric/);
    await q(`DELETE FROM rpt_outbox WHERE project_id = $1`, [w.project]);
    await setAnswers(db.ownerUrl, w, visit.id, "2026-10-19", []);
  });

  test("an event failing for weeks waits an hour, the wait does not overflow", async () => {
    await enqueue(db.ownerUrl, w, "task_changed", { task_ids: ["not-a-uuid"] });
    await q(`UPDATE rpt_outbox SET attempts = 5000 WHERE project_id = $1`, [w.project]);
    expect((await processBatch(app, w.ctx)).failed).toHaveLength(1);
    const [row] = await q(
      `SELECT attempts, available_at - now() BETWEEN interval '3590 s' AND interval '3601 s' AS waits
         FROM rpt_outbox WHERE project_id = $1`,
      [w.project],
    );
    expect(row).toMatchObject({ attempts: 5001, waits: true });
    await q(`DELETE FROM rpt_outbox WHERE project_id = $1`, [w.project]);
  });
});
