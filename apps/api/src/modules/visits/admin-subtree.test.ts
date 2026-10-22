// Task 4.5, S4-3: a supervisor in the admin app sees the visits, the visit cards and the refused
// uploads of their subtree only (ADR-0053); the Project admin sees the whole project, the observer
// still gets 403 (slice 5). Against Postgres in a container.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, OUTLET, seedVisits, VISIT } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { decodeRejectionCursor, encodeRejectionCursor, rejectionDetails } from "./admin.ts";

const API = SURFACES.admin.prefix;

/**
 * The org structure of project A on top of the auth fixture:
 *
 *   supervisor ─┬─ SUB (supervisor) ── fieldWorker
 *               └─ (own visits)
 *   OTHER (supervisor) ── OTHER_WORKER
 */
const SUB = { id: "0c000000-0000-4000-8000-000000000041", email: "sub@example.test" };
const OTHER = { id: "0c000000-0000-4000-8000-000000000042", email: "other-sup@example.test" };
const OTHER_WORKER = { id: "0c000000-0000-4000-8000-000000000043", email: "ow@example.test" };

const TEAM_VISIT = {
  sub: "0e000000-0000-4000-8000-000000000041",
  other: "0e000000-0000-4000-8000-000000000043",
};

const REJECTED = {
  /** fieldWorker, an outlet the project does not have. */
  unknownOutlet: "0e000000-0000-4000-8000-0000000000e2",
  /** OTHER_WORKER: another team. */
  other: "0e000000-0000-4000-8000-0000000000e3",
  /** The top supervisor's own refusal, a body not by the schema. */
  own: "0e000000-0000-4000-8000-0000000000e4",
  /** Tenant B. */
  b: "0e000000-0000-4000-8000-0000000000e5",
};
const UNKNOWN_OUTLET = "0d000000-0000-4000-8000-0000000000ff";
/** Two refusals at one microsecond-precise time: the cursor must neither skip nor repeat. */
const SAME_TIME = "2026-10-16T08:00:00.123456Z";

async function addUser(
  db: TestDatabase,
  u: { id: string; email: string },
  name: string,
  role: string,
): Promise<void> {
  await query(
    db.ownerUrl,
    `INSERT INTO "user" (id, email, name, password_hash)
     SELECT $1, $2, $3, password_hash FROM "user" WHERE id = $4`,
    [u.id, u.email, name, USERS.fieldWorker.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, $4)`,
    [IDS.tenant, IDS.project, u.id, role],
  );
}

async function setSupervisor(db: TestDatabase, member: string, supervisor: string | null) {
  await query(
    db.ownerUrl,
    "UPDATE project_membership SET supervisor_id = $3 WHERE project_id = $1 AND user_id = $2",
    [IDS.project, member, supervisor],
  );
}

async function addVisit(db: TestDatabase, id: string, user: string, date: string) {
  await query(
    db.ownerUrl,
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                        status, started_at, finished_at, local_date, device_time, received_at,
                        content_hash)
     VALUES ($1, $2, $3, $4, $5, 1, 'slice1_visit', 'completed', $6::date + time '10:00',
             $6::date + time '10:20', $6::date, $6::date + time '10:21', $6::date + time '10:22',
             $7)`,
    [id, IDS.tenant, IDS.project, user, OUTLET.a, date, `h-${id}`],
  );
}

async function seed(db: TestDatabase): Promise<void> {
  await seedVisits(db);
  await addUser(db, SUB, "Sub Supervisor", "supervisor");
  await addUser(db, OTHER, "Other Supervisor", "supervisor");
  await addUser(db, OTHER_WORKER, "Other Worker", "field_worker");
  await setSupervisor(db, SUB.id, USERS.supervisor.id);
  await setSupervisor(db, USERS.fieldWorker.id, SUB.id);
  await setSupervisor(db, OTHER_WORKER.id, OTHER.id);
  await addVisit(db, TEAM_VISIT.sub, SUB.id, "2026-10-14");
  await addVisit(db, TEAM_VISIT.other, OTHER_WORKER.id, "2026-10-14");

  const rows: [
    string,
    string,
    string,
    string,
    string | null,
    number | null,
    number,
    string,
    string | null,
    string,
  ][] = [
    // A refused correction of an accepted visit of fieldWorker: `visit_accepted`.
    [
      VISIT.worker,
      IDS.tenant,
      IDS.project,
      USERS.fieldWorker.id,
      OUTLET.a,
      2,
      422,
      "invalid_answers",
      JSON.stringify([{ key: "planogram_ok", code: "required" }]),
      "2026-10-17T08:00:00Z",
    ],
    [
      REJECTED.unknownOutlet,
      IDS.tenant,
      IDS.project,
      USERS.fieldWorker.id,
      UNKNOWN_OUTLET,
      1,
      422,
      "unknown_outlet",
      null,
      SAME_TIME,
    ],
    [
      REJECTED.other,
      IDS.tenant,
      IDS.project,
      OTHER_WORKER.id,
      OUTLET.a,
      1,
      409,
      "conflict",
      null,
      SAME_TIME,
    ],
    [
      REJECTED.own,
      IDS.tenant,
      IDS.project,
      USERS.supervisor.id,
      null,
      null,
      400,
      "bad_request",
      JSON.stringify({ message: "body/started_at Invalid" }),
      "2026-10-15T08:00:00Z",
    ],
    [REJECTED.b, B.tenant, B.project, B.worker.id, OUTLET.b, 1, 409, "conflict", null, SAME_TIME],
  ];
  for (const r of rows) {
    await query(
      db.ownerUrl,
      `INSERT INTO visit_rejection (visit_id, tenant_id, project_id, user_id, outlet_id, revision,
                                    status_code, code, details, device_time, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz - interval '1 minute',
               $10::timestamptz)`,
      r,
    );
  }
}

async function adminToken(h: Harness, email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

function get(token: string, path: string) {
  return h.app.inject({
    method: "GET",
    url: `${API}/projects/${IDS.project}${path}`,
    headers: { authorization: `Bearer ${token}` },
  });
}

const visitIds = (body: { visits: { id: string }[] }) => body.visits.map((v) => v.id).sort();
const rejectionIds = (body: { rejections: { visit_id: string }[] }) =>
  body.rejections.map((r) => r.visit_id);

let h: Harness;
const tokens = { pa: "", observer: "", top: "", sub: "", other: "" };

beforeAll(async () => {
  h = await harness(undefined, { seed });
  tokens.pa = await adminToken(h, USERS.projectAdmin.email);
  tokens.observer = await adminToken(h, USERS.observer.email);
  tokens.top = await adminToken(h, USERS.supervisor.email);
  tokens.sub = await adminToken(h, SUB.email);
  tokens.other = await adminToken(h, OTHER.email);
});

afterAll(async () => {
  await h?.close();
});

describe("S4-3: visits of the subtree", () => {
  test("the top supervisor sees the whole subtree on three levels, not the other team", async () => {
    const res = await get(tokens.top, "/visits");
    expect(res.statusCode).toBe(200);
    expect(visitIds(res.json())).toEqual(
      [VISIT.worker, VISIT.workerNextDay, VISIT.supervisor, TEAM_VISIT.sub].sort(),
    );
  });

  test("a lower supervisor sees themselves and their team, not the one above", async () => {
    expect(visitIds((await get(tokens.sub, "/visits")).json())).toEqual(
      [VISIT.worker, VISIT.workerNextDay, TEAM_VISIT.sub].sort(),
    );
    expect(visitIds((await get(tokens.other, "/visits")).json())).toEqual([TEAM_VISIT.other]);
  });

  test("the Project admin sees every visit of the project", async () => {
    expect(visitIds((await get(tokens.pa, "/visits")).json())).toEqual(
      [
        VISIT.worker,
        VISIT.workerNextDay,
        VISIT.supervisor,
        TEAM_VISIT.sub,
        TEAM_VISIT.other,
      ].sort(),
    );
  });

  test("the card of a team visit opens; a visit of another team by a direct link is 404", async () => {
    const own = await get(tokens.top, `/visits/${VISIT.worker}`);
    expect(own.statusCode).toBe(200);
    expect(own.json().author).toEqual({ id: USERS.fieldWorker.id, name: "fieldWorker" });

    const foreign = await get(tokens.top, `/visits/${TEAM_VISIT.other}`);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.body).not.toContain("Other Worker");
    // Upwards too: the lower supervisor does not see the visit of the one above.
    expect((await get(tokens.sub, `/visits/${VISIT.supervisor}`)).statusCode).toBe(404);
  });

  test("the employee filter offers and applies only the team", async () => {
    const authors = await get(tokens.top, "/visit-authors");
    expect(authors.statusCode).toBe(200);
    expect(
      authors
        .json()
        .map((a: { id: string }) => a.id)
        .sort(),
    ).toEqual([USERS.supervisor.id, SUB.id, USERS.fieldWorker.id].sort());

    const mine = await get(tokens.top, `/visits?user_id=${USERS.fieldWorker.id}`);
    expect(visitIds(mine.json())).toEqual([VISIT.worker, VISIT.workerNextDay].sort());

    const foreign = await get(tokens.top, `/visits?user_id=${OTHER_WORKER.id}`);
    expect(foreign.statusCode).toBe(200);
    expect(foreign.json()).toEqual({ visits: [], next_cursor: null });
  });

  test("pages of the subtree continue by the cursor without other teams", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await get(
        tokens.top,
        `/visits?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      expect(res.statusCode).toBe(200);
      const body = res.json();
      seen.push(...body.visits.map((v: { id: string }) => v.id));
      cursor = body.next_cursor;
    } while (cursor);
    expect(seen.sort()).toEqual(
      [VISIT.worker, VISIT.workerNextDay, VISIT.supervisor, TEAM_VISIT.sub].sort(),
    );
  });

  test("the observer sees every visit with names, not the refused uploads (ADR-0074 п. 1)", async () => {
    expect(visitIds((await get(tokens.observer, "/visits")).json())).toEqual(
      visitIds((await get(tokens.pa, "/visits")).json()),
    );
    const card = await get(tokens.observer, `/visits/${VISIT.worker}`);
    expect(card.statusCode).toBe(200);
    expect(card.json().author).toEqual({ id: USERS.fieldWorker.id, name: "fieldWorker" });
    expect((await get(tokens.observer, "/visit-authors")).json()).toEqual(
      (await get(tokens.pa, "/visit-authors")).json(),
    );
    const mine = await get(tokens.observer, `/visits?user_id=${USERS.fieldWorker.id}`);
    expect(visitIds(mine.json())).toEqual([VISIT.worker, VISIT.workerNextDay].sort());
    expect((await get(tokens.observer, "/visit-rejections")).statusCode).toBe(403);
  });

  test("hidden staff names: the observer sees «Staff member», no author filter (S5-9)", async () => {
    const hide = (on: boolean) =>
      h.app.inject({
        method: "PATCH",
        url: `${API}/projects/${IDS.project}/report-settings`,
        headers: { authorization: `Bearer ${tokens.pa}` },
        payload: { hide_staff_names: on },
      });
    expect((await hide(true)).statusCode).toBe(200);
    try {
      const list = await get(tokens.observer, "/visits");
      expect(list.statusCode).toBe(200);
      const names = new Set(
        list.json().visits.map((v: { author: { name: string } }) => v.author.name),
      );
      expect([...names]).toEqual(["Staff member"]);
      const card = await get(tokens.observer, `/visits/${VISIT.worker}`);
      expect(card.json().author).toEqual({ id: USERS.fieldWorker.id, name: "Staff member" });
      expect(card.body).not.toContain("fieldWorker");
      expect((await get(tokens.observer, "/visit-authors")).statusCode).toBe(403);
      const filtered = await get(tokens.observer, `/visits?user_id=${USERS.fieldWorker.id}`);
      expect(filtered.statusCode).toBe(400);
      // The Project admin and a supervisor see everything as before.
      expect((await get(tokens.pa, `/visits/${VISIT.worker}`)).json().author.name).toBe(
        "fieldWorker",
      );
      expect((await get(tokens.top, "/visit-authors")).statusCode).toBe(200);
    } finally {
      await hide(false);
    }
  });
});

describe("refused uploads (ADR-0040 п. 9)", () => {
  test("the Project admin sees the whole journal of the project, newest first", async () => {
    const res = await get(tokens.pa, "/visit-rejections");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.next_cursor).toBeNull();
    expect(rejectionIds(body)).toHaveLength(4);
    expect(rejectionIds(body)[0]).toBe(VISIT.worker);
    expect(rejectionIds(body).slice(1, 3).sort()).toEqual(
      [REJECTED.unknownOutlet, REJECTED.other].sort(),
    );
    expect(rejectionIds(body)[3]).toBe(REJECTED.own);
    expect(res.body).not.toContain(REJECTED.b);
  });

  test("a row carries the author, the outlet, the reason and its details", async () => {
    const rows = (await get(tokens.pa, "/visit-rejections")).json().rejections;
    const byVisit = new Map(rows.map((r: { visit_id: string }) => [r.visit_id, r]));
    expect(byVisit.get(VISIT.worker)).toMatchObject({
      visit_accepted: true,
      author: { id: USERS.fieldWorker.id, name: "fieldWorker" },
      outlet_id: OUTLET.a,
      outlet: { id: OUTLET.a, external_code: "O-1", name: "Outlet" },
      revision: 2,
      http_status: 422,
      code: "invalid_answers",
      errors: [{ key: "planogram_ok", code: "required" }],
      message: null,
      device_time: "2026-10-17T07:59:00.000Z",
      received_at: "2026-10-17T08:00:00.000Z",
    });
    expect(byVisit.get(REJECTED.unknownOutlet)).toMatchObject({
      visit_accepted: false,
      outlet_id: UNKNOWN_OUTLET,
      outlet: null,
      code: "unknown_outlet",
      errors: null,
      message: null,
    });
    expect(byVisit.get(REJECTED.own)).toMatchObject({
      outlet_id: null,
      outlet: null,
      revision: null,
      http_status: 400,
      code: "bad_request",
      errors: null,
      message: "body/started_at Invalid",
    });
  });

  test("a supervisor sees the refusals of the subtree only", async () => {
    const top = await get(tokens.top, "/visit-rejections");
    expect(top.statusCode).toBe(200);
    expect(rejectionIds(top.json()).sort()).toEqual(
      [VISIT.worker, REJECTED.unknownOutlet, REJECTED.own].sort(),
    );
    expect(rejectionIds((await get(tokens.other, "/visit-rejections")).json())).toEqual([
      REJECTED.other,
    ]);
    const foreign = await get(tokens.top, `/visit-rejections?user_id=${OTHER_WORKER.id}`);
    expect(foreign.json()).toEqual({ rejections: [], next_cursor: null });
    const filtered = await get(tokens.pa, `/visit-rejections?user_id=${USERS.fieldWorker.id}`);
    expect(rejectionIds(filtered.json()).sort()).toEqual(
      [VISIT.worker, REJECTED.unknownOutlet].sort(),
    );
  });

  test("pages by the cursor: rows at the same microsecond are neither skipped nor repeated", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await get(
        tokens.pa,
        `/visit-rejections?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      expect(res.statusCode).toBe(200);
      const body = res.json();
      seen.push(...rejectionIds(body));
      cursor = body.next_cursor;
    } while (cursor);
    expect(seen).toHaveLength(4);
    expect(new Set(seen).size).toBe(4);
  });

  test("a conflict on another author's visit id is not «accepted»: no link to their card", async () => {
    const id = "0e200000-0000-4000-8000-000000000001";
    await query(
      h.db.ownerUrl,
      `INSERT INTO visit_rejection (id, visit_id, tenant_id, project_id, user_id, revision,
                                    status_code, code, received_at)
       VALUES ($1, $2, $3, $4, $5, 1, 409, 'conflict', '2026-10-10T08:00:00Z')`,
      [id, TEAM_VISIT.sub, IDS.tenant, IDS.project, OTHER_WORKER.id],
    );
    try {
      const rows = (await get(tokens.pa, "/visit-rejections")).json().rejections;
      expect(rows.find((r: { id: string }) => r.id === id)).toMatchObject({
        visit_id: TEAM_VISIT.sub,
        visit_accepted: false,
      });
    } finally {
      await query(h.db.ownerUrl, "DELETE FROM visit_rejection WHERE id = $1", [id]);
    }
  });

  test("a cursor not made by the API: 400", async () => {
    const res = await get(tokens.pa, "/visit-rejections?cursor=bm90LWEtY3Vyc29y");
    expect(res.statusCode).toBe(400);
  });

  test("another tenant's Project admin cannot read the journal of the project: 404", async () => {
    const res = await h.app.inject({
      method: "GET",
      url: `${API}/projects/${B.project}/visit-rejections`,
      headers: { authorization: `Bearer ${tokens.pa}` },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("the structure as it is now (ADR-0053 п. 1)", () => {
  test("a member moved to another team leaves the old supervisor's view with their visits", async () => {
    await setSupervisor(h.db, USERS.fieldWorker.id, OTHER.id);
    try {
      expect(visitIds((await get(tokens.top, "/visits")).json())).toEqual(
        [VISIT.supervisor, TEAM_VISIT.sub].sort(),
      );
      expect((await get(tokens.top, `/visits/${VISIT.worker}`)).statusCode).toBe(404);
      expect((await get(tokens.other, `/visits/${VISIT.worker}`)).statusCode).toBe(200);
      expect(rejectionIds((await get(tokens.top, "/visit-rejections")).json())).toEqual([
        REJECTED.own,
      ]);
    } finally {
      await setSupervisor(h.db, USERS.fieldWorker.id, SUB.id);
    }
  });
});

describe("unit: cursor and details of the journal", () => {
  test("the cursor keeps microseconds", () => {
    const c = { receivedAt: "2026-10-16T08:00:00.123456+00:00", id: REJECTED.own };
    expect(decodeRejectionCursor(encodeRejectionCursor(c))).toEqual(c);
    expect(decodeRejectionCursor("%%%")).toBeUndefined();
    expect(
      decodeRejectionCursor(Buffer.from(JSON.stringify(["yesterday", "x"])).toString("base64url")),
    ).toBeUndefined();
  });

  test("details: answer errors, a message, or nothing readable", () => {
    expect(rejectionDetails([{ key: "q", code: "required" }])).toEqual({
      errors: [{ key: "q", code: "required" }],
      message: undefined,
    });
    expect(rejectionDetails({ message: "m" })).toEqual({ errors: undefined, message: "m" });
    expect(rejectionDetails(null)).toEqual({ errors: undefined, message: undefined });
    expect(rejectionDetails([{ nonsense: true }])).toEqual({
      errors: undefined,
      message: undefined,
    });
  });
});
