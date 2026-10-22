// Task 4.9 (ADR-0057) against Postgres in a container: who a task can be set to and at which
// outlets (with the default assignee), the result of a task in its card and in the card of the
// visit that sent it, by role and subtree.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import type { PhotoStorage } from "../visits/index.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const CONFIG = 2;
/** The API clock: 14:00 in Warsaw on Saturday 2026-10-17. */
const START = new Date("2026-10-17T12:00:00Z");

/** Second team: `sup2` over `w2`; `gone` — deactivated, under `supervisor`. */
const PEOPLE = {
  sup2: { id: "0c000000-0000-4000-8000-0000000000c1", email: "sup2@example.test" },
  w2: { id: "0c000000-0000-4000-8000-0000000000c2", email: "w2@example.test" },
  gone: { id: "0c000000-0000-4000-8000-0000000000c3", email: "gone@example.test" },
};

/** Besides OUTLET.a (O-1, assigned to the field worker): */
const OUT = {
  /** O-2, assigned to w2 of the other team. */
  second: "0d000000-0000-4000-8000-0000000000c2",
  /** O-3, deactivated, assigned to the field worker. */
  closed: "0d000000-0000-4000-8000-0000000000c3",
  /** O-4, assigned to nobody. */
  free: "0d000000-0000-4000-8000-0000000000c4",
};

/** slice1_visit, open to unplanned visits. */
function configDocument() {
  const doc = JSON.parse(
    readFileSync(
      new URL("../../../../../contracts/fixtures/configs/slice1_visit.json", import.meta.url),
      "utf8",
    ),
  );
  doc.config_version = CONFIG;
  doc.templates = doc.templates.map((t: object) => ({ ...t, allow_unplanned: true }));
  return doc;
}

async function seed(db: TestDatabase) {
  await seedVisits(db);
  await query(
    db.ownerUrl,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, $3, $4::jsonb, $5)`,
    [IDS.tenant, P, CONFIG, JSON.stringify(configDocument()), USERS.projectAdmin.id],
  );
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
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, city, timezone, active)
     VALUES ($1, $4, $5, 'O-2', 'Second', 'Gdansk', 'Europe/Warsaw', true),
            ($2, $4, $5, 'O-3', 'Closed', NULL, 'Europe/Warsaw', false),
            ($3, $4, $5, 'O-4', 'Free', NULL, 'Europe/Warsaw', true)`,
    [OUT.second, OUT.closed, OUT.free, IDS.tenant, P],
  );
  const assignments: [string, string][] = [
    [OUTLET.a, USERS.fieldWorker.id],
    [OUT.second, PEOPLE.w2.id],
    [OUT.closed, USERS.fieldWorker.id],
  ];
  for (const [outlet, user] of assignments) {
    await query(
      db.ownerUrl,
      `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
      [IDS.tenant, P, user, outlet],
    );
  }
}

/** Signs nothing: the link names the key, enough to see which file the card links. */
const storage: PhotoStorage = {
  uploadUrl: async (key, now) => ({
    url: `https://storage.test/put/${key}`,
    expiresAt: new Date(now.getTime() + 900_000),
    headers: {},
  }),
  putObject: async () => {},
  objectSize: async () => undefined,
  deleteObject: async () => {},
  downloadUrl: async (key, now) => ({
    url: `https://storage.test/${key}`,
    expiresAt: new Date(now.getTime() + 900_000),
  }),
};

let h: Harness;
const tokens = { admin: "", supervisor: "", sup2: "", observer: "", worker: "" };

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

beforeAll(async () => {
  h = await harness(undefined, { seed, start: START, storage });
  tokens.admin = await adminToken(USERS.projectAdmin.email);
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.sup2 = await adminToken(PEOPLE.sup2.email);
  tokens.observer = await adminToken(USERS.observer.email);
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
});

afterAll(async () => {
  await h?.close();
});

const get = (token: string, url: string) =>
  h.app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}` } });

describe("task-assignees", () => {
  const url = `${ADMIN}/projects/${P}/task-assignees`;

  test("admins: every active field worker and supervisor of the project, by name", async () => {
    const res = await get(tokens.admin, url);
    expect(res.statusCode, res.body).toBe(200);
    const ids = res.json().map((a: { id: string }) => a.id);
    // The fixture's twoProjects and noPassword are field workers of the project too.
    expect(new Set(ids)).toEqual(
      new Set([
        USERS.fieldWorker.id,
        USERS.supervisor.id,
        USERS.twoProjects.id,
        USERS.noPassword.id,
        PEOPLE.sup2.id,
        PEOPLE.w2.id,
      ]),
    );
    const names = res.json().map((a: { name: string }) => a.name);
    expect(names).toEqual([...names].sort());
    expect(res.json()).toContainEqual({ id: PEOPLE.w2.id, name: "w2", role: "field_worker" });
  });

  test("a supervisor: their subtree with themselves, without the deactivated", async () => {
    const res = await get(tokens.supervisor, url);
    expect(res.statusCode, res.body).toBe(200);
    expect(new Set(res.json().map((a: { id: string }) => a.id))).toEqual(
      new Set([USERS.fieldWorker.id, USERS.supervisor.id]),
    );
  });

  test("the observer — 403, a project of another client — 404", async () => {
    expect((await get(tokens.observer, url)).statusCode).toBe(403);
    expect(
      (await get(tokens.admin, `${ADMIN}/projects/${B.project}/task-assignees`)).statusCode,
    ).toBe(404);
  });
});

describe("task-outlets", () => {
  const url = `${ADMIN}/projects/${P}/task-outlets`;
  const codes = (res: Awaited<ReturnType<typeof get>>) =>
    res.json().map((o: { external_code: string }) => o.external_code);

  test("admins: active outlets by code with the assignees of their assignment", async () => {
    const res = await get(tokens.admin, url);
    expect(res.statusCode, res.body).toBe(200);
    expect(codes(res)).toEqual(["O-1", "O-2", "O-4"]);
    expect(res.json()[0]).toEqual({
      id: OUTLET.a,
      external_code: "O-1",
      name: "Outlet",
      address: null,
      city: null,
      assignee_ids: [USERS.fieldWorker.id],
    });
    expect(res.json()[2].assignee_ids).toEqual([]);
  });

  test("search by code, name, address or city, and one outlet by id", async () => {
    expect(codes(await get(tokens.admin, `${url}?search=gdan`))).toEqual(["O-2"]);
    expect(codes(await get(tokens.admin, `${url}?search=100%25`))).toEqual([]);
    expect(codes(await get(tokens.admin, `${url}?outlet_id=${OUT.free}`))).toEqual(["O-4"]);
    expect(codes(await get(tokens.admin, `${url}?outlet_id=${OUT.closed}`))).toEqual([]);
    expect(codes(await get(tokens.admin, `${url}?limit=1`))).toEqual(["O-1"]);
  });

  test("a supervisor: only outlets assigned to their subtree, only its people", async () => {
    expect(codes(await get(tokens.supervisor, url))).toEqual(["O-1"]);
    expect(codes(await get(tokens.supervisor, `${url}?outlet_id=${OUT.second}`))).toEqual([]);
    const other = await get(tokens.sup2, url);
    expect(other.json()).toEqual([
      expect.objectContaining({ external_code: "O-2", assignee_ids: [PEOPLE.w2.id] }),
    ]);
  });

  test("a supervisor: an outlet of both teams — only their person; a deactivated one's — not theirs", async () => {
    const extra: [string, string][] = [
      [OUT.second, USERS.fieldWorker.id],
      [OUT.free, PEOPLE.gone.id],
    ];
    for (const [outlet, user] of extra) {
      await query(
        h.db.ownerUrl,
        `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
        [IDS.tenant, P, user, outlet],
      );
    }
    try {
      const res = await get(tokens.supervisor, url);
      expect(res.json()).toEqual([
        expect.objectContaining({ external_code: "O-1", assignee_ids: [USERS.fieldWorker.id] }),
        expect.objectContaining({ external_code: "O-2", assignee_ids: [USERS.fieldWorker.id] }),
      ]);
      expect(codes(await get(tokens.supervisor, `${url}?search=second`))).toEqual(["O-2"]);
      expect(codes(await get(tokens.supervisor, `${url}?search=free`))).toEqual([]);
    } finally {
      for (const [outlet, user] of extra) {
        await query(h.db.ownerUrl, "DELETE FROM assignment WHERE outlet_id = $1 AND user_id = $2", [
          outlet,
          user,
        ]);
      }
    }
  });

  test("the observer — 403", async () => {
    expect((await get(tokens.observer, url)).statusCode).toBe(403);
  });
});

describe("the result of a task", () => {
  let task: string;
  const visits = { done: randomUUID(), comment: randomUUID() };
  const taskPhoto = randomUUID();

  /** A completed slice1_visit at OUTLET.a with the result of the task. */
  function visitBody(result: { done: boolean; comment: string }, photos: string[]) {
    const before = randomUUID();
    const after = randomUUID();
    return {
      outlet_id: OUTLET.a,
      config_version: CONFIG,
      template_key: "slice1_visit",
      revision: 1,
      started_at: "2026-10-17T11:00:00Z",
      finished_at: "2026-10-17T11:25:00Z",
      answers: [
        { key: "shelf_photo_before", value: [before] },
        { key: "display_ok", value: true },
        { key: "shelf_photo_after", value: [after] },
      ],
      photos: [
        {
          id: before,
          question_key: "shelf_photo_before",
          taken_at: "2026-10-17T11:02:00Z",
          source: "camera",
        },
        {
          id: after,
          question_key: "shelf_photo_after",
          taken_at: "2026-10-17T11:24:00Z",
          source: "camera",
        },
        ...photos.map((id) => ({
          id,
          task_id: task,
          taken_at: "2026-10-17T11:10:00Z",
          source: "camera",
          location: { latitude: 54.35, longitude: 18.65, accuracy_m: 8 },
        })),
      ],
      task_results: [{ task_id: task, ...result }],
    };
  }

  beforeAll(async () => {
    const created = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/tasks`,
      headers: { authorization: `Bearer ${tokens.admin}` },
      payload: {
        items: [{ outlet_id: OUTLET.a, assignee_id: USERS.fieldWorker.id }],
        due_date: "2026-10-17",
        description: "Photograph the new display",
        photo_required: true,
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    task = created.json().tasks[0].id;
    const uploads: [string, ReturnType<typeof visitBody>][] = [
      [visits.done, visitBody({ done: true, comment: "Done, see photo" }, [taskPhoto])],
      [visits.comment, visitBody({ done: false, comment: "Shelf empty" }, [])],
    ];
    for (const [id, body] of uploads) {
      const res = await h.app.inject({
        method: "PUT",
        url: `${MOBILE}/projects/${P}/visits/${id}`,
        headers: {
          authorization: `Bearer ${tokens.worker}`,
          "x-device-time": START.toISOString(),
        },
        payload: body,
      });
      expect(res.statusCode, res.body).toBe(201);
      // The second one is received a minute later: results are ordered by reception.
      h.advance(60);
    }
  });

  test("the card of the task: every visit with a result, first received first", async () => {
    const res = await get(tokens.admin, `${ADMIN}/projects/${P}/tasks/${task}`);
    expect(res.statusCode, res.body).toBe(200);
    const card = res.json();
    expect(card).toMatchObject({ status: "done", done_visit_id: visits.done });
    expect(card.results).toHaveLength(2);
    expect(card.results[0]).toEqual({
      visit_id: visits.done,
      local_date: "2026-10-17",
      started_at: "2026-10-17T11:00:00.000Z",
      received_at: START.toISOString(),
      author: { id: USERS.fieldWorker.id, name: expect.any(String) },
      done: true,
      comment: "Done, see photo",
      photos: [
        {
          id: taskPhoto,
          taken_at: "2026-10-17T11:10:00.000Z",
          source: "camera",
          location: { latitude: 54.35, longitude: 18.65, accuracy_m: 8 },
          status: "pending",
          uploaded_at: null,
          size_bytes: null,
          url: null,
          url_expires_at: null,
          deleted_at: null,
        },
      ],
    });
    expect(card.results[1]).toMatchObject({
      visit_id: visits.comment,
      done: false,
      comment: "Shelf empty",
      photos: [],
    });
  });

  test("an uploaded task photo comes with a link", async () => {
    await query(
      h.db.ownerUrl,
      `UPDATE photo SET upload_status = 'uploaded', uploaded_at = now(), size_bytes = 1000,
                        sha256 = repeat('a', 64), expires_at = now() + interval '6 months'
       WHERE id = $1`,
      [taskPhoto],
    );
    const res = await get(tokens.supervisor, `${ADMIN}/projects/${P}/tasks/${task}`);
    expect(res.statusCode, res.body).toBe(200);
    const [photo] = res.json().results[0].photos;
    expect(photo).toMatchObject({ status: "uploaded", size_bytes: 1000 });
    expect(photo.url).toMatch(
      new RegExp(`^https://storage\\.test/.*/${visits.done}/${taskPhoto}\\.jpg$`),
    );
  });

  test("the card of the visit: task results apart from the answers", async () => {
    const res = await get(tokens.admin, `${ADMIN}/projects/${P}/visits/${visits.done}`);
    expect(res.statusCode, res.body).toBe(200);
    const card = res.json();
    expect(card.answers.map((a: { question_key: string }) => a.question_key).sort()).toEqual([
      "display_ok",
      "shelf_photo_after",
      "shelf_photo_before",
    ]);
    expect(card.photos.map((p: { id: string }) => p.id)).not.toContain(taskPhoto);
    expect(card.task_results).toEqual([
      {
        task: {
          id: task,
          description: "Photograph the new display",
          due_date: "2026-10-17",
          photo_required: true,
        },
        task_id: task,
        done: true,
        comment: "Done, see photo",
        photos: [expect.objectContaining({ id: taskPhoto, status: "uploaded" })],
      },
    ]);
    const plain = await get(tokens.admin, `${ADMIN}/projects/${P}/visits/${visits.comment}`);
    expect(plain.json().task_results).toEqual([
      expect.objectContaining({ done: false, comment: "Shelf empty", photos: [] }),
    ]);
  });

  test("the client observer: the card of the visit without task results (ADR-0074 п. 1)", async () => {
    const res = await get(tokens.observer, `${ADMIN}/projects/${P}/visits/${visits.done}`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().task_results).toEqual([]);
    expect(res.json().photos.map((p: { id: string }) => p.id)).not.toContain(taskPhoto);
  });

  test("a visit without task results has none", async () => {
    const res = await get(
      tokens.admin,
      `${ADMIN}/projects/${P}/visits/0e000000-0000-4000-8000-000000000001`,
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().task_results).toEqual([]);
  });

  test("a supervisor of another team does not see the task", async () => {
    expect((await get(tokens.sup2, `${ADMIN}/projects/${P}/tasks/${task}`)).statusCode).toBe(404);
  });

  test("a photo removed by a correction leaves the result", async () => {
    await query(h.db.ownerUrl, "UPDATE photo SET removed_at = now() WHERE id = $1", [taskPhoto]);
    try {
      const card = await get(tokens.admin, `${ADMIN}/projects/${P}/tasks/${task}`);
      expect(card.json().results[0].photos).toEqual([]);
      const visit = await get(tokens.admin, `${ADMIN}/projects/${P}/visits/${visits.done}`);
      expect(visit.json().task_results[0].photos).toEqual([]);
    } finally {
      await query(h.db.ownerUrl, "UPDATE photo SET removed_at = NULL WHERE id = $1", [taskPhoto]);
    }
  });
});

describe("who changes a task, and its author after a transfer", () => {
  const card = async (token: string, id: string) => {
    const res = await get(token, `${ADMIN}/projects/${P}/tasks/${id}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const create = async (token: string, item: { outlet_id: string; assignee_id: string }) => {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/tasks`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        items: [item],
        due_date: "2026-10-17",
        description: "Check the price tags",
        photo_required: false,
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().tasks[0].id as string;
  };

  test("can_change: admins and the supervisor of the assignee — yes; the assignee — no", async () => {
    const theirs = await create(tokens.admin, {
      outlet_id: OUTLET.a,
      assignee_id: USERS.fieldWorker.id,
    });
    expect((await card(tokens.admin, theirs)).can_change).toBe(true);
    expect((await card(tokens.supervisor, theirs)).can_change).toBe(true);
    const own = await create(tokens.admin, {
      outlet_id: OUT.free,
      assignee_id: USERS.supervisor.id,
    });
    expect((await card(tokens.supervisor, own)).can_change).toBe(false);
  });

  test("the author sees the result after the assignee moves to another team, not the visit", async () => {
    const task = await create(tokens.supervisor, {
      outlet_id: OUTLET.a,
      assignee_id: USERS.fieldWorker.id,
    });
    const before = randomUUID();
    const after = randomUUID();
    const visit = randomUUID();
    const res = await h.app.inject({
      method: "PUT",
      url: `${MOBILE}/projects/${P}/visits/${visit}`,
      headers: { authorization: `Bearer ${tokens.worker}`, "x-device-time": START.toISOString() },
      payload: {
        outlet_id: OUTLET.a,
        config_version: CONFIG,
        template_key: "slice1_visit",
        revision: 1,
        started_at: "2026-10-17T11:30:00Z",
        finished_at: "2026-10-17T11:45:00Z",
        answers: [
          { key: "shelf_photo_before", value: [before] },
          { key: "display_ok", value: true },
          { key: "shelf_photo_after", value: [after] },
        ],
        photos: [before, after].map((id, n) => ({
          id,
          question_key: n === 0 ? "shelf_photo_before" : "shelf_photo_after",
          taken_at: "2026-10-17T11:35:00Z",
          source: "camera",
        })),
        task_results: [{ task_id: task, done: true, comment: "Tags fixed" }],
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    const move = (supervisor: string) =>
      query(h.db.ownerUrl, "UPDATE project_membership SET supervisor_id = $1 WHERE user_id = $2", [
        supervisor,
        USERS.fieldWorker.id,
      ]);
    await move(PEOPLE.sup2.id);
    try {
      const after = await card(tokens.supervisor, task);
      expect(after.results).toEqual([
        expect.objectContaining({ visit_id: visit, done: true, comment: "Tags fixed" }),
      ]);
      expect(after.can_change).toBe(true);
      expect(
        (await get(tokens.supervisor, `${ADMIN}/projects/${P}/visits/${visit}`)).statusCode,
      ).toBe(404);
    } finally {
      await move(USERS.supervisor.id);
    }
  });
});
