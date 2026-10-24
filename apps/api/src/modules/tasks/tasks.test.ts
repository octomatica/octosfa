// S4-T1, S4-6 on the API, S4-8 (task 4.6, ADR-0054): setting a task from the phone (idempotent),
// change and cancellation, the admin list and card, overdue in the project's zone, stream `tasks`,
// rights by role and subtree, isolation — against Postgres in a container.
import { createAppDatabase, sql, visitTask } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, pushEvents, query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { fingerprint, tasksScope } from "../sync/service.ts";
import {
  decodeCursor,
  effectiveStatus,
  encodeCursor,
  localDate,
  taskContentHash,
} from "./service.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;

/** Second team in project A: supervisor `sup2` over `w2`; `gone` — deactivated, under `supervisor`. */
export const PEOPLE = {
  sup2: { id: "0c000000-0000-4000-8000-0000000000a1", email: "sup2@example.test" },
  w2: { id: "0c000000-0000-4000-8000-0000000000a2", email: "w2@example.test" },
  gone: { id: "0c000000-0000-4000-8000-0000000000a3", email: "gone@example.test" },
};

const OUT = {
  second: "0d000000-0000-4000-8000-0000000000a2",
  inactive: "0d000000-0000-4000-8000-0000000000a3",
};

const T = {
  a: "1a000000-0000-4000-8000-000000000001",
  b: "1a000000-0000-4000-8000-000000000002",
  c: "1a000000-0000-4000-8000-000000000003",
  old: "1a000000-0000-4000-8000-000000000004",
  done: "1a000000-0000-4000-8000-000000000005",
  inB: "1a000000-0000-4000-8000-0000000000b1",
};

async function seed(db: TestDatabase) {
  await seedVisits(db);
  for (const [key, u] of Object.entries(PEOPLE)) {
    await query(
      db.ownerUrl,
      `INSERT INTO "user" (id, email, name, password_hash, deactivated_at)
       SELECT $1, $2, $3, password_hash, $4::timestamptz FROM "user" WHERE id = $5`,
      [u.id, u.email, key, key === "gone" ? "2026-10-01T00:00:00Z" : null, USERS.fieldWorker.id],
    );
  }
  const members: [string, string, string | null][] = [
    [PEOPLE.sup2.id, "supervisor", null],
    [PEOPLE.w2.id, "field_worker", PEOPLE.sup2.id],
    [PEOPLE.gone.id, "field_worker", USERS.supervisor.id],
  ];
  for (const [user, role, supervisor] of members) {
    await query(
      db.ownerUrl,
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role, supervisor_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [IDS.tenant, P, user, role, supervisor],
    );
  }
  await query(db.ownerUrl, "UPDATE project_membership SET supervisor_id = $1 WHERE user_id = $2", [
    USERS.supervisor.id,
    USERS.fieldWorker.id,
  ]);
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone, active)
     VALUES ($1, $3, $4, 'O-2', 'Second', 'Europe/Warsaw', true),
            ($2, $3, $4, 'O-3', 'Closed', 'Europe/Warsaw', false)`,
    [OUT.second, OUT.inactive, IDS.tenant, P],
  );
  // Project B: a task of its worker, written as the owner.
  await query(
    db.ownerUrl,
    `INSERT INTO visit_task (id, tenant_id, project_id, author_id, assignee_id, outlet_id, due_date, description)
     VALUES ($1, $2, $3, $4, $4, $5, '2026-10-20', 'B task')`,
    [T.inB, B.tenant, B.project, B.worker.id, OUTLET.b],
  );
}

let h: Harness;
const tokens = {
  supervisor: "",
  worker: "",
  w2: "",
  workerB: "",
  sup2: "",
  admin: "",
  adminSupervisor: "",
  adminObserver: "",
  platform: "",
};

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

// Thursday 2026-10-15, 10:00 in Warsaw (the project's zone).
beforeAll(async () => {
  h = await harness(undefined, { seed, start: new Date("2026-10-15T08:00:00Z") });
  tokens.supervisor = await mobileToken(h, USERS.supervisor.email);
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  tokens.w2 = await mobileToken(h, PEOPLE.w2.email);
  tokens.sup2 = await mobileToken(h, PEOPLE.sup2.email);
  tokens.workerB = await mobileToken(h, B.worker.email);
  tokens.admin = await adminToken(USERS.projectAdmin.email);
  tokens.adminSupervisor = await adminToken(USERS.supervisor.email);
  tokens.adminObserver = await adminToken(USERS.observer.email);
  tokens.platform = await adminToken(USERS.platformAdmin.email);
});

afterAll(async () => {
  await h?.close();
});

const task = (over: Record<string, unknown> = {}) => ({
  assignee_id: USERS.fieldWorker.id,
  outlet_id: OUTLET.a,
  due_date: "2026-10-15",
  description: "Сфотографировать новую выкладку",
  photo_required: true,
  ...over,
});

function put(token: string, id: string, body: object, project = P) {
  return h.app.inject({
    method: "PUT",
    url: `${MOBILE}/projects/${project}/tasks/${id}`,
    headers: { authorization: `Bearer ${token}` },
    payload: body,
  });
}

function patch(token: string, id: string, body: object, surface: string = MOBILE) {
  return h.app.inject({
    method: "PATCH",
    url: `${surface}/projects/${P}/tasks/${id}`,
    headers: { authorization: `Bearer ${token}` },
    payload: body,
  });
}

function admin(token: string, method: "GET" | "POST", path: string, payload?: object) {
  return h.app.inject({
    method,
    url: `${ADMIN}${path}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload } : {}),
  });
}

interface TaskRecord {
  id: string;
  assignee_id: string;
  author_id: string;
  due_date: string;
  expires_at: string;
  description: string;
  status: string;
  done_at: string | null;
  example_photo_id: string | null;
  example_photo_uploaded: boolean;
}

async function pullTasks(token: string, cursor: string | null = null, project = P) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${project}/sync/pull`,
    headers: { authorization: `Bearer ${token}` },
    payload: { streams: { tasks: { cursor } } },
  });
  expect(res.statusCode).toBe(200);
  return res.json().streams.tasks as {
    records: TaskRecord[];
    next_cursor: string | null;
    has_more: boolean;
    scope_changed: boolean;
  };
}

const countTasks = async (id: string) =>
  Number(
    (await query(h.db.ownerUrl, "SELECT count(*) AS n FROM visit_task WHERE id = $1", [id]))[0]?.n,
  );

describe("S4-T1: PUT /tasks/{uuid} — idempotent, rights", () => {
  test("a supervisor sets a task to their team: 201 with the record of the stream", async () => {
    const res = await put(tokens.supervisor, T.a, task());
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: T.a,
      assignee_id: USERS.fieldWorker.id,
      author_id: USERS.supervisor.id,
      outlet_id: OUTLET.a,
      due_date: "2026-10-15",
      // Midnight after the 15th in Warsaw (CEST, UTC+2).
      expires_at: "2026-10-15T22:00:00.000Z",
      description: "Сфотографировать новую выкладку",
      photo_required: true,
      status: "open",
      done_at: null,
      example_photo_id: null,
      example_photo_uploaded: false,
    });
    expect(h.sink.lines).toContainEqual(
      expect.objectContaining({ msg: "tasks.created", task_id: T.a, user_id: USERS.supervisor.id }),
    );
    // No text of the task in the log.
    expect(JSON.stringify(h.sink.lines)).not.toContain("выкладку");
    // ADR-0062 п. 8: ids only, no text in the mart event either.
    expect(await martEvents(h.db.ownerUrl, { mentions: T.a })).toEqual([
      { kind: "task_changed", project_id: IDS.project, payload: { task_ids: [T.a] } },
    ]);
    // P-1: a push to the assignee, ids only (ADR-0118).
    expect(await pushEvents(h.db.ownerUrl, { entity: T.a })).toEqual([
      {
        kind: "task.assigned",
        project_id: IDS.project,
        entity_id: T.a,
        recipients: [USERS.fieldWorker.id],
      },
    ]);
  });

  test("the same body again — 200 without a duplicate, ids in any case", async () => {
    const res = await put(
      tokens.supervisor,
      T.a.toUpperCase(),
      task({ assignee_id: USERS.fieldWorker.id.toUpperCase() }),
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().id).toBe(T.a);
    expect(await countTasks(T.a)).toBe(1);
    expect(await martEvents(h.db.ownerUrl, { mentions: T.a })).toHaveLength(1);
    expect(await pushEvents(h.db.ownerUrl, { entity: T.a })).toHaveLength(1);
  });

  test("another body with the same UUID — 409 conflict, nothing changes", async () => {
    const res = await put(tokens.supervisor, T.a, task({ description: "Другое" }));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "conflict" });
    const [row] = await query(h.db.ownerUrl, "SELECT description FROM visit_task WHERE id = $1", [
      T.a,
    ]);
    expect(row?.description).toBe("Сфотографировать новую выкладку");
  });

  test("the same body from another user — 409", async () => {
    const res = await put(tokens.sup2, T.a, task({ assignee_id: PEOPLE.w2.id }));
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("conflict");
  });

  test("a UUID taken in another project — 409, not a leak", async () => {
    const res = await put(tokens.supervisor, T.inB, task());
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("conflict");
  });

  test("outside the subtree — 403; a field worker — 403", async () => {
    const other = await put(tokens.supervisor, T.b, task({ assignee_id: PEOPLE.w2.id }));
    expect(other.statusCode).toBe(403);
    const worker = await put(tokens.worker, T.b, task());
    expect(worker.statusCode).toBe(403);
    expect(await countTasks(T.b)).toBe(0);
    expect(await pushEvents(h.db.ownerUrl, { entity: T.b })).toEqual([]);
  });

  test("a deactivated assignee — 422 invalid_assignee; an inactive or foreign outlet — 422 invalid_outlet", async () => {
    const gone = await put(tokens.supervisor, T.b, task({ assignee_id: PEOPLE.gone.id }));
    expect(gone.statusCode).toBe(422);
    expect(gone.json().code).toBe("invalid_assignee");
    const closed = await put(tokens.supervisor, T.b, task({ outlet_id: OUT.inactive }));
    expect(closed.statusCode).toBe(422);
    expect(closed.json().code).toBe("invalid_outlet");
    const foreign = await put(tokens.supervisor, T.b, task({ outlet_id: OUTLET.b }));
    expect(foreign.json().code).toBe("invalid_outlet");
    expect(await countTasks(T.b)).toBe(0);
  });

  test("the supervisor sets a task to themselves; a due date in the past is accepted (offline)", async () => {
    const res = await put(
      tokens.supervisor,
      T.c,
      task({ assignee_id: USERS.supervisor.id, due_date: "2026-10-14", photo_required: false }),
    );
    expect(res.statusCode).toBe(201);
    // One's own task: no visible push, the other devices sync.
    expect(await pushEvents(h.db.ownerUrl, { entity: T.c })).toEqual([]);
    expect(await pushEvents(h.db.ownerUrl, { kind: "sync" })).toContainEqual(
      expect.objectContaining({ recipients: [USERS.supervisor.id] }),
    );
  });

  test("an assignee id in upper case is in the subtree: 201", async () => {
    const id = "1a000000-0000-4000-8000-000000000013";
    const res = await put(
      tokens.supervisor,
      id,
      task({ assignee_id: USERS.fieldWorker.id.toUpperCase(), outlet_id: OUT.second }),
    );
    expect(res.statusCode).toBe(201);
    expect(res.json().assignee_id).toBe(USERS.fieldWorker.id);
  });

  test("not by the schema — 400; another project — 403; an admin token — 401", async () => {
    expect((await put(tokens.supervisor, T.b, task({ description: "   " }))).statusCode).toBe(400);
    expect((await put(tokens.supervisor, T.b, task({ due_date: "2026-02-30" }))).statusCode).toBe(
      400,
    );
    expect((await put(tokens.supervisor, T.b, task(), B.project)).statusCode).toBe(403);
    expect((await put(tokens.admin, T.b, task())).statusCode).toBe(401);
  });
});

describe("S4-6 on the API: change, cancel, closed tasks", () => {
  const id = "1a000000-0000-4000-8000-000000000010";

  beforeAll(async () => {
    expect((await put(tokens.supervisor, id, task({ outlet_id: OUT.second }))).statusCode).toBe(
      201,
    );
  });

  test("the worker gets the task, then its new due date, then the cancellation", async () => {
    const syncs = async () =>
      (await pushEvents(h.db.ownerUrl, { kind: "sync", recipient: USERS.fieldWorker.id })).length;
    const before = await syncs();
    const first = await pullTasks(tokens.worker);
    const mine = first.records.find((r) => r.id === id);
    expect(mine).toMatchObject({ status: "open", due_date: "2026-10-15" });

    const moved = await patch(tokens.supervisor, id, { due_date: "2026-10-17" });
    expect(moved.statusCode).toBe(200);
    expect(moved.json()).toMatchObject({
      due_date: "2026-10-17",
      expires_at: "2026-10-17T22:00:00.000Z",
    });
    const second = await pullTasks(tokens.worker, first.next_cursor);
    expect(second.records.map((r) => [r.id, r.due_date])).toEqual([[id, "2026-10-17"]]);

    const cancelled = await patch(tokens.supervisor, id, { status: "cancelled" });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().status).toBe("cancelled");
    const third = await pullTasks(tokens.worker, second.next_cursor);
    expect(third.records.map((r) => [r.id, r.status])).toEqual([[id, "cancelled"]]);
    expect(h.sink.lines).toContainEqual(
      expect.objectContaining({ msg: "tasks.changed", task_id: id, cancelled: true }),
    );
    // P-7: each change wakes the worker's phones with a silent sync.
    expect((await syncs()) - before).toBe(2);
    // The move of the due date and the cancellation.
    expect(
      (await martEvents(h.db.ownerUrl, { mentions: id })).filter((e) => e.kind === "task_changed"),
    ).toHaveLength(3);
  });

  test("cancelling again — 200 without a change; editing a cancelled task — 409 task_closed", async () => {
    const before = await query(h.db.ownerUrl, "SELECT change_seq FROM visit_task WHERE id = $1", [
      id,
    ]);
    expect((await patch(tokens.supervisor, id, { status: "cancelled" })).statusCode).toBe(200);
    const after = await query(h.db.ownerUrl, "SELECT change_seq FROM visit_task WHERE id = $1", [
      id,
    ]);
    expect(after).toEqual(before);
    const edit = await patch(tokens.supervisor, id, { description: "Новое" });
    expect(edit.statusCode).toBe(409);
    expect(edit.json().code).toBe("task_closed");
  });

  test("PATCH of a done task — 409 task_closed (both apps)", async () => {
    expect((await put(tokens.supervisor, T.done, task())).statusCode).toBe(201);
    await query(
      h.db.ownerUrl,
      `UPDATE visit_task SET status = 'done', done_at = now(), done_visit_id = $2,
              done_visit_local_date = '2026-10-15' WHERE id = $1`,
      [T.done, "0e000000-0000-4000-8000-000000000001"],
    );
    const mobile = await patch(tokens.supervisor, T.done, { status: "cancelled" });
    expect(mobile.statusCode).toBe(409);
    expect(mobile.json().code).toBe("task_closed");
    expect((await patch(tokens.admin, T.done, { due_date: "2026-10-20" }, ADMIN)).statusCode).toBe(
      409,
    );
  });

  test("the last change by server time wins: admin, then the phone", async () => {
    const t = "1a000000-0000-4000-8000-000000000011";
    expect((await put(tokens.supervisor, t, task())).statusCode).toBe(201);
    expect((await patch(tokens.admin, t, { description: "Из админки" }, ADMIN)).statusCode).toBe(
      200,
    );
    expect((await patch(tokens.supervisor, t, { description: "С телефона" })).statusCode).toBe(200);
    const [row] = await query(h.db.ownerUrl, "SELECT description FROM visit_task WHERE id = $1", [
      t,
    ]);
    expect(row?.description).toBe("С телефона");
  });

  test("a repeated PUT after a change answers the task as it is now", async () => {
    const t = "1a000000-0000-4000-8000-000000000012";
    expect((await put(tokens.supervisor, t, task())).statusCode).toBe(201);
    expect((await patch(tokens.admin, t, { due_date: "2026-10-18" }, ADMIN)).statusCode).toBe(200);
    const again = await put(tokens.supervisor, t, task());
    expect(again.statusCode).toBe(200);
    expect(again.json().due_date).toBe("2026-10-18");
  });

  test("rights of PATCH: a field worker — 403, a supervisor of another team — 404, empty body — 400", async () => {
    const t = "1a000000-0000-4000-8000-000000000011";
    expect((await patch(tokens.worker, t, { description: "x" })).statusCode).toBe(403);
    expect((await patch(tokens.sup2, t, { description: "x" })).statusCode).toBe(404);
    expect((await patch(tokens.supervisor, t, {})).statusCode).toBe(400);
    expect((await patch(tokens.supervisor, t, { status: "open" })).statusCode).toBe(400);
    expect(
      (await patch(tokens.supervisor, "1a000000-0000-4000-8000-0000000000ff", { description: "x" }))
        .statusCode,
    ).toBe(404);
  });
});

describe("stream tasks", () => {
  test("assignee and author get the task; another team and project B do not", async () => {
    const worker = await pullTasks(tokens.worker);
    expect(worker.scope_changed).toBe(false);
    expect(worker.records.map((r) => r.id)).toContain(T.a);
    expect(worker.records.every((r) => r.assignee_id === USERS.fieldWorker.id)).toBe(true);
    const author = await pullTasks(tokens.supervisor);
    expect(author.records.map((r) => r.id)).toEqual(expect.arrayContaining([T.a, T.c]));
    expect((await pullTasks(tokens.w2)).records).toEqual([]);
    expect((await pullTasks(tokens.workerB, null, B.project)).records.map((r) => r.id)).toEqual([
      T.inB,
    ]);
  });

  test("a task due before yesterday of the project is not sent", async () => {
    await query(
      h.db.ownerUrl,
      `INSERT INTO visit_task (id, tenant_id, project_id, author_id, assignee_id, outlet_id, due_date, description)
       VALUES ($1, $2, $3, $4, $5, $6, '2026-10-13', 'old')`,
      [T.old, IDS.tenant, P, USERS.supervisor.id, USERS.fieldWorker.id, OUTLET.a],
    );
    const records = (await pullTasks(tokens.worker)).records;
    expect(records.map((r) => r.id)).not.toContain(T.old);
  });

  test("another time zone of the project — scope_changed with the cursor; another version too", async () => {
    const page = await pullTasks(tokens.worker);
    await query(h.db.ownerUrl, "UPDATE project SET timezone = 'Asia/Tokyo' WHERE id = $1", [P]);
    try {
      const changed = await pullTasks(tokens.worker, page.next_cursor);
      expect(changed).toMatchObject({ scope_changed: true, records: [], next_cursor: null });
      const fresh = await pullTasks(tokens.worker);
      expect(fresh.records.find((r) => r.id === T.a)?.expires_at).toBe("2026-10-15T15:00:00.000Z");
    } finally {
      await query(h.db.ownerUrl, "UPDATE project SET timezone = 'Europe/Warsaw' WHERE id = $1", [
        P,
      ]);
    }
    expect(tasksScope("Europe/Warsaw")).toBe(fingerprint("tasks:Europe/Warsaw"));
    const foreign = Buffer.from(JSON.stringify({ v: 99, seq: 0, scope: 0 })).toString("base64url");
    expect((await pullTasks(tokens.worker, foreign)).scope_changed).toBe(true);
  });
});

describe("admin API", () => {
  test("Project admin sets tasks on two outlets: one per outlet, 201", async () => {
    const res = await admin(tokens.admin, "POST", `/projects/${P}/tasks`, {
      items: [
        { outlet_id: OUTLET.a, assignee_id: USERS.fieldWorker.id },
        { outlet_id: OUT.second, assignee_id: PEOPLE.w2.id },
      ],
      due_date: "2026-10-16",
      description: "Проверить ценники",
      photo_required: false,
    });
    expect(res.statusCode).toBe(201);
    const tasks = res.json().tasks;
    expect(tasks).toHaveLength(2);
    expect(tasks[0]).toMatchObject({
      outlet: { id: OUTLET.a, external_code: "O-1" },
      assignee: { id: USERS.fieldWorker.id, name: "fieldWorker" },
      author: { id: USERS.projectAdmin.id, name: "projectAdmin" },
      status: "open",
      due_date: "2026-10-16",
      has_example_photo: false,
    });
    expect(tasks[1].assignee.id).toBe(PEOPLE.w2.id);
    // A push per task to its assignee.
    for (const [i, assignee] of [USERS.fieldWorker.id, PEOPLE.w2.id].entries()) {
      expect(await pushEvents(h.db.ownerUrl, { entity: tasks[i].id })).toEqual([
        expect.objectContaining({ kind: "task.assigned", recipients: [assignee] }),
      ]);
    }
    // Set in the admin app: no hash, a PUT with its id is 409.
    expect((await put(tokens.supervisor, tasks[0].id, task())).statusCode).toBe(409);
  });

  test("refusals of POST: a past due date, a bad item, the observer, a supervisor outside the subtree", async () => {
    const body = {
      items: [{ outlet_id: OUTLET.a, assignee_id: USERS.fieldWorker.id }],
      due_date: "2026-10-15",
      description: "x",
      photo_required: false,
    };
    const past = await admin(tokens.admin, "POST", `/projects/${P}/tasks`, {
      ...body,
      due_date: "2026-10-14",
    });
    expect(past.statusCode).toBe(400);
    expect(past.json().message).toMatch(/^body\/due_date/);
    const bad = await admin(tokens.admin, "POST", `/projects/${P}/tasks`, {
      ...body,
      items: [...body.items, { outlet_id: OUT.inactive, assignee_id: USERS.fieldWorker.id }],
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toMatch(/^body\/items\/1\/outlet_id/);
    const observer = await admin(tokens.admin, "POST", `/projects/${P}/tasks`, {
      ...body,
      items: [{ outlet_id: OUTLET.a, assignee_id: USERS.observer.id }],
    });
    expect(observer.json().message).toMatch(/^body\/items\/0\/assignee_id/);
    const twice = await admin(tokens.admin, "POST", `/projects/${P}/tasks`, {
      ...body,
      items: [
        ...body.items,
        { outlet_id: OUTLET.a.toUpperCase(), assignee_id: USERS.fieldWorker.id },
      ],
    });
    expect(twice.statusCode).toBe(400);
    expect(twice.json().message).toMatch(/^body\/items\/1 repeats/);
    expect(
      (await admin(tokens.adminObserver, "POST", `/projects/${P}/tasks`, body)).statusCode,
    ).toBe(403);
    const outside = await admin(tokens.adminSupervisor, "POST", `/projects/${P}/tasks`, {
      ...body,
      items: [{ outlet_id: OUTLET.a, assignee_id: PEOPLE.w2.id }],
    });
    expect(outside.statusCode).toBe(403);
    const own = await admin(tokens.adminSupervisor, "POST", `/projects/${P}/tasks`, body);
    expect(own.statusCode).toBe(201);
    expect(
      (
        await admin(tokens.admin, "POST", `/projects/${P}/tasks`, {
          ...body,
          example_photo: { content_base64: "/9j/" },
        })
      ).statusCode,
    ).toBe(503);
  });

  test("list: Project admin sees all, a supervisor only theirs and their subtree; filters and pages", async () => {
    const all = await admin(tokens.admin, "GET", `/projects/${P}/tasks?limit=200`);
    expect(all.statusCode).toBe(200);
    const ids = all.json().tasks.map((t: { id: string }) => t.id);
    expect(ids).toEqual(expect.arrayContaining([T.a, T.c, T.done]));
    expect(ids).not.toContain(T.inB);

    const team = await admin(tokens.adminSupervisor, "GET", `/projects/${P}/tasks?limit=200`);
    const visible = team.json().tasks as { assignee: { id: string }; author: { id: string } }[];
    expect(visible.length).toBeGreaterThan(0);
    for (const t of visible) {
      expect(
        [USERS.supervisor.id, USERS.fieldWorker.id, PEOPLE.gone.id].includes(t.assignee.id) ||
          t.author.id === USERS.supervisor.id,
      ).toBe(true);
    }
    expect(visible.some((t) => t.assignee.id === PEOPLE.w2.id)).toBe(false);

    const byWorker = await admin(
      tokens.admin,
      "GET",
      `/projects/${P}/tasks?assignee_id=${PEOPLE.w2.id}&status=open`,
    );
    expect(byWorker.json().tasks.map((t: { assignee: { id: string } }) => t.assignee.id)).toEqual([
      PEOPLE.w2.id,
    ]);
    const done = await admin(tokens.admin, "GET", `/projects/${P}/tasks?status=done`);
    expect(done.json().tasks.map((t: { id: string }) => t.id)).toEqual([T.done]);
    const cancelled = await admin(tokens.admin, "GET", `/projects/${P}/tasks?status=cancelled`);
    expect(cancelled.json().tasks.length).toBeGreaterThan(0);

    // Two by two through the cursor gives the same list, latest due date first.
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await admin(
        tokens.admin,
        "GET",
        `/projects/${P}/tasks?limit=2${cursor ? `&cursor=${cursor}` : ""}`,
      );
      seen.push(...res.json().tasks.map((t: { id: string }) => t.id));
      cursor = res.json().next_cursor;
    } while (cursor);
    expect(seen).toEqual(ids);
    expect((await admin(tokens.admin, "GET", `/projects/${P}/tasks?cursor=nope`)).statusCode).toBe(
      400,
    );
    expect(
      (
        await admin(
          tokens.admin,
          "GET",
          `/projects/${P}/tasks?due_from=2026-10-16&due_to=2026-10-15`,
        )
      ).statusCode,
    ).toBe(400);
    const range = await admin(
      tokens.admin,
      "GET",
      `/projects/${P}/tasks?due_from=2026-10-16&due_to=2026-10-16&outlet_id=${OUT.second}`,
    );
    for (const t of range.json().tasks) {
      expect(t).toMatchObject({ due_date: "2026-10-16", outlet: { id: OUT.second } });
    }
  });

  test("card: other team's task — 404 for a supervisor; observer — 403; project B — 404", async () => {
    const card = await admin(tokens.admin, "GET", `/projects/${P}/tasks/${T.a}`);
    expect(card.statusCode).toBe(200);
    expect(card.json()).toMatchObject({ id: T.a, example_photo_url: null, done_visit_id: null });
    const w2Task = (
      await admin(tokens.admin, "GET", `/projects/${P}/tasks?assignee_id=${PEOPLE.w2.id}`)
    ).json().tasks[0].id;
    expect(
      (await admin(tokens.adminSupervisor, "GET", `/projects/${P}/tasks/${w2Task}`)).statusCode,
    ).toBe(404);
    expect(
      (await admin(tokens.adminSupervisor, "GET", `/projects/${P}/tasks/${T.a}`)).statusCode,
    ).toBe(200);
    expect(
      (await admin(tokens.adminObserver, "GET", `/projects/${P}/tasks/${T.a}`)).statusCode,
    ).toBe(403);
    expect((await admin(tokens.admin, "GET", `/projects/${P}/tasks/${T.inB}`)).statusCode).toBe(
      404,
    );
    expect((await admin(tokens.admin, "GET", `/projects/${B.project}/tasks`)).statusCode).toBe(404);
    expect(
      (await admin(tokens.platform, "GET", `/projects/${B.project}/tasks/${T.inB}`)).statusCode,
    ).toBe(200);
  });

  test("admin PATCH: a due date before today — 400; it answers the card", async () => {
    const past = await patch(tokens.admin, T.a, { due_date: "2026-10-14" }, ADMIN);
    expect(past.statusCode).toBe(400);
    expect(past.json().message).toMatch(/^body\/due_date/);
    const ok = await patch(tokens.admin, T.a, { description: "Сфотографировать выкладку" }, ADMIN);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ id: T.a, description: "Сфотографировать выкладку" });
  });

  test("a supervisor does not change a task set to them from above: 403; its author does", async () => {
    const res = await admin(tokens.admin, "POST", `/projects/${P}/tasks`, {
      items: [{ outlet_id: OUT.second, assignee_id: PEOPLE.sup2.id }],
      due_date: "2026-10-17",
      description: "Задача супервайзеру",
      photo_required: false,
    });
    expect(res.statusCode).toBe(201);
    const id = res.json().tasks[0].id;
    expect((await patch(tokens.sup2, id, { status: "cancelled" })).statusCode).toBe(403);
    expect((await patch(tokens.sup2, id, { description: "x" })).statusCode).toBe(403);
    expect((await pullTasks(tokens.sup2)).records.map((r) => r.id)).toContain(id);
    expect((await patch(tokens.admin, id, { status: "cancelled" }, ADMIN)).statusCode).toBe(200);
  });
});

describe("overdue in the project's time zone (Г5)", () => {
  test("open until midnight after the due date in Warsaw, then expired; the stored status stays open", async () => {
    const t = "1a000000-0000-4000-8000-000000000020";
    expect(
      (await put(tokens.supervisor, t, task({ outlet_id: OUT.second, due_date: "2026-10-15" })))
        .statusCode,
    ).toBe(201);
    const status = async () =>
      (await admin(tokens.admin, "GET", `/projects/${P}/tasks/${t}`)).json().status;
    // 23:59 in Warsaw.
    h.advance(13 * 3600 + 59 * 60);
    tokens.admin = await adminToken(USERS.projectAdmin.email);
    expect(await status()).toBe("open");
    h.advance(60);
    tokens.admin = await adminToken(USERS.projectAdmin.email);
    expect(await status()).toBe("expired");
    const expired = await admin(tokens.admin, "GET", `/projects/${P}/tasks?status=expired`);
    expect(expired.json().tasks.map((x: { id: string }) => x.id)).toContain(t);
    const open = await admin(tokens.admin, "GET", `/projects/${P}/tasks?status=open`);
    expect(open.json().tasks.map((x: { id: string }) => x.id)).not.toContain(t);
    const [row] = await query(h.db.ownerUrl, "SELECT status FROM visit_task WHERE id = $1", [t]);
    expect(row?.status).toBe("open");
  });
});

describe("S4-8: RLS hides tasks of another project", () => {
  test("SQL under the context of project B returns no row of project A", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const rows = await appDb.withContext(
        { tenantId: B.tenant, projectId: B.project, userId: B.worker.id },
        (tx) => tx.select({ id: visitTask.id }).from(visitTask),
      );
      expect(rows.map((r) => r.id)).toEqual([T.inB]);
      const count = await appDb.withContext(
        { tenantId: IDS.tenant, projectId: IDS.otherProject, userId: USERS.projectAdmin.id },
        (tx) => tx.execute(sql`SELECT count(*)::int AS n FROM visit_task`),
      );
      expect(count.rows[0]).toEqual({ n: 0 });
    } finally {
      await appDb.close();
    }
  });
});

describe("pure parts", () => {
  test("content hash ignores the case of ids; any other field changes it", () => {
    const base = {
      assigneeId: USERS.fieldWorker.id,
      outletId: OUTLET.a,
      dueDate: "2026-10-15",
      description: "a",
      photoRequired: false,
      examplePhotoId: null,
    };
    expect(taskContentHash({ ...base, outletId: OUTLET.a.toUpperCase() })).toBe(
      taskContentHash(base),
    );
    expect(taskContentHash({ ...base, photoRequired: true })).not.toBe(taskContentHash(base));
    expect(taskContentHash({ ...base, examplePhotoId: T.a })).not.toBe(taskContentHash(base));
  });

  test("cursor round trip; foreign text is not a cursor", () => {
    const c = { dueDate: "2026-10-15", id: T.a };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
    expect(decodeCursor("nope")).toBeUndefined();
    expect(decodeCursor(Buffer.from('["x", 1]').toString("base64url"))).toBeUndefined();
  });

  test("local date and effective status", () => {
    expect(localDate("Europe/Warsaw", new Date("2026-10-15T22:30:00Z"))).toBe("2026-10-16");
    const row = { status: "open" as const, expiresAt: new Date("2026-10-15T22:00:00Z") };
    const at = (iso: string) => new Date(iso);
    expect(effectiveStatus(row as never, at("2026-10-15T21:59:59Z"))).toBe("open");
    expect(effectiveStatus(row as never, at("2026-10-15T22:00:00Z"))).toBe("expired");
    expect(effectiveStatus({ ...row, status: "done" } as never, at("2026-10-20T00:00:00Z"))).toBe(
      "done",
    );
  });
});
