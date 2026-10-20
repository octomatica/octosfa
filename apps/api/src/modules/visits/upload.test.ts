// S1-U1, S1-10, S1-11: visit acceptance `PUT /visits/{uuid}` (RFC-1 «Синхронизация вверх»,
// ADR-0017) against Postgres in a container; the photo path after the visit against MinIO.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { type Minio, startMinio } from "../../../test/minio.ts";
import { B, mobileToken, OUTLET, PHOTO, seedVisits, VISIT } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { createS3PhotoStorage } from "./index.ts";

const API = SURFACES.mobile.prefix;
const JPEG = Buffer.from("bytes of a photo taken during the visit");
const SHA = createHash("sha256").update(JPEG).digest("hex");

/** Outlets of project A besides OUTLET.a (assigned): never assigned, and assigned then removed. */
const UNASSIGNED = "0d000000-0000-4000-8000-0000000000a2";
const REMOVED = "0d000000-0000-4000-8000-0000000000a3";
/** Config version with real templates (version 1 of the fixture is an empty document). */
const CONFIG = 2;

/** The slice 1 fixture plus a template for unplanned visits that allows gallery photos. */
function configDocument() {
  const doc = JSON.parse(
    readFileSync(
      new URL("../../../../../contracts/fixtures/configs/slice1_visit.json", import.meta.url),
      "utf8",
    ),
  );
  doc.config_version = CONFIG;
  doc.templates.push({
    key: "unplanned_check",
    title: "Unplanned check",
    allow_unplanned: true,
    blocks: [
      {
        key: "main",
        title: "Main",
        required: true,
        repeat: { mode: "single" },
        questions: [
          {
            key: "shelf_photo",
            type: "photo",
            label: "Shelf",
            required: true,
            allow_gallery: true,
            max_count: 2,
          },
        ],
      },
    ],
  });
  return doc;
}

async function seed(db: TestDatabase) {
  await seedVisits(db);
  const document = JSON.stringify(configDocument());
  for (const [tenant, project] of [
    [IDS.tenant, IDS.project],
    [B.tenant, B.project],
  ]) {
    await query(
      db.ownerUrl,
      `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [tenant, project, CONFIG, document, USERS.projectAdmin.id],
    );
  }
  for (const [id, code] of [
    [UNASSIGNED, "O-2"],
    [REMOVED, "O-3"],
  ]) {
    await query(
      db.ownerUrl,
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
       VALUES ($1, $2, $3, $4, 'Outlet', 'Europe/Warsaw')`,
      [id, IDS.tenant, IDS.project, code],
    );
  }
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id, active)
     VALUES ($1, $2, $3, $4, true), ($1, $2, $3, $5, false), ($6, $7, $8, $9, true)`,
    [
      IDS.tenant,
      IDS.project,
      USERS.fieldWorker.id,
      OUTLET.a,
      REMOVED,
      B.tenant,
      B.project,
      B.worker.id,
      OUTLET.b,
    ],
  );
}

let minio: Minio;
let h: Harness;
let worker: string;
let workerB: string;
/** The API clock: fixed for the run, so `received_at` is exactly this. */
const START = new Date();

beforeAll(async () => {
  minio = await startMinio();
  // Presigned links are checked against real time: the API clock starts now.
  h = await harness(undefined, {
    seed,
    storage: createS3PhotoStorage(minio.config),
    start: START,
  });
  worker = await mobileToken(h, USERS.fieldWorker.email);
  workerB = await mobileToken(h, B.worker.email);
});

afterAll(async () => {
  await h?.close();
  await minio?.stop();
});

const DEVICE_TIME = "2026-10-17T10:31:00+02:00";

/** A complete visit of `slice1_visit` with one photo before and one after. */
function visitBody(o: { outlet?: string; before?: string; after?: string } = {}) {
  const before = o.before ?? randomUUID();
  const after = o.after ?? randomUUID();
  return {
    outlet_id: o.outlet ?? OUTLET.a,
    config_version: CONFIG,
    template_key: "slice1_visit",
    revision: 1,
    started_at: "2026-10-17T08:00:00Z",
    finished_at: "2026-10-17T08:25:00Z",
    start: { latitude: 52.23, longitude: 21.01, accuracy_m: 9 },
    finish: { latitude: 52.2301, longitude: 21.0101 },
    answers: [
      { key: "shelf_photo_before", value: [before] },
      { key: "display_ok", value: true },
      { key: "price_tags_ok", value: false },
      { key: "shelf_photo_after", value: [after] },
    ],
    photos: [
      {
        id: before,
        question_key: "shelf_photo_before",
        taken_at: "2026-10-17T08:02:00Z",
        location: { latitude: 52.23, longitude: 21.01, accuracy_m: 5 },
        source: "camera",
      },
      {
        id: after,
        question_key: "shelf_photo_after",
        taken_at: "2026-10-17T08:24:00Z",
        source: "camera",
      },
    ],
  };
}

type Body = ReturnType<typeof visitBody>;

function putVisit(
  id: string,
  body: unknown,
  o: { token?: string | null; project?: string; deviceTime?: string | null } = {},
) {
  const headers: Record<string, string> = {};
  const token = o.token === undefined ? worker : o.token;
  if (token) headers.authorization = `Bearer ${token}`;
  const deviceTime = o.deviceTime === undefined ? DEVICE_TIME : o.deviceTime;
  if (deviceTime) headers["x-device-time"] = deviceTime;
  return h.app.inject({
    method: "PUT",
    url: `${API}/projects/${o.project ?? IDS.project}/visits/${id}`,
    headers,
    payload: body as Record<string, unknown>,
  });
}

async function visitRow(id: string) {
  const [row] = await query(
    h.db.ownerUrl,
    `SELECT project_id, user_id, outlet_id, config_version, template_key, status, revision,
            local_date::text AS local_date, device_time, received_at, content_hash,
            started_latitude, started_accuracy_m, finished_latitude, finished_accuracy_m
     FROM visit WHERE id = $1`,
    [id],
  );
  return row;
}

const count = async (sql: string, params: unknown[]) =>
  Number((await query(h.db.ownerUrl, sql, params))[0]?.n);

function expectRejected(res: Awaited<ReturnType<typeof putVisit>>, status: number, code: string) {
  expect(res.statusCode, res.body).toBe(status);
  expect(res.json()).toMatchObject({ statusCode: status, code });
}

describe("S1-U1: acceptance of a new visit", () => {
  test("201 with every photo missing; visit, answers and photos are stored", async () => {
    const id = randomUUID();
    const body = visitBody();
    const res = await putVisit(id, body);
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toEqual({ missing_photo_ids: body.photos.map((p) => p.id) });

    const row = await visitRow(id);
    expect(row).toMatchObject({
      project_id: IDS.project,
      user_id: USERS.fieldWorker.id,
      outlet_id: OUTLET.a,
      config_version: CONFIG,
      template_key: "slice1_visit",
      status: "completed",
      revision: 1,
      local_date: "2026-10-17",
      started_latitude: 52.23,
      started_accuracy_m: 9,
      finished_latitude: 52.2301,
      finished_accuracy_m: null,
    });
    expect(row?.device_time).toEqual(new Date(DEVICE_TIME));
    expect(row?.received_at).toEqual(START);
    expect(row?.content_hash).toMatch(/^[0-9a-f]{64}$/);

    const answers = await query(
      h.db.ownerUrl,
      "SELECT question_key, value FROM answer WHERE visit_id = $1 ORDER BY question_key",
      [id],
    );
    expect(answers).toEqual([
      { question_key: "display_ok", value: true },
      { question_key: "price_tags_ok", value: false },
      { question_key: "shelf_photo_after", value: [body.photos[1]?.id] },
      { question_key: "shelf_photo_before", value: [body.photos[0]?.id] },
    ]);
    const photos = await query(
      h.db.ownerUrl,
      `SELECT id, question_key, storage_key, upload_status, source, latitude, accuracy_m
       FROM photo WHERE visit_id = $1 ORDER BY taken_at`,
      [id],
    );
    expect(photos).toEqual([
      {
        id: body.photos[0]?.id,
        question_key: "shelf_photo_before",
        storage_key: `${IDS.project}/2026/10/${id}/${body.photos[0]?.id}.jpg`,
        upload_status: "pending",
        source: "camera",
        latitude: 52.23,
        accuracy_m: 5,
      },
      expect.objectContaining({ id: body.photos[1]?.id, latitude: null }),
    ]);
    expect(h.sink.lines).toContainEqual(
      expect.objectContaining({ msg: "visits.accepted", visit_id: id, photos: 2 }),
    );
  });

  test("local date and photo key month follow the outlet zone, not UTC (ADR-0003, ADR-0017)", async () => {
    const id = randomUUID();
    // 22:10 UTC on 30 September is 00:10 on 1 October in Warsaw (CEST, +02:00): the day and the
    // month of the outlet, not of UTC.
    const body = {
      ...visitBody(),
      started_at: "2026-09-30T22:10:00Z",
      finished_at: "2026-09-30T22:40:00Z",
    };
    expect((await putVisit(id, body)).statusCode).toBe(201);
    expect((await visitRow(id))?.local_date).toBe("2026-10-01");
    const [photo] = await query(h.db.ownerUrl, "SELECT storage_key FROM photo WHERE id = $1", [
      body.photos[0]?.id,
    ]);
    expect(photo?.storage_key).toBe(`${IDS.project}/2026/10/${id}/${body.photos[0]?.id}.jpg`);
  });

  test("an empty photo list of an optional question is no answer: nothing stored for it", async () => {
    const id = randomUUID();
    const body = visitBody();
    body.answers.push({ key: "promo_photo", value: [] });
    body.answers.push({ key: "promo_present", value: false });
    expect((await putVisit(id, body)).statusCode).toBe(201);
    expect(
      await count(
        "SELECT count(*) AS n FROM answer WHERE visit_id = $1 AND question_key = 'promo_photo'",
        [id],
      ),
    ).toBe(0);
  });

  test("a required photo question with an empty list is invalid; gallery photos where allowed", async () => {
    const id = randomUUID();
    const body = {
      ...visitBody(),
      template_key: "unplanned_check",
      answers: [{ key: "shelf_photo", value: [] }],
      photos: [],
    };
    // The required photo question with an empty list is missing: invalid answers.
    expectRejected(await putVisit(id, body), 422, "invalid_answers");
    const photo = randomUUID();
    const ok = {
      ...body,
      answers: [{ key: "shelf_photo", value: [photo] }],
      photos: [
        {
          id: photo,
          question_key: "shelf_photo",
          taken_at: "2026-10-17T08:01:00Z",
          source: "gallery",
        },
      ],
    };
    const res = await putVisit(id, ok);
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toEqual({ missing_photo_ids: [photo] });
  });
});

describe("S1-U1: repeated sending is idempotent", () => {
  test("same body: 200, same visit, the missing photos only", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const again = await putVisit(id, body, { deviceTime: "2026-10-17T12:00:00+02:00" });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().missing_photo_ids.sort()).toEqual(body.photos.map((p) => p.id).sort());
    // The device time header is not content and is not overwritten.
    expect((await visitRow(id))?.device_time).toEqual(new Date(DEVICE_TIME));
    expect(await count("SELECT count(*) AS n FROM visit WHERE id = $1", [id])).toBe(1);
    expect(await count("SELECT count(*) AS n FROM answer WHERE visit_id = $1", [id])).toBe(4);
    expect(await count("SELECT count(*) AS n FROM photo WHERE visit_id = $1", [id])).toBe(2);
  });

  test("the same content in another key order and UUID case is the same visit", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const reordered = Object.fromEntries(Object.entries(lowerToUpper(body)).reverse());
    const res = await putVisit(id.toUpperCase(), reordered);
    expect(res.statusCode, res.body).toBe(200);
  });

  test("identifiers sent in upper case are stored in lower case; the repeat in lower case is the same", async () => {
    // Slice 1 answers are booleans and photos only; that strings other than identifiers keep their
    // case is checked by the unit test of lowerIds (accept.test.ts).
    const id = randomUUID();
    const body = visitBody();
    const res = await putVisit(id, lowerToUpper(body));
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toEqual({ missing_photo_ids: body.photos.map((p) => p.id) });
    expect((await visitRow(id))?.outlet_id).toBe(OUTLET.a);
    const answers = await query(
      h.db.ownerUrl,
      "SELECT question_key, value FROM answer WHERE visit_id = $1 AND question_key LIKE 'shelf%' ORDER BY question_key",
      [id],
    );
    expect(answers).toEqual([
      { question_key: "shelf_photo_after", value: [body.photos[1]?.id] },
      { question_key: "shelf_photo_before", value: [body.photos[0]?.id] },
    ]);
    expect((await putVisit(id, body)).statusCode).toBe(200);
  });

  test("ADR-0017 п. 4: a repeat is answered before the checks, even if they fail now", async () => {
    // An outlet of its own: the test removes its assignment.
    const outlet = randomUUID();
    await query(
      h.db.ownerUrl,
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
       VALUES ($1, $2, $3, $4, 'Outlet', 'Europe/Warsaw')`,
      [outlet, IDS.tenant, IDS.project, `O-${outlet}`],
    );
    await query(
      h.db.ownerUrl,
      `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id, active)
       VALUES ($1, $2, $3, $4, true)`,
      [IDS.tenant, IDS.project, USERS.fieldWorker.id, outlet],
    );
    const id = randomUUID();
    const body = visitBody({ outlet });
    expect((await putVisit(id, body)).statusCode).toBe(201);
    // The assignment is gone (not even a removed one is left): a new visit there is rejected.
    await query(h.db.ownerUrl, "DELETE FROM assignment WHERE outlet_id = $1", [outlet]);
    expectRejected(await putVisit(randomUUID(), visitBody({ outlet })), 422, "outlet_not_assigned");
    // The repeat of the accepted visit is still accepted.
    const again = await putVisit(id, body);
    expect(again.statusCode, again.body).toBe(200);
  });

  test("another order of answers is other content: 409", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    expectRejected(
      await putVisit(id, { ...body, answers: [...body.answers].reverse() }),
      409,
      "conflict",
    );
  });

  test("same revision, other content: 409; a greater revision after the edit window: 422", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const changed = {
      ...body,
      answers: body.answers.map((a) => (a.key === "display_ok" ? { ...a, value: false } : a)),
    };
    expectRejected(await putVisit(id, changed), 409, "conflict");
    // ADR-0039 п. 3: the device clock says 2026-10-17, the server clock is days later — the
    // correction is judged by the server clock, after the window of the visit day.
    expectRejected(
      await putVisit(id, { ...changed, revision: 2, corrected_at: DEVICE_TIME }),
      422,
      "edit_window_closed",
    );
    // Nothing changed.
    const [answer] = await query(
      h.db.ownerUrl,
      "SELECT value FROM answer WHERE visit_id = $1 AND question_key = 'display_ok'",
      [id],
    );
    expect(answer?.value).toBe(true);
  });

  test("concurrent sending of the same visit: one 201, the rest 200, one visit", async () => {
    const id = randomUUID();
    const body = visitBody();
    const results = await Promise.all([1, 2, 3, 4].map(() => putVisit(id, body)));
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 200, 200, 201]);
    expect(await count("SELECT count(*) AS n FROM photo WHERE visit_id = $1", [id])).toBe(2);
  });
});

/** The body with every UUID upper-cased (ids of the visit, the outlet and the photos). */
function lowerToUpper<
  T extends { outlet_id: string; answers: { value?: unknown }[]; photos: { id: string }[] },
>(body: T): T {
  const up = (s: string) => s.toUpperCase();
  return {
    ...body,
    outlet_id: up(body.outlet_id),
    answers: body.answers.map((a) =>
      Array.isArray(a.value) ? { ...a, value: (a.value as string[]).map(up) } : a,
    ),
    photos: body.photos.map((p) => ({ ...p, id: up(p.id) })),
  } as T;
}

describe("rejections of a new visit (ADR-0017 п. 5)", () => {
  test("a new visit with revision > 1 after the edit window: 422 edit_window_closed", async () => {
    expectRejected(
      await putVisit(randomUUID(), { ...visitBody(), revision: 2, corrected_at: DEVICE_TIME }),
      422,
      "edit_window_closed",
    );
  });

  test("RFC-1 «Конфликты»: a visit of an older published version is accepted", async () => {
    // Version 3 becomes the current one of project A; the visit is made by version 2.
    const [newer] = await query(
      h.db.ownerUrl,
      `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
       VALUES ($1, $2, 3, $3::jsonb, $4) RETURNING id`,
      [
        IDS.tenant,
        IDS.project,
        JSON.stringify({ ...configDocument(), config_version: 3 }),
        USERS.projectAdmin.id,
      ],
    );
    await query(h.db.ownerUrl, "UPDATE project SET current_config_version_id = $1 WHERE id = $2", [
      newer?.id,
      IDS.project,
    ]);
    const id = randomUUID();
    const res = await putVisit(id, visitBody());
    expect(res.statusCode, res.body).toBe(201);
    expect((await visitRow(id))?.config_version).toBe(CONFIG);
  });

  test("unknown outlet, config version and template: 422 with their codes", async () => {
    expectRejected(
      await putVisit(randomUUID(), visitBody({ outlet: randomUUID() })),
      422,
      "unknown_outlet",
    );
    expectRejected(
      await putVisit(randomUUID(), { ...visitBody(), config_version: 99 }),
      422,
      "unknown_config_version",
    );
    expectRejected(
      await putVisit(randomUUID(), { ...visitBody(), template_key: "no_such_template" }),
      422,
      "unknown_template",
    );
  });

  test("outlet never assigned: 422 outlet_not_assigned; a removed assignment still counts", async () => {
    expectRejected(
      await putVisit(randomUUID(), visitBody({ outlet: UNASSIGNED })),
      422,
      "outlet_not_assigned",
    );
    expect((await putVisit(randomUUID(), visitBody({ outlet: REMOVED }))).statusCode).toBe(201);
  });

  test("a template with allow_unplanned accepts an unassigned outlet", async () => {
    const photo = randomUUID();
    const body = {
      ...visitBody({ outlet: UNASSIGNED }),
      template_key: "unplanned_check",
      answers: [{ key: "shelf_photo", value: [photo] }],
      photos: [
        {
          id: photo,
          question_key: "shelf_photo",
          taken_at: "2026-10-17T08:01:00Z",
          source: "camera",
        },
      ],
    };
    expect((await putVisit(randomUUID(), body)).statusCode).toBe(201);
  });

  test("invalid answers: 422 invalid_answers with the errors of the validator", async () => {
    const body = visitBody();
    const res = await putVisit(randomUUID(), {
      ...body,
      answers: [
        ...body.answers.filter((a) => a.key !== "display_ok"),
        { key: "price_tags_ok", value: "yes" },
        { key: "no_such_question", value: 1 },
      ],
    });
    expectRejected(res, 422, "invalid_answers");
    expect(res.json().errors).toEqual(
      expect.arrayContaining([
        { key: "display_ok", code: "required" },
        { key: "price_tags_ok", code: "duplicate" },
        { key: "no_such_question", code: "unknown_key" },
      ]),
    );
  });

  test("photos that do not match the answers: 422 invalid_photos", async () => {
    const base = visitBody();
    const [before, after] = base.photos as [Body["photos"][0], Body["photos"][0]];
    const variants: Record<string, Body> = {
      "metadata without an answer": {
        ...base,
        photos: [...base.photos, { ...after, id: randomUUID() }],
      },
      "an answer without metadata": { ...base, photos: [before] },
      "metadata under another question": {
        ...base,
        photos: [before, { ...after, question_key: "shelf_photo_before" }],
      },
      "duplicate metadata": { ...base, photos: [before, before, after] },
      "a gallery photo where the question does not allow it": {
        ...base,
        photos: [{ ...before, source: "gallery" }, after],
      },
      "one photo in two answers": {
        ...base,
        answers: base.answers.map((a) =>
          a.key === "shelf_photo_after" ? { ...a, value: [before.id] } : a,
        ),
        photos: [before],
      },
      "metadata of a question that is not a photo": {
        ...base,
        photos: [...base.photos, { ...after, id: randomUUID(), question_key: "display_ok" }],
      },
    };
    for (const [name, body] of Object.entries(variants)) {
      const res = await putVisit(randomUUID(), body);
      expect(res.statusCode, name).toBe(422);
      expect(res.json().code, name).toBe("invalid_photos");
    }
  });

  test("a photo id taken by another visit of the project: 409, nothing stored", async () => {
    const id = randomUUID();
    const res = await putVisit(id, visitBody({ before: PHOTO.first }));
    expectRejected(res, 409, "conflict");
    expect(await visitRow(id)).toBeUndefined();
  });

  test("rejections are permanent and store nothing", async () => {
    const id = randomUUID();
    expectRejected(
      await putVisit(id, visitBody({ outlet: UNASSIGNED })),
      422,
      "outlet_not_assigned",
    );
    expect(await visitRow(id)).toBeUndefined();
    expect(await count("SELECT count(*) AS n FROM photo WHERE visit_id = $1", [id])).toBe(0);
  });
});

describe("request errors", () => {
  test("a malformed body: 400", async () => {
    const body = visitBody();
    const cases: unknown[] = [
      { ...body, outlet_id: "not-a-uuid" },
      { ...body, answers: [{ key: "display_ok", value: true, extra: 1 }] },
      { ...body, started_at: "yesterday" },
      { ...body, photos: [{ ...body.photos[0], source: "scanner" }] },
      (({ template_key: _, ...rest }) => rest)(body),
    ];
    for (const payload of cases) {
      const res = await putVisit(randomUUID(), payload);
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  test("X-Device-Time is required and needs an offset: 400", async () => {
    expect((await putVisit(randomUUID(), visitBody(), { deviceTime: null })).statusCode).toBe(400);
    for (const deviceTime of [
      "2026-10-17T10:31:00",
      "2026-10-17 10:31:00Z",
      "2026-02-30T10:31:00Z",
    ]) {
      expect(
        (await putVisit(randomUUID(), visitBody(), { deviceTime })).statusCode,
        deviceTime,
      ).toBe(400);
    }
    const res = await putVisit(randomUUID(), visitBody(), {
      deviceTime: "2026-10-17T08:31:00.123Z",
    });
    expect(res.statusCode).toBe(201);
  });

  test("a visit id that is not a UUID: 400", async () => {
    expect((await putVisit("visit-1", visitBody())).statusCode).toBe(400);
  });

  test("no token: 401", async () => {
    expect((await putVisit(randomUUID(), visitBody(), { token: null })).statusCode).toBe(401);
  });
});

describe("S1-11: isolation of tenants and projects", () => {
  test("a project the user is not a member of: 403", async () => {
    expect((await putVisit(randomUUID(), visitBody(), { project: B.project })).statusCode).toBe(
      403,
    );
    expect(
      (await putVisit(randomUUID(), visitBody(), { project: IDS.otherProject })).statusCode,
    ).toBe(403);
  });

  test("an outlet of another tenant is unknown", async () => {
    expectRejected(
      await putVisit(randomUUID(), visitBody({ outlet: OUTLET.b })),
      422,
      "unknown_outlet",
    );
  });

  test("a visit id taken in another tenant: 409, the other visit untouched and unseen", async () => {
    const res = await putVisit(VISIT.b, visitBody());
    expectRejected(res, 409, "conflict");
    expect(res.body).not.toContain(B.project);
    expect((await visitRow(VISIT.b))?.project_id).toBe(B.project);
    expect(await count("SELECT count(*) AS n FROM photo WHERE visit_id = $1", [VISIT.b])).toBe(2);
  });

  test("a photo id taken in another tenant on the same local date: 409", async () => {
    // PHOTO.onlyB is in project B on 2026-10-16; the primary key of `photo` is (local_date, id).
    const body = {
      ...visitBody({ before: PHOTO.onlyB }),
      started_at: "2026-10-16T08:00:00Z",
      finished_at: "2026-10-16T08:20:00Z",
    };
    const id = randomUUID();
    expectRejected(await putVisit(id, body), 409, "conflict");
    expect(await visitRow(id)).toBeUndefined();
  });

  test("the worker of tenant B uploads into B; A does not see the visit", async () => {
    const id = randomUUID();
    const res = await putVisit(id, visitBody({ outlet: OUTLET.b }), {
      token: workerB,
      project: B.project,
    });
    expect(res.statusCode, res.body).toBe(201);
    expect((await visitRow(id))?.project_id).toBe(B.project);
    // The worker of A sends a visit of A under the same id: taken by a visit A does not see.
    expectRejected(await putVisit(id, visitBody()), 409, "conflict");
  });
});

describe("S1-U2: photos after the visit, the whole path", () => {
  test("PUT visit → upload-url → PUT to storage → complete → the repeat reports nothing missing", async () => {
    const id = randomUUID();
    const body = visitBody();
    const accepted = await putVisit(id, body);
    expect(accepted.statusCode).toBe(201);
    const missing: string[] = accepted.json().missing_photo_ids;
    expect(missing).toHaveLength(2);

    for (const [i, photo] of missing.entries()) {
      const auth = { authorization: `Bearer ${worker}` };
      const link = await h.app.inject({
        method: "POST",
        url: `${API}/projects/${IDS.project}/photos/${photo}/upload-url`,
        headers: auth,
      });
      expect(link.statusCode, link.body).toBe(200);
      const { url, headers } = link.json();
      expect(new URL(url).pathname).toContain(`/${IDS.project}/2026/10/${id}/${photo}.jpg`);
      expect((await fetch(url, { method: "PUT", headers, body: JPEG })).status).toBe(200);
      const done = await h.app.inject({
        method: "POST",
        url: `${API}/projects/${IDS.project}/photos/${photo}/complete`,
        headers: auth,
        payload: { size_bytes: JPEG.length, sha256: SHA },
      });
      expect(done.statusCode, done.body).toBe(200);

      const repeat = await putVisit(id, body);
      expect(repeat.statusCode).toBe(200);
      expect(repeat.json().missing_photo_ids).toEqual(missing.slice(i + 1));
    }
  });
});

// Last in the file: deactivates the field worker and moves the API clock.
describe("S3-7: outbox of a deactivated user (task 3.10, ADR-0038)", () => {
  test("accepted for 7 days with the outbox-only token, then refresh answers the wipe", async () => {
    const login = await h.app.inject({
      method: "POST",
      url: `${API}/auth/login`,
      payload: { email: USERS.fieldWorker.email, password: PASSWORD, device: DEVICE },
    });
    expect(login.statusCode).toBe(200);
    const deactivated = await h.accounts.deactivate(USERS.fieldWorker.id);
    expect(deactivated).toMatchObject({ found: true, changed: true });

    h.advance(2 * 24 * 60 * 60);
    const refresh = (refresh_token: string) =>
      h.app.inject({ method: "POST", url: `${API}/auth/refresh`, payload: { refresh_token } });
    const limited = await refresh(login.json().refresh_token);
    expect(limited.statusCode).toBe(200);
    const { access_token: token, refresh_token: next, upload_until } = limited.json();
    expect(upload_until).toEqual(expect.any(String));

    const id = randomUUID();
    const body = visitBody();
    const res = await putVisit(id, body, { token });
    expect(res.statusCode, res.body).toBe(201);
    expect(await visitRow(id)).toMatchObject({ user_id: USERS.fieldWorker.id });
    const link = await h.app.inject({
      method: "POST",
      url: `${API}/projects/${IDS.project}/photos/${body.photos[0]?.id}/upload-url`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(link.statusCode, link.body).toBe(200);
    // `complete` takes the token too: the file is not uploaded yet, so 409, not 401/403.
    const complete = await h.app.inject({
      method: "POST",
      url: `${API}/projects/${IDS.project}/photos/${body.photos[0]?.id}/complete`,
      headers: { authorization: `Bearer ${token}` },
      payload: { size_bytes: JPEG.length, sha256: SHA },
    });
    expect(complete.statusCode, complete.body).toBe(409);
    expect(complete.json()).toMatchObject({ code: "not_uploaded" });
    const config = await h.app.inject({
      method: "GET",
      url: `${API}/projects/${IDS.project}/config/${CONFIG}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(config.statusCode).toBe(403);
    const pull = await h.app.inject({
      method: "POST",
      url: `${API}/projects/${IDS.project}/sync/pull`,
      headers: { authorization: `Bearer ${token}` },
      payload: { streams: {} },
    });
    expect(pull.statusCode).toBe(403);

    h.advance(5 * 24 * 60 * 60);
    expect((await putVisit(randomUUID(), visitBody(), { token })).statusCode).toBe(401);
    const wipe = await refresh(next);
    expect(wipe.statusCode).toBe(403);
    expect(wipe.json()).toMatchObject({ code: "user_deactivated" });
  });
});
