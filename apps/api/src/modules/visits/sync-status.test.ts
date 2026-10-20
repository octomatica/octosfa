// Task 3.13: `GET /me/sync-status` (RFC-1) — what the server received from the user: own visits,
// photos and refused uploads of the journal (ADR-0040 п. 9) within 30 days, against Postgres in a
// container with a movable API clock.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import {
  B,
  mobileToken,
  OUTLET,
  PHOTO,
  seedVisits,
  storageKey,
  VISIT,
} from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.mobile.prefix;
/** 30 days back from it is 2026-09-17T12:00Z. */
const START = new Date("2026-10-17T12:00:00Z");

const CANCELLED = "0e000000-0000-4000-8000-0000000000c1";
/** Received 2026-09-10: outside the window. */
const OLD = "0e000000-0000-4000-8000-0000000000c2";
const REMOVED_PHOTO = "0f000000-0000-4000-8000-0000000000c1";
const OLD_PHOTO = "0f000000-0000-4000-8000-0000000000c2";
const REJECTED = {
  conflict: "0e000000-0000-4000-8000-0000000000d1",
  badRequest: "0e000000-0000-4000-8000-0000000000d2",
  old: "0e000000-0000-4000-8000-0000000000d3",
  supervisor: "0e000000-0000-4000-8000-0000000000d4",
  b: "0e000000-0000-4000-8000-0000000000d5",
};

async function seed(db: TestDatabase) {
  await seedVisits(db);
  const a = [IDS.tenant, IDS.project] as const;
  await query(
    db.ownerUrl,
    `INSERT INTO cancel_reason (tenant_id, project_id, key, name) VALUES ($1, $2, 'test_closed', 'Closed')`,
    [...a],
  );
  // The worker's own: a cancelled visit today, an old one with a photo, a correction, an uploaded
  // and a removed photo of VISIT.worker (it keeps one pending photo).
  await query(
    db.ownerUrl,
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                        status, started_at, finished_at, local_date, device_time, received_at,
                        content_hash, cancel_reason_key, cancelled_at)
     VALUES ($1, $3, $4, $5, $6, 1, 'slice1_visit', 'cancelled', '2026-10-17T09:00Z', NULL,
             '2026-10-17', '2026-10-17T09:05Z', '2026-10-17T09:06Z', 'h-c', 'test_closed',
             '2026-10-17T09:04Z'),
            ($2, $3, $4, $5, $6, 1, 'slice1_visit', 'completed', '2026-09-10T09:00Z',
             '2026-09-10T09:25Z', '2026-09-10', '2026-09-10T09:30Z', '2026-09-10T09:31Z', 'h-o',
             NULL, NULL)`,
    [CANCELLED, OLD, ...a, USERS.fieldWorker.id, OUTLET.a],
  );
  await query(db.ownerUrl, "UPDATE visit SET corrected_at = '2026-10-16T15:00Z' WHERE id = $1", [
    VISIT.workerNextDay,
  ]);
  await query(
    db.ownerUrl,
    `UPDATE photo SET upload_status = 'uploaded', size_bytes = 10, sha256 = repeat('a', 64),
                      uploaded_at = '2026-10-15T10:00Z', expires_at = '2027-04-15T10:00Z'
     WHERE id = $1 AND project_id = $2`,
    [PHOTO.first, IDS.project],
  );
  for (const [id, visit, date, removed] of [
    [REMOVED_PHOTO, VISIT.worker, "2026-10-15", "2026-10-15T12:00Z"],
    [OLD_PHOTO, OLD, "2026-09-10", null],
  ] as const) {
    await query(
      db.ownerUrl,
      `INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, question_key, storage_key,
                          taken_at, source, removed_at)
       VALUES ($1, $2, $3, $4, $5::date, 'shelf_photo_after', $6, $5::date + time '09:05', 'camera', $7)`,
      [id, ...a, visit, date, storageKey(IDS.project, date, visit, id), removed],
    );
  }
  const rejections: [string, string, string, string, number | null, number, string, string][] = [
    [
      REJECTED.conflict,
      IDS.tenant,
      IDS.project,
      USERS.fieldWorker.id,
      1,
      409,
      "conflict",
      "2026-10-16T08:00Z",
    ],
    [
      REJECTED.badRequest,
      IDS.tenant,
      IDS.project,
      USERS.fieldWorker.id,
      null,
      400,
      "bad_request",
      "2026-10-17T08:00Z",
    ],
    [
      REJECTED.old,
      IDS.tenant,
      IDS.project,
      USERS.fieldWorker.id,
      2,
      422,
      "invalid_answers",
      "2026-09-01T08:00Z",
    ],
    [
      REJECTED.supervisor,
      IDS.tenant,
      IDS.project,
      USERS.supervisor.id,
      1,
      422,
      "unknown_outlet",
      "2026-10-16T08:00Z",
    ],
    [REJECTED.b, B.tenant, B.project, B.worker.id, 1, 409, "conflict", "2026-10-16T08:00Z"],
  ];
  for (const r of rejections) {
    await query(
      db.ownerUrl,
      `INSERT INTO visit_rejection (visit_id, tenant_id, project_id, user_id, revision, status_code,
                                    code, details, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '{"message": "secret details"}', $8)`,
      r,
    );
  }
}

let h: Harness;
let now = START;

beforeAll(async () => {
  h = await harness(undefined, { seed, start: START });
});

afterAll(async () => {
  await h?.close();
});

function syncStatus(token: string | undefined, project = IDS.project, deviceTime?: string) {
  return h.app.inject({
    method: "GET",
    url: `${API}/projects/${project}/me/sync-status`,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(deviceTime ? { "x-device-time": deviceTime } : {}),
    },
  });
}

/** Moves the API clock to `to`. */
function moveClock(to: Date) {
  h.advance((to.getTime() - now.getTime()) / 1000);
  now = to;
}

/** The worker's own rows at START: the old visit, photo and refusal are outside the window. */
const WORKER_AT_START = {
  server_time: "2026-10-17T12:00:00.000Z",
  window_days: 30,
  visits: { received: 3, last_received_at: "2026-10-17T09:06:00.000Z", cancelled: 1, corrected: 1 },
  photos: { uploaded: 1, missing: 1 },
  rejections: [
    {
      visit_id: REJECTED.badRequest,
      revision: null,
      http_status: 400,
      code: "bad_request",
      received_at: "2026-10-17T08:00:00.000Z",
    },
    {
      visit_id: REJECTED.conflict,
      revision: 1,
      http_status: 409,
      code: "conflict",
      received_at: "2026-10-16T08:00:00.000Z",
    },
  ],
};

describe("GET /me/sync-status (task 3.13)", () => {
  test("own visits, photos and refusals within 30 days, newest refusal first", async () => {
    const res = await syncStatus(await mobileToken(h, USERS.fieldWorker.email));
    expect(res.statusCode, res.body).toBe(200);
    // Exactly: no details or outlet of a refusal, no rows of the supervisor or tenant B.
    expect(res.json()).toEqual(WORKER_AT_START);
  });

  test("another user of the project and tenant B see only their own rows", async () => {
    const sup = await syncStatus(await mobileToken(h, USERS.supervisor.email));
    expect(sup.statusCode, sup.body).toBe(200);
    expect(sup.json()).toMatchObject({
      visits: { received: 1, cancelled: 0, corrected: 0 },
      photos: { uploaded: 0, missing: 1 },
      rejections: [{ visit_id: REJECTED.supervisor, http_status: 422, code: "unknown_outlet" }],
    });
    const b = await syncStatus(await mobileToken(h, B.worker.email), B.project);
    expect(b.statusCode, b.body).toBe(200);
    expect(b.json()).toMatchObject({
      visits: { received: 1, last_received_at: "2026-10-16T09:22:00.000Z" },
      photos: { uploaded: 0, missing: 2 },
      rejections: [{ visit_id: REJECTED.b, code: "conflict" }],
    });
    expect(b.json().rejections).toHaveLength(1);
  });

  test("X-Device-Time is optional and a wrong one does not fail the request", async () => {
    const token = await mobileToken(h, USERS.fieldWorker.email);
    expect((await syncStatus(token, IDS.project, "2026-10-17T14:00:00+02:00")).statusCode).toBe(
      200,
    );
    expect((await syncStatus(token, IDS.project, "yesterday")).statusCode).toBe(200);
  });

  test("another project is 403; an admin token or none is 401", async () => {
    const token = await mobileToken(h, USERS.fieldWorker.email);
    const other = await syncStatus(token, B.project);
    expect(other.statusCode).toBe(403);
    expect(other.json().message).toBe("No access to this project");
    expect((await syncStatus(token, IDS.otherProject)).statusCode).toBe(403);
    const login = await h.app.inject({
      method: "POST",
      url: `${SURFACES.admin.prefix}/auth/login`,
      payload: { email: USERS.projectAdmin.email, password: PASSWORD },
    });
    expect((await syncStatus(login.json().access_token)).statusCode).toBe(401);
    expect((await syncStatus(undefined)).statusCode).toBe(401);
  });

  // Last in the file: moves the API clock and deactivates the field worker.
  test("the window follows the server clock; the outbox-only token reads it (ADR-0038)", async () => {
    // VISIT.worker was received 2026-10-15T09:22Z: still in the window a minute before 30 days...
    moveClock(new Date("2026-11-14T09:21:00Z"));
    const inside = await syncStatus(await mobileToken(h, USERS.fieldWorker.email));
    expect(inside.json()).toMatchObject({
      visits: { received: 3, cancelled: 1, corrected: 1 },
      photos: { uploaded: 1, missing: 1 },
    });
    expect(inside.json().rejections).toHaveLength(2);

    // ...and out of it a minute after, with its photos.
    moveClock(new Date("2026-11-14T09:23:00Z"));
    const login = await h.app.inject({
      method: "POST",
      url: `${API}/auth/login`,
      payload: { email: USERS.fieldWorker.email, password: PASSWORD, device: DEVICE },
    });
    expect(login.statusCode).toBe(200);
    const outside = await syncStatus(login.json().access_token);
    expect(outside.json()).toMatchObject({
      visits: { received: 2, last_received_at: "2026-10-17T09:06:00.000Z", corrected: 1 },
      photos: { uploaded: 0, missing: 0 },
    });

    // A day later the next visit (received 2026-10-16T09:22Z) and the 409 of 2026-10-16 are out too,
    // read with the outbox-only token of the deactivated worker.
    const deactivated = await h.accounts.deactivate(USERS.fieldWorker.id);
    expect(deactivated).toMatchObject({ found: true, changed: true });
    moveClock(new Date("2026-11-15T09:23:00Z"));
    const refresh = await h.app.inject({
      method: "POST",
      url: `${API}/auth/refresh`,
      payload: { refresh_token: login.json().refresh_token },
    });
    expect(refresh.statusCode, refresh.body).toBe(200);
    expect(refresh.json().upload_until).toEqual(expect.any(String));
    const outbox = await syncStatus(refresh.json().access_token);
    expect(outbox.statusCode, outbox.body).toBe(200);
    expect(outbox.json()).toMatchObject({
      server_time: "2026-11-15T09:23:00.000Z",
      visits: { received: 1, cancelled: 1, corrected: 0 },
      rejections: [{ visit_id: REJECTED.badRequest }],
    });
  });
});
