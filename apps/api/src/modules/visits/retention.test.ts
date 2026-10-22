// Photo retention of a project (task 7.4, S7-3, В3, ADR-0086) against a migrated Postgres: the term
// with its next deletion, who may see and change it, a longer term moves every photo, a shorter one
// deletes nothing before 14 days, deleted photos stay deleted and another project is not touched.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, OUTLET, PHOTO, seedVisits, VISIT } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;
const TASK = "0a000000-0000-4000-8000-000000000074";
/** A photo of the worker's visit deleted by retention already. */
const DELETED = "0f000000-0000-4000-8000-000000000074";

async function seed(db: TestDatabase): Promise<void> {
  await seedVisits(db);
  const upload = (id: string, date: string, uploaded: string, expires: string) =>
    query(
      db.ownerUrl,
      `UPDATE photo SET upload_status = 'uploaded', size_bytes = 10, sha256 = $3,
                        uploaded_at = $4, expires_at = $5
        WHERE id = $1 AND local_date = $2`,
      [id, date, "c".repeat(64), uploaded, expires],
    );
  // Project A keeps photos 6 months (visits-fixture).
  await upload(PHOTO.first, "2026-10-15", "2026-05-01T10:00:00Z", "2026-11-01T10:00:00Z");
  await upload(PHOTO.shared, "2026-10-15", "2026-08-01T10:00:00Z", "2027-02-01T10:00:00Z");
  await upload(PHOTO.onlyB, "2026-10-16", "2026-05-01T10:00:00Z", "2026-11-01T10:00:00Z");
  await query(
    db.ownerUrl,
    `INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, question_key, storage_key,
                        taken_at, source, upload_status, size_bytes, sha256, uploaded_at,
                        expires_at, deleted_at)
     VALUES ($1, $2, $3, $4, '2026-10-15', 'shelf_photo_before', 'k/deleted.jpg',
             '2026-10-15T09:05:00Z', 'camera', 'uploaded', 10, $5, '2026-01-01T10:00:00Z',
             '2026-07-01T10:00:00Z', '2026-07-01T11:00:00Z')`,
    [DELETED, IDS.tenant, P, VISIT.worker, "d".repeat(64)],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit_task (id, tenant_id, project_id, author_id, assignee_id, outlet_id, due_date,
                             description, example_photo_id, example_photo_storage_key,
                             example_photo_size_bytes, example_photo_sha256,
                             example_photo_uploaded_at, example_photo_expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, '2026-10-20', 'Check', $1, 'k/example.jpg', 10, $7,
             '2026-05-01T10:00:00Z', '2026-11-01T10:00:00Z')`,
    [TASK, IDS.tenant, P, USERS.projectAdmin.id, USERS.fieldWorker.id, OUTLET.a, "e".repeat(64)],
  );
}

let h: Harness;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  // The API clock: 2026-10-15T08:00:00Z, so «14 days from now» is 2026-10-29T08:00:00Z.
  h = await harness(undefined, { seed });
  for (const [key, user] of Object.entries(USERS)) {
    if (!["projectAdmin", "platformAdmin", "observer", "supervisor"].includes(key)) continue;
    const res = await h.app.inject({
      method: "POST",
      url: `${API}/auth/login`,
      payload: { email: user.email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    tokens[key] = res.json().access_token;
  }
});

afterAll(async () => {
  await h?.close();
});

const call = (method: "GET" | "PUT", path: string, as = "projectAdmin", payload?: object) =>
  h.app.inject({
    method,
    url: `${API}/projects/${P}${path}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
    ...(payload ? { payload } : {}),
  });

const terms = async () =>
  Object.fromEntries(
    (
      await query<{ id: string; expires_at: Date }>(
        h.db.ownerUrl,
        `SELECT id, expires_at FROM photo WHERE id = ANY($1::uuid[]) AND project_id = $2`,
        [[PHOTO.first, PHOTO.shared, DELETED], P],
      )
    ).map((r) => [r.id, r.expires_at.toISOString()]),
  );
const exampleTerm = async () =>
  (
    await query<{ t: Date }>(
      h.db.ownerUrl,
      "SELECT example_photo_expires_at AS t FROM visit_task WHERE id = $1",
      [TASK],
    )
  )[0]?.t.toISOString();
const termB = async () =>
  (
    await query<{ t: Date }>(h.db.ownerUrl, "SELECT expires_at AS t FROM photo WHERE id = $1", [
      PHOTO.onlyB,
    ])
  )[0]?.t.toISOString();

describe("who sees the retention", () => {
  test("the Project admin and Platform admin; the observer and the supervisor do not (В3)", async () => {
    for (const as of ["projectAdmin", "platformAdmin"]) {
      expect((await call("GET", "/photo-retention", as)).statusCode).toBe(200);
    }
    for (const as of ["observer", "supervisor"]) {
      expect((await call("GET", "/photo-retention", as)).statusCode).toBe(403);
      expect((await call("PUT", "/photo-retention", as, { months: 12 })).statusCode).toBe(403);
      expect((await call("GET", "/photo-retention/preview?months=3", as)).statusCode).toBe(403);
    }
    const other = await h.app.inject({
      method: "GET",
      url: `${API}/projects/${B.project}/photo-retention`,
      headers: { authorization: `Bearer ${tokens.projectAdmin}` },
    });
    expect(other.statusCode).toBe(404);
  });

  test("a term outside 1–120 months is refused", async () => {
    for (const months of [0, 121, 1.5]) {
      expect((await call("PUT", "/photo-retention", "projectAdmin", { months })).statusCode).toBe(
        400,
      );
    }
    expect((await call("GET", "/photo-retention/preview?months=0")).statusCode).toBe(400);
  });
});

describe("the retention of a project", () => {
  test("the term, whether deletion started and the next day of deletion", async () => {
    const res = await call("GET", "/photo-retention");
    expect(res.json()).toEqual({
      months: 6,
      // DELETED is gone already: the reminder before the first deletion is over.
      deletion_started: true,
      // 2026-11-01T10:00Z is 11:00 in Warsaw.
      next_deletion: { date: "2026-11-01", count: 1 },
    });
  });

  test("a shorter term is previewed, then deletes nothing earlier than 14 days from now", async () => {
    const before = await terms();
    const preview = await call("GET", "/photo-retention/preview?months=3");
    expect(preview.json()).toEqual({
      months: 3,
      shorter: true,
      // PHOTO.first would be due on 2026-08-01: it goes 14 days from now instead.
      soon: { date: "2026-10-29", count: 1 },
      next_deletion: { date: "2026-10-29", count: 1 },
    });
    expect(await terms()).toEqual(before);

    const res = await call("PUT", "/photo-retention", "projectAdmin", { months: 3 });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      months: 3,
      deletion_started: true,
      next_deletion: { date: "2026-10-29", count: 1 },
    });
    expect(await terms()).toEqual({
      [PHOTO.first]: "2026-10-29T08:00:00.000Z",
      // Uploaded 2026-08-01: three months later is past the 14 days.
      [PHOTO.shared]: "2026-11-01T10:00:00.000Z",
      // A deleted photo keeps its term.
      [DELETED]: "2026-07-01T10:00:00.000Z",
    });
    expect(await exampleTerm()).toBe("2026-10-29T08:00:00.000Z");
    expect(await termB()).toBe("2026-11-01T10:00:00.000Z");
  });

  test("a longer term moves every photo not deleted from its upload", async () => {
    const preview = await call("GET", "/photo-retention/preview?months=24");
    expect(preview.json()).toEqual({
      months: 24,
      shorter: false,
      soon: null,
      next_deletion: { date: "2028-05-01", count: 1 },
    });
    const res = await call("PUT", "/photo-retention", "platformAdmin", { months: 24 });
    expect(res.json()).toMatchObject({
      months: 24,
      next_deletion: { date: "2028-05-01", count: 1 },
    });
    expect(await terms()).toEqual({
      [PHOTO.first]: "2028-05-01T10:00:00.000Z",
      [PHOTO.shared]: "2028-08-01T10:00:00.000Z",
      [DELETED]: "2026-07-01T10:00:00.000Z",
    });
    expect(await exampleTerm()).toBe("2028-05-01T10:00:00.000Z");
    expect(await termB()).toBe("2026-11-01T10:00:00.000Z");
    const [project] = await query(
      h.db.ownerUrl,
      "SELECT photo_retention_months FROM project WHERE id = $1",
      [P],
    );
    expect(project?.photo_retention_months).toBe(24);
  });

  test("the same term again changes nothing", async () => {
    const before = await terms();
    expect((await call("PUT", "/photo-retention", "projectAdmin", { months: 24 })).statusCode).toBe(
      200,
    );
    expect(await terms()).toEqual(before);
  });

  test("a shorter term keeps a term already closer than 14 days; one past due counts as today", async () => {
    await query(h.db.ownerUrl, "UPDATE photo SET expires_at = $2 WHERE id = $1", [
      PHOTO.shared,
      "2026-10-20T10:00:00Z",
    ]);
    const preview = await call("GET", "/photo-retention/preview?months=1");
    expect(preview.json()).toEqual({
      months: 1,
      shorter: true,
      // Only PHOTO.first is brought forward; PHOTO.shared was due sooner anyway.
      soon: { date: "2026-10-29", count: 1 },
      next_deletion: { date: "2026-10-20", count: 1 },
    });
    expect((await call("PUT", "/photo-retention", "projectAdmin", { months: 1 })).statusCode).toBe(
      200,
    );
    expect(await terms()).toMatchObject({
      [PHOTO.first]: "2026-10-29T08:00:00.000Z",
      [PHOTO.shared]: "2026-10-20T10:00:00.000Z",
    });
    expect(await termB()).toBe("2026-11-01T10:00:00.000Z");

    // Past due, not deleted yet (the worker has not run): the next deletion is today, not the past.
    await query(h.db.ownerUrl, "UPDATE photo SET expires_at = $2 WHERE id = $1", [
      PHOTO.shared,
      "2026-10-10T10:00:00Z",
    ]);
    expect((await call("GET", "/photo-retention")).json().next_deletion).toEqual({
      date: "2026-10-15",
      count: 1,
    });
  });
});

test("a deleted photo in the visit card: no link, when it was deleted", async () => {
  const res = await call("GET", `/visits/${VISIT.worker}`);
  expect(res.statusCode, res.body).toBe(200);
  const photos = new Map(
    (res.json().photos as { id: string }[]).map((p) => [p.id, p as Record<string, unknown>]),
  );
  expect(photos.get(DELETED)).toMatchObject({
    url: null,
    deleted_at: "2026-07-01T11:00:00.000Z",
  });
  expect(photos.get(PHOTO.first)).toMatchObject({ deleted_at: null });
});

test("a project without uploaded photos has no next deletion", async () => {
  await query(
    h.db.ownerUrl,
    "UPDATE photo SET deleted_at = now() WHERE project_id = $1 AND upload_status = 'uploaded'",
    [P],
  );
  expect((await call("GET", "/photo-retention")).json()).toEqual({
    months: 1,
    deletion_started: true,
    next_deletion: null,
  });
});
