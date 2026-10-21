// S4-1, S4-6 on the API (task 4.7, ADR-0055): task results in the visit body — a result closes the
// task, two visits, a visit started after the due date, a cancelled task, unknown and foreign tasks,
// the checks of results and their photos, corrections that reopen or move a task, visits without
// the field as before — against Postgres in a container with a fixed API clock.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.mobile.prefix;
const CONFIG = 2;
/** The API clock at the start: 14:00 in Warsaw on Saturday 2026-10-17. */
const START = new Date("2026-10-17T12:00:00Z");

const SECOND_OUTLET = "0d000000-0000-4000-8000-0000000000e2";

/** Tasks of project A, set by the supervisor; all of the field worker at OUTLET.a unless named. */
const T = {
  /** «Photo required», due today. */
  photo: "1b000000-0000-4000-8000-000000000001",
  /** No photo required, due today. */
  plain: "1b000000-0000-4000-8000-000000000002",
  /** Due yesterday: expired at the start of the test. */
  expired: "1b000000-0000-4000-8000-000000000003",
  cancelled: "1b000000-0000-4000-8000-000000000004",
  /** Of the supervisor himself. */
  supervisors: "1b000000-0000-4000-8000-000000000005",
  /** At SECOND_OUTLET. */
  otherOutlet: "1b000000-0000-4000-8000-000000000006",
  /** For the two-visit and correction scenarios. */
  twice: "1b000000-0000-4000-8000-000000000007",
  reopen: "1b000000-0000-4000-8000-000000000008",
  move: "1b000000-0000-4000-8000-000000000009",
  skew: "1b000000-0000-4000-8000-00000000000a",
  race: "1b000000-0000-4000-8000-00000000000b",
  raceCancel: "1b000000-0000-4000-8000-00000000000c",
  /** Due yesterday: for a correction whose only other candidate started too late. */
  lateOther: "1b000000-0000-4000-8000-00000000000d",
  several: "1b000000-0000-4000-8000-00000000000e",
  /** Of project B. */
  inB: "1b000000-0000-4000-8000-0000000000b1",
};

/** slice1_visit, open to unplanned visits (no assignment needed). */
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
    [IDS.tenant, IDS.project, CONFIG, JSON.stringify(configDocument()), USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
     VALUES ($1, $2, $3, 'O-2', 'Second', 'Europe/Warsaw')`,
    [SECOND_OUTLET, IDS.tenant, IDS.project],
  );
  const tasks: [id: string, assignee: string, outlet: string, due: string, photo: boolean][] = [
    [T.photo, USERS.fieldWorker.id, OUTLET.a, "2026-10-17", true],
    [T.plain, USERS.fieldWorker.id, OUTLET.a, "2026-10-17", false],
    [T.expired, USERS.fieldWorker.id, OUTLET.a, "2026-10-16", false],
    [T.cancelled, USERS.fieldWorker.id, OUTLET.a, "2026-10-17", false],
    [T.supervisors, USERS.supervisor.id, OUTLET.a, "2026-10-17", false],
    [T.otherOutlet, USERS.fieldWorker.id, SECOND_OUTLET, "2026-10-17", false],
    [T.twice, USERS.fieldWorker.id, OUTLET.a, "2026-10-17", false],
    [T.reopen, USERS.fieldWorker.id, OUTLET.a, "2026-10-17", false],
    [T.move, USERS.fieldWorker.id, OUTLET.a, "2026-10-17", false],
    [T.skew, USERS.fieldWorker.id, OUTLET.a, "2026-10-16", false],
    [T.race, USERS.fieldWorker.id, OUTLET.a, "2026-10-17", false],
    [T.raceCancel, USERS.fieldWorker.id, OUTLET.a, "2026-10-17", false],
    [T.lateOther, USERS.fieldWorker.id, OUTLET.a, "2026-10-16", false],
    [T.several, USERS.fieldWorker.id, OUTLET.a, "2026-10-17", false],
  ];
  for (const [id, assignee, outlet, due, photo] of tasks) {
    await query(
      db.ownerUrl,
      `INSERT INTO visit_task (id, tenant_id, project_id, author_id, assignee_id, outlet_id, due_date,
                               description, photo_required)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'Photograph the new display', $8)`,
      [id, IDS.tenant, IDS.project, USERS.supervisor.id, assignee, outlet, due, photo],
    );
  }
  await query(
    db.ownerUrl,
    "UPDATE visit_task SET status = 'cancelled', cancelled_at = '2026-10-17T07:00:00Z' WHERE id = $1",
    [T.cancelled],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit_task (id, tenant_id, project_id, author_id, assignee_id, outlet_id, due_date, description)
     VALUES ($1, $2, $3, $4, $4, $5, '2026-10-17', 'B task')`,
    [T.inB, B.tenant, B.project, B.worker.id, OUTLET.b],
  );
}

let h: Harness;
let worker: string;
let supervisor: string;
let now = START;

beforeAll(async () => {
  h = await harness(undefined, { seed, start: START });
  worker = await mobileToken(h, USERS.fieldWorker.email);
  supervisor = await mobileToken(h, USERS.supervisor.email);
});

afterAll(async () => {
  await h?.close();
});

/** Moves the API clock forward by `minutes` and signs in again (access tokens live 15 minutes). */
async function advance(minutes: number) {
  h.advance(minutes * 60);
  now = new Date(now.getTime() + minutes * 60_000);
  worker = await mobileToken(h, USERS.fieldWorker.email);
  supervisor = await mobileToken(h, USERS.supervisor.email);
}

interface TaskResult {
  task_id: string;
  done: boolean;
  comment?: string | null;
}

interface PhotoMeta {
  id: string;
  question_key?: string | null;
  task_id?: string | null;
  taken_at: string;
  source: string;
}

/** A completed slice1_visit at OUTLET.a, started 13:00 Warsaw, with task results and their photos. */
function visitBody(o: { results?: TaskResult[]; taskPhotos?: Record<string, number> } = {}) {
  const before = randomUUID();
  const after = randomUUID();
  const photos: PhotoMeta[] = [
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
  ];
  for (const [task, count] of Object.entries(o.taskPhotos ?? {})) {
    for (let i = 0; i < count; i++) {
      photos.push({
        id: randomUUID(),
        task_id: task,
        taken_at: "2026-10-17T11:10:00Z",
        source: "camera",
      });
    }
  }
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
    ] as { key: string; value: unknown }[],
    photos,
    ...(o.results ? { task_results: o.results } : {}),
  };
}

/** The same visit corrected at 15:00 Warsaw with other task results. */
function corrected<V extends ReturnType<typeof visitBody>>(
  body: V,
  revision: number,
  results: TaskResult[],
): V {
  return {
    ...body,
    revision,
    finished_at: "2026-10-17T13:00:00Z",
    corrected_at: "2026-10-17T13:00:00Z",
    task_results: results,
  };
}

function putVisit(
  id: string,
  body: unknown,
  o: { token?: string; project?: string; deviceTime?: string } = {},
) {
  return h.app.inject({
    method: "PUT",
    url: `${API}/projects/${o.project ?? IDS.project}/visits/${id}`,
    headers: {
      authorization: `Bearer ${o.token ?? worker}`,
      "x-device-time": o.deviceTime ?? now.toISOString(),
    },
    payload: body as Record<string, unknown>,
  });
}

function expectRejected(res: Awaited<ReturnType<typeof putVisit>>, status: number, code: string) {
  expect(res.statusCode, res.body).toBe(status);
  expect(res.json()).toMatchObject({ statusCode: status, code });
}

async function task(id: string) {
  const [row] = await query(
    h.db.ownerUrl,
    `SELECT status, done_at, done_visit_id, done_visit_local_date::text AS done_visit_local_date,
            change_seq::int AS change_seq
     FROM visit_task WHERE id = $1`,
    [id],
  );
  return row as {
    status: string;
    done_at: Date | null;
    done_visit_id: string | null;
    done_visit_local_date: string | null;
    change_seq: number;
  };
}

const results = (visitId: string) =>
  query(
    h.db.ownerUrl,
    `SELECT task_id, question_key, product_id, value FROM answer
     WHERE visit_id = $1 AND task_id IS NOT NULL ORDER BY task_id`,
    [visitId],
  );

const taskPhotos = (visitId: string) =>
  query(
    h.db.ownerUrl,
    `SELECT id, task_id, question_key, storage_key, removed_at FROM photo
     WHERE visit_id = $1 AND task_id IS NOT NULL ORDER BY id`,
    [visitId],
  );

const rejections = (visitId: string) =>
  query(h.db.ownerUrl, "SELECT status_code, code FROM visit_rejection WHERE visit_id = $1", [
    visitId,
  ]);

describe("a visit without task results", () => {
  test("is accepted as before; null and [] hash as the absent field", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    for (const task_results of [null, []]) {
      const res = await putVisit(id, { ...body, task_results });
      expect(res.statusCode, res.body).toBe(200);
    }
    // A null task of a photo is its absence too.
    const res = await putVisit(id, {
      ...body,
      photos: body.photos.map((p) => ({ ...p, task_id: null })),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await results(id)).toEqual([]);
  });
});

describe("a result closes the task (S4-1)", () => {
  const id = randomUUID();
  let body: ReturnType<typeof visitBody>;

  test("done with a photo: 201, the result and the photo are stored, the task is done", async () => {
    const before = await task(T.photo);
    body = visitBody({
      results: [{ task_id: T.photo.toUpperCase(), done: true, comment: "New display shot" }],
      taskPhotos: { [T.photo]: 2 },
    });
    const res = await putVisit(id, body);
    expect(res.statusCode, res.body).toBe(201);
    const taskPhotoIds = body.photos.filter((p) => p.task_id).map((p) => p.id);
    expect(res.json().missing_photo_ids).toEqual(expect.arrayContaining(taskPhotoIds));
    expect(res.json().missing_photo_ids).toHaveLength(4);

    expect(await results(id)).toEqual([
      {
        task_id: T.photo,
        question_key: null,
        product_id: null,
        value: { done: true, comment: "New display shot" },
      },
    ]);
    const photos = await taskPhotos(id);
    expect(photos).toHaveLength(2);
    for (const p of photos) {
      expect(p).toMatchObject({ task_id: T.photo, question_key: null, removed_at: null });
      expect(p.storage_key).toBe(`${IDS.project}/2026/10/${id}/${p.id}.jpg`);
    }
    const after = await task(T.photo);
    expect(after).toMatchObject({
      status: "done",
      done_at: START,
      done_visit_id: id,
      done_visit_local_date: "2026-10-17",
    });
    // Stream `tasks` gives the change to the assignee and the author.
    expect(after.change_seq).toBeGreaterThan(before.change_seq);
    // ADR-0062 п. 8: the visit and the task it closed, in the same transaction.
    expect(await martEvents(h.db.ownerUrl, { mentions: T.photo })).toEqual([
      { kind: "task_changed", project_id: IDS.project, payload: { task_ids: [T.photo] } },
    ]);
    expect(await martEvents(h.db.ownerUrl, { mentions: id })).toEqual([
      expect.objectContaining({ kind: "visit_accepted" }),
    ]);
  });

  test("a repeat: 200, the task is unchanged", async () => {
    const before = await task(T.photo);
    await advance(5);
    // The task id in another case is the same content (ADR-0017 п. 3).
    const res = await putVisit(id, body);
    expect(res.statusCode, res.body).toBe(200);
    expect(await task(T.photo)).toEqual(before);
  });

  test("done: false keeps the task open; the result is stored", async () => {
    const other = randomUUID();
    const res = await putVisit(
      other,
      visitBody({ results: [{ task_id: T.plain, done: false, comment: "No display yet" }] }),
    );
    expect(res.statusCode, res.body).toBe(201);
    expect(await results(other)).toMatchObject([
      { task_id: T.plain, value: { done: false, comment: "No display yet" } },
    ]);
    expect((await task(T.plain)).status).toBe("open");
  });
});

describe("S4-6: the life of a task in visits", () => {
  test("two visits: both results are accepted, the first received closes the task", async () => {
    const first = randomUUID();
    const second = randomUUID();
    expect(
      (await putVisit(first, visitBody({ results: [{ task_id: T.twice, done: true }] })))
        .statusCode,
    ).toBe(201);
    const closedAt = now;
    await advance(10);
    expect(
      (
        await putVisit(
          second,
          visitBody({ results: [{ task_id: T.twice, done: true, comment: "Me too" }] }),
        )
      ).statusCode,
    ).toBe(201);
    expect(await results(second)).toHaveLength(1);
    expect(await task(T.twice)).toMatchObject({
      status: "done",
      done_visit_id: first,
      done_at: closedAt,
    });
  });

  test("a visit started after the due date: the result is stored, the task stays expired", async () => {
    const id = randomUUID();
    const res = await putVisit(id, visitBody({ results: [{ task_id: T.expired, done: true }] }));
    expect(res.statusCode, res.body).toBe(201);
    expect(await results(id)).toHaveLength(1);
    expect((await task(T.expired)).status).toBe("open");
  });

  test("the start is judged by the server clock: a device two days behind does not close an expired task", async () => {
    const id = randomUUID();
    const twoDays = 2 * 24 * 3600 * 1000;
    const body = {
      ...visitBody({ results: [{ task_id: T.skew, done: true }] }),
      // By the device: 13:00 on 2026-10-15, before the due date 2026-10-16.
      started_at: "2026-10-15T11:00:00Z",
      finished_at: "2026-10-15T11:25:00Z",
    };
    const res = await putVisit(id, body, {
      deviceTime: new Date(now.getTime() - twoDays).toISOString(),
    });
    expect(res.statusCode, res.body).toBe(201);
    expect((await task(T.skew)).status).toBe("open");
  });

  test("a visit started before the end of the due date and received after it closes the task", async () => {
    const id = randomUUID();
    // Due today, 2026-10-17: received at 00:30 Warsaw on the 18th, started at 13:00 on the 17th.
    const until = new Date("2026-10-17T22:30:00Z");
    await advance((until.getTime() - now.getTime()) / 60_000);
    const res = await putVisit(
      id,
      visitBody({ results: [{ task_id: T.plain, done: true }], taskPhotos: { [T.plain]: 1 } }),
    );
    expect(res.statusCode, res.body).toBe(201);
    expect(await task(T.plain)).toMatchObject({
      status: "done",
      done_visit_id: id,
      done_at: until,
    });
  });

  test("a gallery photo of a task — 422 invalid_task_results (RFC-4: camera only)", async () => {
    const body = visitBody({
      results: [{ task_id: T.photo, done: true }],
      taskPhotos: { [T.photo]: 1 },
    });
    body.photos = body.photos.map((p) => (p.task_id ? { ...p, source: "gallery" } : p));
    expectRejected(await putVisit(randomUUID(), body), 422, "invalid_task_results");
  });

  test("a cancelled task: the result is stored, the status does not change", async () => {
    const id = randomUUID();
    const res = await putVisit(id, visitBody({ results: [{ task_id: T.cancelled, done: true }] }));
    expect(res.statusCode, res.body).toBe(201);
    expect(await results(id)).toHaveLength(1);
    expect(await task(T.cancelled)).toMatchObject({ status: "cancelled", done_visit_id: null });
  });

  test("the supervisor completes a task set on him", async () => {
    const id = randomUUID();
    const res = await putVisit(
      id,
      visitBody({ results: [{ task_id: T.supervisors, done: true }] }),
      {
        token: supervisor,
      },
    );
    expect(res.statusCode, res.body).toBe(201);
    expect(await task(T.supervisors)).toMatchObject({ status: "done", done_visit_id: id });
  });
});

describe("refusals", () => {
  test.each([
    ["no such task", () => randomUUID()],
    ["a task of project B", () => T.inB],
    ["a task of another assignee", () => T.supervisors],
    ["a task at another outlet", () => T.otherOutlet],
  ])("%s — 422 unknown_task, journaled", async (_, taskId) => {
    const id = randomUUID();
    const res = await putVisit(id, visitBody({ results: [{ task_id: taskId(), done: true }] }));
    expectRejected(res, 422, "unknown_task");
    expect(await rejections(id)).toEqual([{ status_code: 422, code: "unknown_task" }]);
    expect(await results(id)).toEqual([]);
  });

  test.each([
    [
      "one task twice",
      {
        results: [
          { task_id: T.reopen, done: true },
          { task_id: T.reopen, done: false },
        ],
      },
    ],
    ["done without the required photo", { results: [{ task_id: T.photo, done: true }] }],
    [
      "four photos of a task",
      {
        results: [{ task_id: T.reopen, done: true }],
        taskPhotos: { [T.reopen]: 4 },
      },
    ],
    [
      "a photo of a task without a result",
      {
        results: [{ task_id: T.reopen, done: true }],
        taskPhotos: { [T.move]: 1 },
      },
    ],
  ])("%s — 422 invalid_task_results", async (_, o) => {
    const id = randomUUID();
    expectRejected(await putVisit(id, visitBody(o)), 422, "invalid_task_results");
    expect((await task(T.reopen)).status).toBe("open");
  });

  test("a photo of an unknown task without a result — 422 invalid_task_results", async () => {
    const id = randomUUID();
    const body = visitBody();
    body.photos.push({
      id: randomUUID(),
      task_id: randomUUID(),
      taken_at: body.started_at,
      source: "camera",
    });
    expectRejected(await putVisit(id, body), 422, "invalid_task_results");
  });

  test("a photo id of a task photo listed in a question answer — 422 invalid_photos", async () => {
    const body = visitBody({
      results: [{ task_id: T.reopen, done: true }],
      taskPhotos: { [T.reopen]: 1 },
    });
    const taskPhoto = body.photos[2]?.id ?? "";
    body.answers = body.answers.map((a) =>
      a.key === "shelf_photo_after" ? { ...a, value: [...(a.value as string[]), taskPhoto] } : a,
    );
    expectRejected(await putVisit(randomUUID(), body), 422, "invalid_photos");
  });

  test.each([
    ["both a question and a task", { question_key: "shelf_photo_before", task_id: T.reopen }],
    ["neither a question nor a task", { question_key: null }],
  ])("a photo of %s — 400", async (_, change) => {
    const body = visitBody({ results: [{ task_id: T.reopen, done: true }] });
    body.photos = body.photos.map((p, i) => (i === 0 ? { ...p, ...change } : p));
    const res = await putVisit(randomUUID(), body);
    expect(res.statusCode, res.body).toBe(400);
  });

  test("a comment over 1000 characters — 400", async () => {
    const body = visitBody({
      results: [{ task_id: T.reopen, done: true, comment: "x".repeat(1001) }],
    });
    expect((await putVisit(randomUUID(), body)).statusCode).toBe(400);
  });

  test("a cancelled visit with task results — 422 invalid_cancellation", async () => {
    await query(
      h.db.ownerUrl,
      `INSERT INTO cancel_reason (tenant_id, project_id, key, name)
       VALUES ($1, $2, 'outlet_closed', 'Closed') ON CONFLICT DO NOTHING`,
      [IDS.tenant, IDS.project],
    );
    const res = await putVisit(randomUUID(), {
      outlet_id: OUTLET.a,
      config_version: CONFIG,
      template_key: "slice1_visit",
      revision: 1,
      status: "cancelled",
      started_at: "2026-10-17T11:00:00Z",
      answers: [],
      photos: [],
      cancel_reason: "outlet_closed",
      cancelled_at: "2026-10-17T11:03:00Z",
      task_results: [{ task_id: T.reopen, done: true }],
    });
    expectRejected(res, 422, "invalid_cancellation");
  });
});

describe("a correction changes the result (ADR-0055 п. 5)", () => {
  test("not done any more: the task opens again; done again: it closes by the correction", async () => {
    const id = randomUUID();
    const body = visitBody({
      results: [{ task_id: T.reopen, done: true }],
      taskPhotos: { [T.reopen]: 1 },
    });
    expect((await putVisit(id, body)).statusCode).toBe(201);
    expect(await task(T.reopen)).toMatchObject({ status: "done", done_visit_id: id });
    const events = async () => (await martEvents(h.db.ownerUrl, { mentions: T.reopen })).length;
    const closed = await events();

    await advance(5);
    const second = corrected(body, 2, [{ task_id: T.reopen, done: false, comment: "Mistake" }]);
    let res = await putVisit(id, second);
    expect(res.statusCode, res.body).toBe(200);
    // ADR-0062 п. 8: opening the task again is a change of it too.
    expect(await events()).toBe(closed + 1);
    expect(await task(T.reopen)).toMatchObject({
      status: "open",
      done_at: null,
      done_visit_id: null,
      done_visit_local_date: null,
    });
    expect(await results(id)).toMatchObject([
      { task_id: T.reopen, value: { done: false, comment: "Mistake" } },
    ]);
    // The kept photo still belongs to the task.
    expect(await taskPhotos(id)).toMatchObject([{ task_id: T.reopen, removed_at: null }]);

    await advance(5);
    res = await putVisit(id, corrected(body, 3, [{ task_id: T.reopen, done: true }]));
    expect(res.statusCode, res.body).toBe(200);
    expect(await task(T.reopen)).toMatchObject({ status: "done", done_visit_id: id, done_at: now });
  });

  test("the closing visit drops its result: the task moves to the other visit that did it", async () => {
    const first = randomUUID();
    const second = randomUUID();
    const body = visitBody({ results: [{ task_id: T.move, done: true }] });
    expect((await putVisit(first, body)).statusCode).toBe(201);
    await advance(5);
    const secondAt = now;
    expect(
      (await putVisit(second, visitBody({ results: [{ task_id: T.move, done: true }] })))
        .statusCode,
    ).toBe(201);
    expect(await task(T.move)).toMatchObject({ done_visit_id: first });

    await advance(5);
    const res = await putVisit(first, corrected(body, 2, []));
    expect(res.statusCode, res.body).toBe(200);
    expect(await results(first)).toEqual([]);
    expect(await task(T.move)).toMatchObject({
      status: "done",
      done_visit_id: second,
      done_at: secondAt,
    });
  });

  test("a correction of a visit that did not close the task leaves it alone", async () => {
    // T.twice was closed by another visit; this one also did it, then drops its result.
    const id = randomUUID();
    const body = visitBody({ results: [{ task_id: T.twice, done: true }] });
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const before = await task(T.twice);
    await advance(5);
    expect((await putVisit(id, corrected(body, 2, []))).statusCode).toBe(200);
    expect(await task(T.twice)).toEqual(before);
  });
});

describe("concurrency (ADR-0055 п. 6)", () => {
  test("two visits closing one task at once: both 201, one closes it", async () => {
    const ids = [randomUUID(), randomUUID()];
    const res = await Promise.all(
      ids.map((id) => putVisit(id, visitBody({ results: [{ task_id: T.race, done: true }] }))),
    );
    expect(res.map((r) => r.statusCode)).toEqual([201, 201]);
    const row = await task(T.race);
    expect(row.status).toBe("done");
    expect(ids).toContain(row.done_visit_id);
  });

  test("a visit and a cancellation at once: no deadlock, the task ends done or cancelled", async () => {
    const id = randomUUID();
    const [visit, cancel] = await Promise.all([
      putVisit(id, visitBody({ results: [{ task_id: T.raceCancel, done: true }] })),
      h.app.inject({
        method: "PATCH",
        url: `${API}/projects/${IDS.project}/tasks/${T.raceCancel}`,
        headers: { authorization: `Bearer ${supervisor}` },
        payload: { status: "cancelled" },
      }),
    ]);
    expect(visit.statusCode, visit.body).toBe(201);
    const row = await task(T.raceCancel);
    if (row.status === "done") {
      expect(cancel.statusCode, cancel.body).toBe(409);
      expect(row.done_visit_id).toBe(id);
    } else {
      expect(cancel.statusCode, cancel.body).toBe(200);
      expect(row).toMatchObject({ status: "cancelled", done_visit_id: null });
    }
  });
});

describe("a correction chooses the next visit (ADR-0055 п. 5)", () => {
  test("the only other visit started after the due date: the task opens again", async () => {
    const first = randomUUID();
    // Started on the due date 2026-10-16 by the server clock: closes the task.
    const body = {
      ...visitBody({ results: [{ task_id: T.lateOther, done: true }] }),
      started_at: "2026-10-16T10:00:00Z",
      finished_at: "2026-10-16T10:25:00Z",
    };
    expect((await putVisit(first, body)).statusCode).toBe(201);
    expect(await task(T.lateOther)).toMatchObject({ status: "done", done_visit_id: first });
    // Started on the 17th: its result is stored, it does not close the task.
    expect(
      (await putVisit(randomUUID(), visitBody({ results: [{ task_id: T.lateOther, done: true }] })))
        .statusCode,
    ).toBe(201);
    await advance(5);
    const res = await putVisit(first, {
      ...corrected(body, 2, []),
      finished_at: "2026-10-16T12:00:00Z",
      // Corrected within the edit window of the 16th.
      corrected_at: "2026-10-16T12:00:00Z",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await task(T.lateOther)).toMatchObject({ status: "open", done_visit_id: null });
  });

  test("several other visits: the task moves to the earliest received", async () => {
    const first = randomUUID();
    const body = visitBody({ results: [{ task_id: T.several, done: true }] });
    expect((await putVisit(first, body)).statusCode).toBe(201);
    const others: [string, Date][] = [];
    for (let i = 0; i < 2; i++) {
      await advance(5);
      const id = randomUUID();
      expect(
        (await putVisit(id, visitBody({ results: [{ task_id: T.several, done: true }] })))
          .statusCode,
      ).toBe(201);
      others.push([id, now]);
    }
    await advance(5);
    expect((await putVisit(first, corrected(body, 2, []))).statusCode).toBe(200);
    expect(await task(T.several)).toMatchObject({
      status: "done",
      done_visit_id: others[0]?.[0],
      done_at: others[0]?.[1],
    });
  });
});
