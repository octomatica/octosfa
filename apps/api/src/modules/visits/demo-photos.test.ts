// Old photos of the demo (task 7.16, S7-3) against a migrated Postgres: the photos that go first get
// the new term and an upload one retention term before it; the others, a deleted photo and another
// project are not touched; the reminder of the project then shows the new day.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, PHOTO, seedVisits, VISIT } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { projectSettings } from "../projects/index.ts";
import { expireDemoPhotos } from "./index.ts";

const P = IDS.project;
const DELETED = "0f000000-0000-4000-8000-000000000716";

async function seed(db: TestDatabase): Promise<void> {
  await seedVisits(db);
  const upload = (id: string, project: string, uploaded: string, expires: string) =>
    query(
      db.ownerUrl,
      `UPDATE photo SET upload_status = 'uploaded', size_bytes = 10, sha256 = $3,
                        uploaded_at = $4, expires_at = $5
        WHERE id = $1 AND project_id = $2`,
      [id, project, "c".repeat(64), uploaded, expires],
    );
  // Project A keeps photos 6 months (visits-fixture).
  await upload(PHOTO.first, P, "2026-09-01T10:00:00Z", "2027-03-01T10:00:00Z");
  await upload(PHOTO.shared, P, "2026-10-01T10:00:00Z", "2027-04-01T10:00:00Z");
  await upload(PHOTO.onlyB, B.project, "2026-05-01T10:00:00Z", "2026-11-01T10:00:00Z");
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
}

let h: Harness;
let appDb: ReturnType<typeof createAppDatabase>;

beforeAll(async () => {
  // The API clock: 2026-10-15T08:00:00Z.
  h = await harness(undefined, { seed });
  appDb = createAppDatabase(h.db.appUrl);
});

afterAll(async () => {
  await appDb?.close();
  await h?.close();
});

const dates = async (project: string) =>
  Object.fromEntries(
    (
      await query<{ id: string; uploaded_at: Date; expires_at: Date }>(
        h.db.ownerUrl,
        "SELECT id, uploaded_at, expires_at FROM photo WHERE project_id = $1 AND uploaded_at IS NOT NULL",
        [project],
      )
    ).map((r) => [r.id, [r.uploaded_at.toISOString(), r.expires_at.toISOString()]]),
  );

describe("old photos of the demo", () => {
  test("the photo that goes first expires in 10 days, uploaded 6 months before it", async () => {
    const others = await dates(B.project);
    const moved = await expireDemoPhotos(
      appDb,
      projectSettings,
      { tenantId: IDS.tenant, projectId: P },
      { count: 1, days: 10, now: h.now() },
    );
    expect(moved).toEqual({ photos: 1, expiresAt: new Date("2026-10-25T08:00:00Z") });
    expect(await dates(P)).toEqual({
      [PHOTO.first]: ["2026-04-25T08:00:00.000Z", "2026-10-25T08:00:00.000Z"],
      [PHOTO.shared]: ["2026-10-01T10:00:00.000Z", "2027-04-01T10:00:00.000Z"],
      [DELETED]: ["2026-01-01T10:00:00.000Z", "2026-07-01T10:00:00.000Z"],
    });
    expect(await dates(B.project)).toEqual(others);

    // The reminder of the project counts from the new term: the first deletion in 10 days.
    const login = await h.app.inject({
      method: "POST",
      url: `${SURFACES.admin.prefix}/auth/login`,
      payload: { email: USERS.projectAdmin.email, password: PASSWORD },
    });
    const res = await h.app.inject({
      method: "GET",
      url: `${SURFACES.admin.prefix}/projects/${P}/photo-retention`,
      headers: { authorization: `Bearer ${login.json().access_token}` },
    });
    expect(res.json()).toMatchObject({ next_deletion: { date: "2026-10-25", count: 1 } });
  });

  test("due now: every photo not deleted, never more than asked", async () => {
    const moved = await expireDemoPhotos(
      appDb,
      projectSettings,
      { tenantId: IDS.tenant, projectId: P },
      { count: 50, days: 0, now: h.now() },
    );
    expect(moved.photos).toBe(2);
    const after = await dates(P);
    expect(after[PHOTO.first]?.[1]).toBe("2026-10-15T08:00:00.000Z");
    expect(after[PHOTO.shared]?.[1]).toBe("2026-10-15T08:00:00.000Z");
    expect(after[DELETED]).toEqual(["2026-01-01T10:00:00.000Z", "2026-07-01T10:00:00.000Z"]);
  });
});
