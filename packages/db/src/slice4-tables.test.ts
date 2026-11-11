// Tables of slice 4 (task 4.1, ADR-0050): the supervisor of a membership, supervisor tasks with
// `change_seq`, task results in answers and photos, the time of the last pull; migration 0023 on top
// of the schema and data before it. Isolation and grants are covered table by table in
// isolation.test.ts and platform.test.ts.
import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import {
  A,
  A_ROWS,
  A2,
  A2_OUTLET,
  createDatabase,
  MIGRATIONS_TIMEOUT,
  migratedDatabase,
  ownerQuery,
  rejectionCode,
  SUPERVISOR_A,
  seedFile,
} from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";
import { migrationsFolder, runMigrations, runSqlFile } from "./migrate.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
afterAll(() => app.close());

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: A.user };
const inA = (statement: ReturnType<typeof sql>) =>
  app.withContext(ctxA, (tx) => tx.execute(statement));
/** Tenant-level context: memberships of every project of tenant A. */
const inTenantA = (statement: ReturnType<typeof sql>) =>
  app.withContext({ tenantId: A.tenant, userId: A.user }, (tx) => tx.execute(statement));

/** Rows of gate/seed.sql. */
const ROWS = {
  membershipA: "0a000000-0000-4000-8000-000000000004",
  doneTask: "0a000000-0000-4000-8000-000000000081",
  a2Task: "0a000000-0000-4000-8000-000000000091",
};

/** A new account (only the owner creates accounts here) with a membership in a project of A. */
async function newMember(
  role: "field_worker" | "supervisor" | "project_admin",
  projectId: string = A.project,
) {
  const id = randomUUID();
  await q(`INSERT INTO "user" (id, email, name) VALUES ($1, $2, 'Member')`, [
    id,
    `${id}@example.test`,
  ]);
  await inTenantA(sql`INSERT INTO project_membership (tenant_id, project_id, user_id, role)
    VALUES (${A.tenant}, ${projectId}, ${id}, ${role})`);
  return id;
}
const setSupervisor = (userId: string, supervisorId: string | null, projectId = A.project) =>
  inTenantA(sql`UPDATE project_membership SET supervisor_id = ${supervisorId}
    WHERE project_id = ${projectId} AND user_id = ${userId}`);

describe("supervisor of a membership (ADR-0050 п. 2)", () => {
  test("a field worker and a supervisor report to a supervisor of the same project", async () => {
    const boss = await newMember("supervisor");
    const middle = await newMember("supervisor");
    const worker = await newMember("field_worker");
    await setSupervisor(middle, boss);
    await setSupervisor(worker, middle);
    const rows = await q<{ user_id: string; supervisor_id: string | null }>(
      `SELECT user_id, supervisor_id FROM project_membership WHERE user_id = ANY($1) ORDER BY 1`,
      [[boss, middle, worker]],
    );
    expect(Object.fromEntries(rows.map((r) => [r.user_id, r.supervisor_id]))).toEqual({
      [boss]: null,
      [middle]: boss,
      [worker]: middle,
    });
  });

  test("the seeded member A reports to supervisor A; other members report to nobody", async () => {
    const rows = await q<{ id: string; supervisor_id: string | null }>(
      // Seeded rows only: the tests above add their own.
      "SELECT id, supervisor_id FROM project_membership WHERE id::text LIKE '0_000000-%' ORDER BY id",
    );
    expect(rows.filter((r) => r.supervisor_id !== null)).toEqual([
      { id: ROWS.membershipA, supervisor_id: SUPERVISOR_A },
    ]);
  });

  test("the supervisor must have the supervisor role", async () => {
    const worker = await newMember("field_worker");
    for (const role of ["field_worker", "project_admin"] as const) {
      const notSupervisor = await newMember(role);
      expect(await rejectionCode(setSupervisor(worker, notSupervisor))).toBe("23503");
    }
  });

  test("the supervisor must be a member of the same project", async () => {
    const worker = await newMember("field_worker");
    const elsewhere = await newMember("supervisor", A2.project);
    expect(await rejectionCode(setSupervisor(worker, elsewhere))).toBe("23503");
    expect(await rejectionCode(setSupervisor(worker, randomUUID()))).toBe("23503");
  });

  test("only field workers and supervisors report to someone, and never to themselves", async () => {
    const boss = await newMember("supervisor");
    const admin = await newMember("project_admin");
    expect(await rejectionCode(setSupervisor(admin, boss))).toBe("23514");
    expect(await rejectionCode(setSupervisor(boss, boss))).toBe("23514");
  });

  test("a supervisor with a team keeps the role and the membership", async () => {
    const boss = await newMember("supervisor");
    const worker = await newMember("field_worker");
    await setSupervisor(worker, boss);
    const demote = inTenantA(sql`UPDATE project_membership SET role = 'field_worker'
      WHERE project_id = ${A.project} AND user_id = ${boss}`);
    expect(await rejectionCode(demote)).toBe("23503");
    const remove = inTenantA(sql`DELETE FROM project_membership
      WHERE project_id = ${A.project} AND user_id = ${boss}`);
    expect(await rejectionCode(remove)).toBe("23503");
    // Once the team moves away, the role can change.
    await setSupervisor(worker, null);
    await inTenantA(sql`UPDATE project_membership SET role = 'field_worker'
      WHERE project_id = ${A.project} AND user_id = ${boss}`);
  });

  test("supervisor_role is generated and cannot be written", async () => {
    const write = inTenantA(sql`UPDATE project_membership SET supervisor_role = 'field_worker'
      WHERE id = ${ROWS.membershipA}`);
    expect(await rejectionCode(write)).toBe("428C9");
  });
});

/** A new open task of project A for member A at the seeded outlet. */
async function newTask(fields: { assignee?: string; outlet?: string } = {}) {
  const id = randomUUID();
  const rows = await inA(sql`INSERT INTO visit_task
      (id, tenant_id, project_id, author_id, assignee_id, outlet_id, due_date, description)
    VALUES (${id}, ${A.tenant}, ${A.project}, ${SUPERVISOR_A}, ${fields.assignee ?? A.user},
      ${fields.outlet ?? A_ROWS.outlet}, '2026-10-25', 'Check the shelf')
    RETURNING change_seq`);
  return { id, seq: Number(rows.rows[0]?.change_seq) };
}
const taskSeq = async (id: string) =>
  Number(
    (await q<{ s: string }>("SELECT change_seq AS s FROM visit_task WHERE id = $1", [id]))[0]?.s,
  );
const updateTask = (id: string, set: ReturnType<typeof sql>) =>
  inA(sql`UPDATE visit_task SET ${set} WHERE id = ${id}`);

describe("visit_task (RFC-0 VisitTask, ADR-0050 п. 1, 3)", () => {
  test("change_seq: an insert takes the next value, a change grows it, a no-op keeps it", async () => {
    const first = await newTask();
    const second = await newTask();
    expect(second.seq).toBeGreaterThan(first.seq);
    await updateTask(first.id, sql`description = 'Check the shelf twice', updated_at = now()`);
    const after = await taskSeq(first.id);
    expect(after).toBeGreaterThan(second.seq);
    await updateTask(first.id, sql`description = 'Check the shelf twice'`);
    expect(await taskSeq(first.id)).toBe(after);
  });

  test("a new task is open, without a photo requirement, result or example photo", async () => {
    const { id } = await newTask();
    const [row] = await q("SELECT * FROM visit_task WHERE id = $1", [id]);
    expect(row).toMatchObject({
      status: "open",
      photo_required: false,
      done_at: null,
      done_visit_id: null,
      cancelled_at: null,
      example_photo_id: null,
    });
  });

  test("the assignee is a member of the project; the outlet belongs to it", async () => {
    const stranger = randomUUID();
    await q(`INSERT INTO "user" (id, email, name) VALUES ($1, $2, 'Stranger')`, [
      stranger,
      `${stranger}@example.test`,
    ]);
    expect(await rejectionCode(newTask({ assignee: stranger }))).toBe("23503");
    expect(await rejectionCode(newTask({ assignee: A2.user }))).toBe("23503");
    expect(await rejectionCode(newTask({ outlet: A2_OUTLET }))).toBe("23503");
  });

  test("done: time and visit are set exactly when done, the visit is of the project", async () => {
    const { id } = await newTask();
    expect(await rejectionCode(updateTask(id, sql`status = 'done'`))).toBe("23514");
    expect(await rejectionCode(updateTask(id, sql`done_at = now()`))).toBe("23514");
    expect(
      await rejectionCode(
        updateTask(id, sql`status = 'done', done_at = now(), done_visit_id = ${A_ROWS.visit}`),
      ),
    ).toBe("23514");
    expect(
      await rejectionCode(
        updateTask(
          id,
          sql`status = 'done', done_at = now(), done_visit_id = ${A_ROWS.visit}, done_visit_local_date = '2026-10-17'`,
        ),
      ),
    ).toBe("23503");
    await updateTask(
      id,
      sql`status = 'done', done_at = now(), done_visit_id = ${A_ROWS.visit}, done_visit_local_date = '2026-10-16'`,
    );
  });

  test("cancelled: the time is set exactly when cancelled", async () => {
    const { id } = await newTask();
    expect(await rejectionCode(updateTask(id, sql`status = 'cancelled'`))).toBe("23514");
    expect(await rejectionCode(updateTask(id, sql`cancelled_at = now()`))).toBe("23514");
    await updateTask(id, sql`status = 'cancelled', cancelled_at = now()`);
  });

  test("the description is not blank; `expired` is not a stored status", async () => {
    const { id } = await newTask();
    expect(await rejectionCode(updateTask(id, sql`description = '  '`))).toBe("23514");
    expect(await rejectionCode(updateTask(id, sql`status = 'expired'`))).toBe("22P02");
  });

  test("example photo: id and key together; size, hash and time only after upload", async () => {
    const { id } = await newTask();
    const photoId = randomUUID();
    expect(await rejectionCode(updateTask(id, sql`example_photo_id = ${photoId}`))).toBe("23514");
    expect(
      await rejectionCode(
        updateTask(
          id,
          sql`example_photo_size_bytes = 10, example_photo_sha256 = ${"a".repeat(64)},
          example_photo_uploaded_at = now()`,
        ),
      ),
    ).toBe("23514");
    await updateTask(
      id,
      sql`example_photo_id = ${photoId}, example_photo_storage_key = ${`${A.project}/tasks/${id}/${photoId}.jpg`}`,
    );
    expect(await rejectionCode(updateTask(id, sql`example_photo_uploaded_at = now()`))).toBe(
      "23514",
    );
    expect(
      await rejectionCode(
        updateTask(
          id,
          sql`example_photo_size_bytes = 10, example_photo_sha256 = 'nothex',
          example_photo_uploaded_at = now()`,
        ),
      ),
    ).toBe("23514");
    await updateTask(
      id,
      sql`example_photo_size_bytes = 10, example_photo_sha256 = ${"a".repeat(64)},
        example_photo_uploaded_at = now()`,
    );
  });

  test("sfa_app changes neither author, assignee nor outlet, and deletes nothing", async () => {
    const { id } = await newTask();
    for (const set of [
      sql`author_id = ${A.user}`,
      sql`assignee_id = ${A.user}`,
      sql`outlet_id = ${A_ROWS.outlet}`,
      sql`project_id = ${A.project}`,
    ]) {
      expect(await rejectionCode(updateTask(id, set))).toBe("42501");
    }
    expect(await rejectionCode(inA(sql`DELETE FROM visit_task WHERE id = ${id}`))).toBe("42501");
  });
});

/** Answer or photo of the seeded visit of project A, inserted under sfa_app. */
const addAnswer = (fields: { questionKey?: string; taskId?: string; productId?: string }) =>
  inA(sql`INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, task_id,
      product_id, value)
    VALUES (${A.tenant}, ${A.project}, ${A_ROWS.visit}, '2026-10-16', ${fields.questionKey ?? null},
      ${fields.taskId ?? null}, ${fields.productId ?? null}, '{"done": true, "comment": null}')`);
const addPhoto = (fields: { questionKey?: string; taskId?: string; productId?: string }) => {
  const id = randomUUID();
  return inA(sql`INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, question_key,
      task_id, product_id, storage_key, taken_at, source)
    VALUES (${id}, ${A.tenant}, ${A.project}, ${A_ROWS.visit}, '2026-10-16',
      ${fields.questionKey ?? null}, ${fields.taskId ?? null}, ${fields.productId ?? null},
      ${`${A.project}/2026/10/${A_ROWS.visit}/${id}.jpg`}, '2026-10-16 08:10+00', 'camera')`);
};
const SKU_A = "0a000000-0000-4000-8000-000000000041";

describe("task results in answers and photos (RFC-0 Answer, Photo; ADR-0050 п. 4)", () => {
  test.each([
    ["answer", addAnswer],
    ["photo", addPhoto],
  ] as const)("%s: either a question or a task, a task without SKU", async (_, add) => {
    const { id: task } = await newTask();
    expect(await rejectionCode(add({}))).toBe("23514");
    expect(await rejectionCode(add({ questionKey: "q_both", taskId: task }))).toBe("23514");
    expect(await rejectionCode(add({ taskId: task, productId: SKU_A }))).toBe("23514");
    await add({ taskId: task });
  });

  test.each([
    ["answer", addAnswer],
    ["photo", addPhoto],
  ] as const)("%s: the task belongs to the project of the visit", async (_, add) => {
    expect(await rejectionCode(add({ taskId: ROWS.a2Task }))).toBe("23503");
    expect(await rejectionCode(add({ taskId: randomUUID() }))).toBe("23503");
  });

  test("one result per task in a visit; answers to questions stay unique as before", async () => {
    const { id: task } = await newTask();
    await addAnswer({ taskId: task });
    expect(await rejectionCode(addAnswer({ taskId: task }))).toBe("23505");
    await addAnswer({ taskId: (await newTask()).id });
    await addAnswer({ questionKey: "q_unique" });
    expect(await rejectionCode(addAnswer({ questionKey: "q_unique" }))).toBe("23505");
    await addAnswer({ questionKey: "q_unique", productId: SKU_A });
    expect(await rejectionCode(addAnswer({ questionKey: "q_unique", productId: SKU_A }))).toBe(
      "23505",
    );
  });

  test("a correction may move a photo into a task result (column grant)", async () => {
    const { id: task } = await newTask();
    await inA(sql`UPDATE photo SET question_key = NULL, task_id = ${task}
      WHERE id = ${A_ROWS.photo} AND local_date = '2026-10-16'`);
    const [row] = await q<{ task_id: string }>("SELECT task_id FROM photo WHERE id = $1", [
      A_ROWS.photo,
    ]);
    expect(row?.task_id).toBe(task);
  });

  test("the seeded result of the done task is an answer and a photo of its visit", async () => {
    const answers = await q("SELECT question_key, value FROM answer WHERE task_id = $1", [
      ROWS.doneTask,
    ]);
    expect(answers).toEqual([
      { question_key: null, value: { done: true, comment: "Stand is in place" } },
    ]);
    const photos = await q("SELECT count(*)::int AS n FROM photo WHERE task_id = $1", [
      ROWS.doneTask,
    ]);
    expect(photos).toEqual([{ n: 1 }]);
  });
});

describe("user_sync_state (Г9, ADR-0050 п. 5)", () => {
  const upsert = (at: string) =>
    inA(sql`INSERT INTO user_sync_state (tenant_id, project_id, user_id, last_pull_at)
      VALUES (${A.tenant}, ${A.project}, ${A.user}, ${at})
      ON CONFLICT (project_id, user_id) DO UPDATE
        SET last_pull_at = excluded.last_pull_at, updated_at = now()`);

  test("sfa_app upserts one row per user and project", async () => {
    await upsert("2026-10-21 08:00+00");
    await upsert("2026-10-21 09:00+00");
    const rows = await q<{ last_pull_at: Date }>(
      "SELECT last_pull_at FROM user_sync_state WHERE project_id = $1 AND user_id = $2",
      [A.project, A.user],
    );
    expect(rows.map((r) => r.last_pull_at.toISOString())).toEqual(["2026-10-21T09:00:00.000Z"]);
  });

  test("the time of the last pull is required", async () => {
    const insert = inA(sql`INSERT INTO user_sync_state (tenant_id, project_id, user_id)
      VALUES (${A.tenant}, ${A.project}, ${SUPERVISOR_A})`);
    expect(await rejectionCode(insert)).toBe("23502");
  });
});

// Gate 6 for this migration in particular: the schema and data before 0023 stay as they are.
test(
  "migration 0023 keeps existing memberships, answers and photos as they were",
  async () => {
    const tmp = mkdtempSync(join(tmpdir(), "sfa-slice4-"));
    try {
      const before = join(tmp, "before");
      cpSync(migrationsFolder, before, { recursive: true });
      const journalFile = join(before, "meta", "_journal.json");
      const journal = JSON.parse(readFileSync(journalFile, "utf8"));
      const at = journal.entries.findIndex((e: { tag: string }) => e.tag === "0023_slice4_tables");
      expect(at).toBeGreaterThan(0);
      journal.entries = journal.entries.slice(0, at);
      writeFileSync(journalFile, JSON.stringify(journal));
      const seed = readFileSync(seedFile, "utf8");
      const cut = seed.indexOf("\n-- Slice 4");
      expect(cut).toBeGreaterThan(0);
      const seedBefore = join(tmp, "seed-before.sql");
      writeFileSync(seedBefore, seed.slice(0, cut));

      const ownerUrl = await createDatabase();
      await runMigrations(ownerUrl, before);
      await runSqlFile(ownerUrl, seedBefore);
      const snapshot = async () => ({
        memberships: await ownerQuery(
          ownerUrl,
          "SELECT id, project_id, user_id, role FROM project_membership ORDER BY id",
        ),
        answers: await ownerQuery(
          ownerUrl,
          "SELECT id, question_key, product_id, value FROM answer ORDER BY id",
        ),
        photos: await ownerQuery(
          ownerUrl,
          "SELECT id, question_key, product_id FROM photo ORDER BY id",
        ),
      });
      const was = await snapshot();
      await runMigrations(ownerUrl);
      expect(await snapshot()).toEqual(was);
      for (const [table, column] of [
        ["project_membership", "supervisor_id"],
        ["answer", "task_id"],
        ["photo", "task_id"],
      ]) {
        const [row] = await ownerQuery(
          ownerUrl,
          `SELECT count(*)::int AS n FROM ${table} WHERE ${column} IS NOT NULL`,
        );
        expect({ table, n: row?.n }).toEqual({ table, n: 0 });
      }
      const [roles] = await ownerQuery(
        ownerUrl,
        "SELECT count(*)::int AS n FROM project_membership WHERE supervisor_role <> 'supervisor'",
      );
      expect(roles?.n).toBe(0);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  },
  MIGRATIONS_TIMEOUT,
);
