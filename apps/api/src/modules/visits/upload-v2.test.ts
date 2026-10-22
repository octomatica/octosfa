// S3-U1, S3-3, S3-4, S3-5: visit acceptance v2 (task 3.4, ADR-0040) — cancellation, corrections and
// the edit window, photos of a revision, duration, geofence, the plan link and the journal of
// refused uploads, against Postgres in a container with a fixed API clock.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.mobile.prefix;
const CONFIG = 2;
/** The API clock at the start: 14:00 in Warsaw on 2026-10-17. */
const START = new Date("2026-10-17T12:00:00Z");

/** Outlets of project A, all assigned to the field worker. */
const GEO = "0d000000-0000-4000-8000-0000000000c1"; // radius 100 m
const GEO_NO_RADIUS = "0d000000-0000-4000-8000-0000000000c2";
const NEW_YORK = "0d000000-0000-4000-8000-0000000000c3";
const PLAN_RULE = "0d000000-0000-4000-8000-0000000000d1";
const PLAN_GEO = "0d000000-0000-4000-8000-0000000000d2";
const PLAN_INACTIVE = "0d000000-0000-4000-8000-0000000000d3";

const LAT = 52.23;
const LON = 21.01;
/** 300 m north of (LAT, LON) on the sphere of the haversine (1° of latitude ≈ 111 195 m). */
const LAT_300M = LAT + 300 / 111_195.08;

/** slice1_visit with a geofence of 200 m and a duration of 5–120 minutes, and a copy without gps. */
function configDocument() {
  const doc = JSON.parse(
    readFileSync(
      new URL("../../../../../contracts/fixtures/configs/slice1_visit.json", import.meta.url),
      "utf8",
    ),
  );
  doc.config_version = CONFIG;
  const [visit] = doc.templates;
  doc.templates = [
    {
      ...visit,
      allow_unplanned: true,
      gps: { required: true, radius_m: 200 },
      duration: { min_minutes: 5, max_minutes: 120 },
    },
    { ...visit, key: "no_gps", allow_unplanned: true },
  ];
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
  const outlets: [string, string, number | null, number | null, number | null, string][] = [
    [GEO, "G-1", LAT, LON, 100, "Europe/Warsaw"],
    [GEO_NO_RADIUS, "G-2", LAT, LON, null, "Europe/Warsaw"],
    [NEW_YORK, "G-3", 40.7128, -74.006, null, "America/New_York"],
  ];
  for (const [id, code, lat, lon, radius, zone] of outlets) {
    await query(
      db.ownerUrl,
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, latitude, longitude,
                           geofence_radius_m, timezone)
       VALUES ($1, $2, $3, $4, 'Outlet', $5, $6, $7, $8)`,
      [id, IDS.tenant, IDS.project, code, lat, lon, radius, zone],
    );
  }
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id)
     SELECT $1, $2, $3, o FROM unnest($4::uuid[]) AS o`,
    [IDS.tenant, IDS.project, USERS.fieldWorker.id, [OUTLET.a, GEO, GEO_NO_RADIUS, NEW_YORK]],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit_plan_rule (id, tenant_id, project_id, user_id, outlet_id, weekdays, valid_from)
     VALUES ($1, $2, $3, $4, $5, '{6}', '2026-10-01')`,
    [PLAN_RULE, IDS.tenant, IDS.project, USERS.fieldWorker.id, GEO],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit_plan (id, tenant_id, project_id, user_id, outlet_id, plan_date, rule_id, active)
     VALUES ($1, $3, $4, $5, $6, '2026-10-17', $8, true),
            ($2, $3, $4, $5, $7, '2026-10-17', $8, false)`,
    [
      PLAN_GEO,
      PLAN_INACTIVE,
      IDS.tenant,
      IDS.project,
      USERS.fieldWorker.id,
      GEO,
      GEO_NO_RADIUS,
      PLAN_RULE,
    ],
  );
  // A deactivated reason of project A; a reason of project B only.
  await query(
    db.ownerUrl,
    `INSERT INTO cancel_reason (tenant_id, project_id, key, name, active)
     VALUES ($1, $2, 'old_reason', 'Old reason', false), ($3, $4, 'b_only', 'B only', true)`,
    [IDS.tenant, IDS.project, B.tenant, B.project],
  );
}

let h: Harness;
let worker: string;
let workerB: string;
/** The API clock as the test moved it. */
let now = START;

beforeAll(async () => {
  h = await harness(undefined, { seed, start: START });
  worker = await mobileToken(h, USERS.fieldWorker.email);
  workerB = await mobileToken(h, B.worker.email);
});

afterAll(async () => {
  await h?.close();
});

/** Moves the API clock to `to` and signs in again (access tokens live 15 minutes). */
async function moveClock(to: Date) {
  h.advance((to.getTime() - now.getTime()) / 1000);
  now = to;
  worker = await mobileToken(h, USERS.fieldWorker.email);
}

/** A complete visit of slice1_visit at `outlet`, started 13:00 and finished 13:25 in Warsaw. */
function visitBody(o: { outlet?: string; template?: string; photos?: string[] } = {}) {
  const [before, after] = o.photos ?? [randomUUID(), randomUUID()];
  return {
    outlet_id: o.outlet ?? GEO,
    config_version: CONFIG,
    template_key: o.template ?? "slice1_visit",
    revision: 1,
    started_at: "2026-10-17T11:00:00Z",
    finished_at: "2026-10-17T11:25:00Z",
    start: { latitude: LAT, longitude: LON, accuracy_m: 9 },
    finish: { latitude: LAT, longitude: LON },
    duration_seconds: 1500,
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
    ] as { id: string; question_key: string; taken_at: string; source: string }[],
  };
}

/** A cancelled visit: the header, the reason and the time of cancellation (ADR-0040 п. 2). */
function cancelledBody(o: { reason?: string; outlet?: string } = {}) {
  return {
    outlet_id: o.outlet ?? GEO,
    config_version: CONFIG,
    template_key: "slice1_visit",
    revision: 1,
    status: "cancelled",
    started_at: "2026-10-17T11:00:00Z",
    start: { latitude: LAT, longitude: LON },
    answers: [],
    photos: [],
    cancel_reason: o.reason ?? "outlet_closed",
    cancel_comment: "Closed for inventory",
    cancelled_at: "2026-10-17T11:03:00Z",
    duration_seconds: 180,
  };
}

/** The same visit corrected: `display_ok` changed, revision 2, finished again at 15:00 Warsaw. */
function corrected<T extends { answers: { key: string; value: unknown }[] }>(
  body: T,
  revision = 2,
): T {
  return {
    ...body,
    revision,
    finished_at: "2026-10-17T13:00:00Z",
    corrected_at: "2026-10-17T13:00:00Z",
    answers: body.answers.map((a) => (a.key === "display_ok" ? { ...a, value: false } : a)),
  };
}

function putVisit(
  id: string,
  body: unknown,
  o: { token?: string | null; project?: string; deviceTime?: string } = {},
) {
  const headers: Record<string, string> = { "x-device-time": o.deviceTime ?? now.toISOString() };
  const token = o.token === undefined ? worker : o.token;
  if (token) headers.authorization = `Bearer ${token}`;
  return h.app.inject({
    method: "PUT",
    url: `${API}/projects/${o.project ?? IDS.project}/visits/${id}`,
    headers,
    payload: body as Record<string, unknown>,
  });
}

function expectRejected(res: Awaited<ReturnType<typeof putVisit>>, status: number, code: string) {
  expect(res.statusCode, res.body).toBe(status);
  expect(res.json()).toMatchObject({ statusCode: status, code });
}

async function visitRow(id: string) {
  const [row] = await query(
    h.db.ownerUrl,
    `SELECT status, revision, finished_at, cancel_reason_key, cancel_comment, cancelled_at,
            duration_seconds, distance_m, outside_geofence, visit_plan_id, corrected_at,
            received_at, local_date::text AS local_date
     FROM visit WHERE id = $1`,
    [id],
  );
  return row;
}

const answers = (id: string) =>
  query(
    h.db.ownerUrl,
    "SELECT question_key, value FROM answer WHERE visit_id = $1 ORDER BY question_key",
    [id],
  );

const photos = (id: string) =>
  query(
    h.db.ownerUrl,
    "SELECT id, question_key, removed_at FROM photo WHERE visit_id = $1 ORDER BY taken_at, id",
    [id],
  );

const rejections = (id: string) =>
  query(
    h.db.ownerUrl,
    `SELECT project_id, user_id, outlet_id, revision, status_code, code, details, device_time
     FROM visit_rejection WHERE visit_id = $1 ORDER BY received_at`,
    [id],
  );

describe("S3-U1, S3-4: a cancelled visit", () => {
  test("header only with a known reason: 201, stored cancelled with the reason; a repeat — 200", async () => {
    const id = randomUUID();
    const res = await putVisit(id, cancelledBody());
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toEqual({ missing_photo_ids: [] });
    expect(await visitRow(id)).toMatchObject({
      status: "cancelled",
      revision: 1,
      finished_at: null,
      cancel_reason_key: "outlet_closed",
      cancel_comment: "Closed for inventory",
      cancelled_at: new Date("2026-10-17T11:03:00Z"),
      duration_seconds: 180,
      // ADR-0040 п. 5–6: a cancelled visit is a visit to the outlet too.
      distance_m: 0,
      outside_geofence: false,
      visit_plan_id: PLAN_GEO,
      corrected_at: null,
    });
    expect(await answers(id)).toEqual([]);
    expect((await putVisit(id, cancelledBody())).statusCode).toBe(200);
  });

  test("a deactivated reason of the project is accepted: the visit may have been cancelled offline", async () => {
    expect((await putVisit(randomUUID(), cancelledBody({ reason: "old_reason" }))).statusCode).toBe(
      201,
    );
  });

  test("an unknown reason, a reason of another project: 422 unknown_cancel_reason", async () => {
    expectRejected(
      await putVisit(randomUUID(), cancelledBody({ reason: "no_such" })),
      422,
      "unknown_cancel_reason",
    );
    expectRejected(
      await putVisit(randomUUID(), cancelledBody({ reason: "b_only" })),
      422,
      "unknown_cancel_reason",
    );
  });

  test("answers, photos, a finish or a revision above 1: 422 invalid_cancellation", async () => {
    const photo = randomUUID();
    const variants = [
      { answers: [{ key: "display_ok", value: true }] },
      {
        answers: [{ key: "shelf_photo_before", value: [photo] }],
        photos: [
          {
            id: photo,
            question_key: "shelf_photo_before",
            taken_at: "2026-10-17T11:02:00Z",
            source: "camera",
          },
        ],
      },
      { finished_at: "2026-10-17T11:03:00Z" },
      { finish: { latitude: LAT, longitude: LON } },
      { context: { outlet: {} } },
      { revision: 2, corrected_at: "2026-10-17T11:04:00Z" },
    ];
    for (const change of variants) {
      expectRejected(
        await putVisit(randomUUID(), { ...cancelledBody(), ...change }),
        422,
        "invalid_cancellation",
      );
    }
  });

  test("the shape of the status: 400", async () => {
    const { cancel_reason: _, ...noReason } = cancelledBody();
    const { cancelled_at: __, ...noTime } = cancelledBody();
    const { finished_at: ___, ...unfinished } = visitBody();
    for (const body of [
      noReason,
      noTime,
      unfinished,
      { ...visitBody(), cancel_reason: "outlet_closed" },
      { ...visitBody(), cancelled_at: "2026-10-17T11:03:00Z" },
      { ...visitBody(), revision: 2 },
    ]) {
      expect((await putVisit(randomUUID(), body)).statusCode).toBe(400);
    }
  });

  test("a cancelled visit is never corrected: 409", async () => {
    const id = randomUUID();
    expect((await putVisit(id, cancelledBody())).statusCode).toBe(201);
    expectRejected(await putVisit(id, corrected(visitBody())), 409, "conflict");
    expect((await visitRow(id))?.status).toBe("cancelled");
  });
});

describe("S3-U1, S3-5: corrections", () => {
  test("revision 2 inside the window: 200, answers replaced, «corrected» at reception", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const fix = corrected(body);
    const res = await putVisit(id, fix);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ missing_photo_ids: body.photos.map((p) => p.id) });
    expect(await visitRow(id)).toMatchObject({
      status: "completed",
      revision: 2,
      finished_at: new Date("2026-10-17T13:00:00Z"),
      corrected_at: now,
      received_at: now,
      visit_plan_id: PLAN_GEO,
    });
    expect((await answers(id)).find((a) => a.question_key === "display_ok")?.value).toBe(false);
    // A repeat of the correction is a repeat.
    expect((await putVisit(id, fix)).statusCode).toBe(200);
    // RFC-1 п. 4: the same or a lower revision with another content — 409, nothing changes.
    expectRejected(await putVisit(id, { ...fix, duration_seconds: 1 }), 409, "conflict");
    expectRejected(await putVisit(id, body), 409, "conflict");
    expect((await visitRow(id))?.duration_seconds).toBe(1500);
  });

  test("RFC-1: only the author repeats or corrects a visit; a supervisor of the project gets 409", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const other = await mobileToken(h, USERS.supervisor.email);
    expectRejected(await putVisit(id, body, { token: other }), 409, "conflict");
    expectRejected(await putVisit(id, corrected(body), { token: other }), 409, "conflict");
    expect(await visitRow(id)).toMatchObject({ revision: 1, corrected_at: null });
    expect((await answers(id)).find((a) => a.question_key === "display_ok")?.value).toBe(true);
    expect(await rejections(id)).toMatchObject([
      { user_id: USERS.supervisor.id, status_code: 409, code: "conflict" },
      { user_id: USERS.supervisor.id, status_code: 409, code: "conflict" },
    ]);
  });

  test("a correction never changes the start, the outlet or the template: 409", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    for (const change of [
      { started_at: "2026-10-17T11:01:00Z" },
      { start: { latitude: LAT_300M, longitude: LON } },
      { start: null },
      { outlet_id: GEO_NO_RADIUS },
      { template_key: "no_gps" },
    ]) {
      expectRejected(await putVisit(id, { ...corrected(body), ...change }), 409, "conflict");
    }
  });

  test("a correction is checked like a new visit: 422 invalid_answers, nothing changes", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const broken = {
      ...corrected(body),
      answers: corrected(body).answers.filter((a) => a.key !== "display_ok"),
    };
    expectRejected(await putVisit(id, broken), 422, "invalid_answers");
    expect((await visitRow(id))?.revision).toBe(1);
  });

  test("revision 2 as the first upload (corrected before sending): 201, «corrected»", async () => {
    const id = randomUUID();
    const res = await putVisit(id, corrected(visitBody()));
    expect(res.statusCode, res.body).toBe(201);
    expect(await visitRow(id)).toMatchObject({ revision: 2, corrected_at: now });
  });

  test("photos of a revision: kept, added, removed and returned", async () => {
    const [p1, p2, p3] = [randomUUID(), randomUUID(), randomUUID()];
    const id = randomUUID();
    const body = visitBody({ photos: [p1, p2] });
    expect((await putVisit(id, body)).statusCode).toBe(201);
    await query(
      h.db.ownerUrl,
      `UPDATE photo SET upload_status = 'uploaded', size_bytes = 10, sha256 = repeat('a', 64),
              uploaded_at = now(), expires_at = now() + interval '1 year' WHERE id = $1`,
      [p1],
    );

    // Revision 2: p2 replaced by p3 in the «after» answer, p1 kept.
    const second = {
      ...corrected(body),
      answers: corrected(body).answers.map((a) =>
        a.key === "shelf_photo_after" ? { ...a, value: [p3] } : a,
      ),
      photos: [body.photos[0], { ...body.photos[1], id: p3, taken_at: "2026-10-17T12:59:00Z" }],
    } as ReturnType<typeof visitBody>;
    const res = await putVisit(id, second);
    expect(res.statusCode, res.body).toBe(200);
    // p1 is uploaded, p2 removed: only p3 is missing.
    expect(res.json()).toEqual({ missing_photo_ids: [p3] });
    expect(await photos(id)).toEqual([
      { id: p1, question_key: "shelf_photo_before", removed_at: null },
      { id: p2, question_key: "shelf_photo_after", removed_at: now },
      { id: p3, question_key: "shelf_photo_after", removed_at: null },
    ]);
    // The admin card shows the photos of the latest revision only.
    const card = await h.visits.reader.get(
      { tenantId: IDS.tenant, projectId: IDS.project, userId: USERS.projectAdmin.id },
      id,
    );
    expect(card?.photos.map((p) => p.id)).toEqual([p1, p3]);

    // Revision 3: p2 comes back into «before» next to p1, p3 is removed.
    const third = {
      ...corrected(body, 3),
      answers: corrected(body).answers.map((a) =>
        a.key === "shelf_photo_before"
          ? { ...a, value: [p1, p2] }
          : a.key === "shelf_photo_after"
            ? { ...a, value: [p1] }
            : a,
      ),
    } as ReturnType<typeof visitBody>;
    // p1 in two answers: one photo is in one answer only.
    expectRejected(await putVisit(id, third), 422, "invalid_photos");
    const fourth = {
      ...corrected(body, 3),
      answers: [
        { key: "shelf_photo_before", value: [p1] },
        { key: "display_ok", value: true },
        { key: "shelf_photo_after", value: [p2] },
      ],
    } as ReturnType<typeof visitBody>;
    expect((await putVisit(id, fourth)).json()).toEqual({ missing_photo_ids: [p2] });
    expect((await photos(id)).map((p) => [p.id, p.removed_at === null])).toEqual([
      [p1, true],
      [p2, true],
      [p3, false],
    ]);
  });

  test("a new photo whose id another visit uses: 409, nothing changes", async () => {
    const other = visitBody();
    expect((await putVisit(randomUUID(), other)).statusCode).toBe(201);
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const taken = other.photos[1]?.id ?? "";
    const fix = {
      ...corrected(body),
      answers: corrected(body).answers.map((a) =>
        a.key === "shelf_photo_after" ? { ...a, value: [taken] } : a,
      ),
      photos: [body.photos[0], { ...body.photos[1], id: taken }],
    } as ReturnType<typeof visitBody>;
    expectRejected(await putVisit(id, fix), 409, "conflict");
    expect((await visitRow(id))?.revision).toBe(1);
  });
});

describe("S3-5: the edit window (ADR-0040 п. 3)", () => {
  // These tests move the clock forward: they run last in this file.
  test("by the server clock: closed after the local midnight of the outlet, open with the project hours", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const ny = randomUUID();
    // 16:00 in New York on 2026-10-17 (20:00 UTC).
    const nyBody = {
      ...visitBody({ outlet: NEW_YORK }),
      started_at: "2026-10-17T20:00:00Z",
      finished_at: "2026-10-17T20:25:00Z",
      start: null,
      finish: null,
    };
    expect((await putVisit(ny, nyBody)).statusCode).toBe(201);
    expect((await visitRow(ny))?.local_date).toBe("2026-10-17");

    // 00:30 in Warsaw on 2026-10-18; 18:30 in New York on 2026-10-17.
    await moveClock(new Date("2026-10-17T22:30:00Z"));
    const late = { ...corrected(body), corrected_at: now.toISOString() };
    expectRejected(await putVisit(id, late), 422, "edit_window_closed");
    // The window is in the zone of the outlet.
    expect(
      (await putVisit(ny, { ...corrected(nyBody), corrected_at: now.toISOString() })).statusCode,
    ).toBe(200);

    // Project setting: 3 hours after midnight.
    await query(h.db.ownerUrl, "UPDATE project SET edit_window_hours = 3 WHERE id = $1", [
      IDS.project,
    ]);
    try {
      expect((await putVisit(id, late)).statusCode).toBe(200);
      await moveClock(new Date("2026-10-18T01:30:00Z")); // 03:30 in Warsaw
      expectRejected(
        await putVisit(id, { ...corrected(body, 3), corrected_at: now.toISOString() }),
        422,
        "edit_window_closed",
      );
    } finally {
      await query(h.db.ownerUrl, "UPDATE project SET edit_window_hours = 0 WHERE id = $1", [
        IDS.project,
      ]);
    }
  });

  test("a correction made offline in the window is accepted the next day", async () => {
    await moveClock(new Date("2026-10-17T12:00:00Z"));
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    // Corrected at 15:00 Warsaw, sent at 09:00 the next day with a right clock.
    await moveClock(new Date("2026-10-18T07:00:00Z"));
    const res = await putVisit(id, corrected(body));
    expect(res.statusCode, res.body).toBe(200);
    expect((await visitRow(id))?.corrected_at).toEqual(now);
  });

  test("S3-5: a device clock set back a day does not reopen the window", async () => {
    await moveClock(new Date("2026-10-17T12:00:00Z"));
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    // The next day at 10:00 the device says it is 2026-10-17 10:00 and that it corrected at 09:59.
    await moveClock(new Date("2026-10-18T08:00:00Z"));
    const res = await putVisit(
      id,
      { ...corrected(body), corrected_at: "2026-10-17T07:59:00Z" },
      { deviceTime: "2026-10-17T08:00:00Z" },
    );
    expectRejected(res, 422, "edit_window_closed");
    const [row] = await rejections(id);
    expect(row).toMatchObject({ status_code: 422, code: "edit_window_closed", revision: 2 });
  });
});

describe("S3-3: duration and geofence (ADR-0040 п. 4–5)", () => {
  test("the outlet radius comes first: 300 m from an outlet of 100 m is outside", async () => {
    await moveClock(START);
    const id = randomUUID();
    const body = {
      ...visitBody(),
      start: { latitude: LAT_300M, longitude: LON },
      duration_seconds: 120,
    };
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const row = await visitRow(id);
    expect(row?.distance_m).toBeGreaterThanOrEqual(299);
    expect(row?.distance_m).toBeLessThanOrEqual(301);
    expect(row).toMatchObject({ outside_geofence: true, duration_seconds: 120 });
  });

  test("no outlet radius: the template's (200 m), then 150 m", async () => {
    const start = { latitude: LAT + 180 / 111_195.08, longitude: LON };
    const withTemplate = randomUUID();
    expect(
      (await putVisit(withTemplate, { ...visitBody({ outlet: GEO_NO_RADIUS }), start })).statusCode,
    ).toBe(201);
    expect(await visitRow(withTemplate)).toMatchObject({
      distance_m: 180,
      outside_geofence: false,
    });
    const plain = randomUUID();
    const body = { ...visitBody({ outlet: GEO_NO_RADIUS, template: "no_gps" }), start };
    expect((await putVisit(plain, body)).statusCode).toBe(201);
    expect(await visitRow(plain)).toMatchObject({ distance_m: 180, outside_geofence: true });
  });

  test("no coordinates of the start or of the outlet: no distance; no duration is fine", async () => {
    const noStart = randomUUID();
    const { duration_seconds: _, ...body } = { ...visitBody(), start: null };
    expect((await putVisit(noStart, body)).statusCode).toBe(201);
    expect(await visitRow(noStart)).toMatchObject({
      distance_m: null,
      outside_geofence: null,
      duration_seconds: null,
    });
    const noOutlet = randomUUID();
    expect((await putVisit(noOutlet, visitBody({ outlet: OUTLET.a }))).statusCode).toBe(201);
    expect(await visitRow(noOutlet)).toMatchObject({ distance_m: null, outside_geofence: null });
  });

  test("null of a new field is its absence: the same content, a repeat", async () => {
    const id = randomUUID();
    const { duration_seconds: _, ...body } = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const res = await putVisit(id, {
      ...body,
      status: null,
      duration_seconds: null,
      corrected_at: null,
    });
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("the plan link (ADR-0036 п. 1, ADR-0040 п. 6)", () => {
  test("an active planned visit of the user, outlet and date is linked; an inactive one is not", async () => {
    const planned = randomUUID();
    expect((await putVisit(planned, visitBody())).statusCode).toBe(201);
    expect((await visitRow(planned))?.visit_plan_id).toBe(PLAN_GEO);
    const inactive = randomUUID();
    expect((await putVisit(inactive, visitBody({ outlet: GEO_NO_RADIUS }))).statusCode).toBe(201);
    expect((await visitRow(inactive))?.visit_plan_id).toBeNull();
  });

  test("acceptance waits for a writer of the plan (the change_seq lock) and links its plan", async () => {
    const client = new pg.Client({ connectionString: h.db.ownerUrl });
    await client.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `change_seq:${IDS.project}`,
      ]);
      // The writer activates the plan of GEO_NO_RADIUS before it commits.
      await client.query("UPDATE visit_plan SET active = true WHERE id = $1", [PLAN_INACTIVE]);
      const id = randomUUID();
      let done = false;
      const sending = putVisit(id, visitBody({ outlet: GEO_NO_RADIUS })).then((r) => {
        done = true;
        return r;
      });
      await new Promise((r) => setTimeout(r, 500));
      expect(done).toBe(false);
      await client.query("COMMIT");
      expect((await sending).statusCode).toBe(201);
      expect((await visitRow(id))?.visit_plan_id).toBe(PLAN_INACTIVE);
    } finally {
      await client.query("UPDATE visit_plan SET active = false WHERE id = $1", [PLAN_INACTIVE]);
      await client.end();
    }
  });
});

describe("Г8: the journal of refused uploads (ADR-0040 п. 9)", () => {
  test("422 with the answer errors and 409 are journaled with the reason, not the visit", async () => {
    const id = randomUUID();
    const body = visitBody();
    const broken = { ...body, answers: body.answers.filter((a) => a.key !== "display_ok") };
    expectRejected(await putVisit(id, broken), 422, "invalid_answers");
    expect(await rejections(id)).toEqual([
      {
        project_id: IDS.project,
        user_id: USERS.fieldWorker.id,
        outlet_id: GEO,
        revision: 1,
        status_code: 422,
        code: "invalid_answers",
        details: [{ key: "checks", code: "required" }],
        device_time: now,
      },
    ]);
    expect(await visitRow(id)).toBeUndefined();

    expect((await putVisit(id, body)).statusCode).toBe(201);
    expectRejected(await putVisit(id, { ...body, duration_seconds: 7 }), 409, "conflict");
    expect((await rejections(id)).map((r) => [r.status_code, r.code])).toEqual([
      [422, "invalid_answers"],
      [409, "conflict"],
    ]);
  });

  test("400 is journaled with the message of the validator, once the user is known", async () => {
    const id = randomUUID();
    const res = await putVisit(id, { ...visitBody(), started_at: "yesterday" });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain("started_at");
    const [row] = await rejections(id);
    expect(row).toMatchObject({
      status_code: 400,
      code: "bad_request",
      outlet_id: GEO,
      revision: 1,
      details: { message: expect.stringContaining("started_at") },
    });

    // A bad device time header: journaled without it.
    const badHeader = randomUUID();
    expect((await putVisit(badHeader, visitBody(), { deviceTime: "now" })).statusCode).toBe(400);
    expect(await rejections(badHeader)).toEqual([
      expect.objectContaining({ code: "bad_request", device_time: null }),
    ]);

    // No token: 401 before anything; another project: the same 400, not journaled.
    const anonymous = randomUUID();
    expect((await putVisit(anonymous, { revision: 0 }, { token: null })).statusCode).toBe(401);
    expect((await putVisit(anonymous, { revision: 0 }, { project: B.project })).statusCode).toBe(
      400,
    );
    expect((await putVisit(anonymous, visitBody(), { project: B.project })).statusCode).toBe(403);
    expect(await rejections(anonymous)).toEqual([]);
  });

  test("S3-12: refusals land in the project of the request; the other project sees none", async () => {
    const id = randomUUID();
    expectRejected(
      await putVisit(id, cancelledBody({ outlet: OUTLET.b, reason: "old_reason" }), {
        token: workerB,
        project: B.project,
      }),
      422,
      "unknown_cancel_reason",
    );
    const [row] = await rejections(id);
    expect(row?.project_id).toBe(B.project);
    const appRows = await h.visits.reader.list(
      { tenantId: IDS.tenant, projectId: IDS.project, userId: USERS.projectAdmin.id },
      { limit: 200 },
    );
    expect(appRows.find((v) => v.id === id)).toBeUndefined();
  });
});

describe("mart events (task 5.1, ADR-0062 п. 8)", () => {
  const events = (id: string) => martEvents(h.db.ownerUrl, { mentions: id });

  test("a new, a corrected and a cancelled visit each write visit_accepted; a repeat does not", async () => {
    const id = randomUUID();
    const body = visitBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    const accepted = {
      kind: "visit_accepted",
      project_id: IDS.project,
      payload: { visit_id: id, local_date: "2026-10-17" },
    };
    expect(await events(id)).toEqual([accepted]);
    expect((await putVisit(id, body)).statusCode).toBe(200);
    expect(await events(id)).toEqual([accepted]);
    expect((await putVisit(id, corrected(body))).statusCode).toBe(200);
    expect(await events(id)).toEqual([accepted, accepted]);

    const cancelled = randomUUID();
    expect((await putVisit(cancelled, cancelledBody())).statusCode).toBe(201);
    expect(await events(cancelled)).toEqual([
      { ...accepted, payload: { visit_id: cancelled, local_date: "2026-10-17" } },
    ]);
  });

  test("a refused visit or correction writes nothing", async () => {
    const id = randomUUID();
    expectRejected(
      await putVisit(id, cancelledBody({ reason: "no_such" })),
      422,
      "unknown_cancel_reason",
    );
    const visit = randomUUID();
    const body = visitBody();
    expect((await putVisit(visit, body)).statusCode).toBe(201);
    const bad = corrected(body);
    bad.answers = bad.answers.filter((a) => a.key !== "display_ok");
    expect((await putVisit(visit, bad)).statusCode).toBe(422);
    expect(await events(id)).toEqual([]);
    expect(await events(visit)).toHaveLength(1);
  });
});
