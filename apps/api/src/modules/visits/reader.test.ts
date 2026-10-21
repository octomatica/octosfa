// Reading visits for the admin app (public service of `visits`, task 1.11) against Postgres:
// filters, pagination, answers and photos, and RLS between projects (S1-11).
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { B, OUTLET, PHOTO, seedVisits, storageKey, VISIT } from "../../../test/visits-fixture.ts";
import type { ProjectContext } from "./index.ts";

let h: Harness;

beforeAll(async () => {
  h = await harness(undefined, { seed: seedVisits });
});

afterAll(async () => {
  await h?.close();
});

const A: ProjectContext = { tenantId: IDS.tenant, projectId: IDS.project };
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("list", () => {
  test("visits of the project, newest local date first, then by start and id", async () => {
    const rows = await h.visits.reader.list(A, { limit: 10 });
    expect(rows.map((r) => r.localDate)).toEqual(["2026-10-16", "2026-10-15", "2026-10-15"]);
    expect(rows[0]?.id).toBe(VISIT.workerNextDay);
    // Same date and start: the larger id first.
    expect(ids(rows.slice(1))).toEqual([VISIT.supervisor, VISIT.worker]);
    expect(rows[0]).toMatchObject({
      userId: USERS.fieldWorker.id,
      configVersion: 1,
      status: "completed",
      startedLatitude: 52.23,
      startedLongitude: 21.01,
      finishedLatitude: null,
      revision: 1,
    });
    expect(rows[0]?.startedAt).toEqual(new Date("2026-10-16T09:00:00Z"));
  });

  test("filters by local date range and by user", async () => {
    expect(ids(await h.visits.reader.list(A, { from: "2026-10-16", limit: 10 }))).toEqual([
      VISIT.workerNextDay,
    ]);
    expect(ids(await h.visits.reader.list(A, { to: "2026-10-15", limit: 10 }))).toEqual([
      VISIT.supervisor,
      VISIT.worker,
    ]);
    expect(ids(await h.visits.reader.list(A, { userId: USERS.supervisor.id, limit: 10 }))).toEqual([
      VISIT.supervisor,
    ]);
    expect(
      await h.visits.reader.list(A, { from: "2026-10-17", to: "2026-10-18", limit: 10 }),
    ).toEqual([]);
  });

  test("pages continue after the cursor without gaps or repeats", async () => {
    const seen: string[] = [];
    let after: { localDate: string; startedAt: Date; id: string } | undefined;
    for (;;) {
      const page = await h.visits.reader.list(A, { limit: 1, after });
      if (page.length === 0) break;
      const [last] = page;
      if (!last) break;
      seen.push(last.id);
      after = { localDate: last.localDate, startedAt: last.startedAt, id: last.id };
    }
    expect(seen).toEqual([VISIT.workerNextDay, VISIT.supervisor, VISIT.worker]);
  });
});

describe("get", () => {
  test("a visit with its answers and photos", async () => {
    const visit = await h.visits.reader.get(A, VISIT.worker);
    expect(visit?.answers).toEqual(
      expect.arrayContaining([
        { questionKey: "planogram_ok", productId: null, value: true },
        { questionKey: "shelf_photo_before", productId: null, value: [PHOTO.first] },
      ]),
    );
    expect(visit?.answers).toHaveLength(2);
    expect(visit?.context).toBeNull();
    expect(visit?.photos.map((p) => [p.id, p.questionKey, p.uploadStatus])).toEqual([
      [PHOTO.first, "shelf_photo_before", "pending"],
      [PHOTO.shared, "shelf_photo_after", "pending"],
    ]);
  });

  test("task results (slice 4, ADR-0050 п. 4) are not among the answers and photos yet", async () => {
    const task = "0e000000-0000-4000-8000-0000000000a1";
    const taskPhoto = "0f000000-0000-4000-8000-0000000000a1";
    await query(
      h.db.ownerUrl,
      `INSERT INTO visit_task (id, tenant_id, project_id, author_id, assignee_id, outlet_id,
         due_date, description)
       VALUES ($1, $2, $3, $4, $5, $6, '2026-10-15', 'Check the stand')`,
      [task, IDS.tenant, IDS.project, USERS.supervisor.id, USERS.fieldWorker.id, OUTLET.a],
    );
    await query(
      h.db.ownerUrl,
      `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, task_id, value)
       VALUES ($1, $2, $3, '2026-10-15', $4, '{"done": true, "comment": null}')`,
      [IDS.tenant, IDS.project, VISIT.worker, task],
    );
    await query(
      h.db.ownerUrl,
      `INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, task_id, storage_key,
         taken_at, source)
       VALUES ($1, $2, $3, $4, '2026-10-15', $5, $6, '2026-10-15 09:30+00', 'camera')`,
      [
        taskPhoto,
        IDS.tenant,
        IDS.project,
        VISIT.worker,
        task,
        storageKey(IDS.project, "2026-10-15", VISIT.worker, taskPhoto),
      ],
    );
    const visit = await h.visits.reader.get(A, VISIT.worker);
    expect(visit?.answers.map((a) => a.questionKey).sort()).toEqual([
      "planogram_ok",
      "shelf_photo_before",
    ]);
    expect(visit?.photos.map((p) => p.id)).toEqual([PHOTO.first, PHOTO.shared]);
  });

  test("an unknown visit: undefined", async () => {
    expect(await h.visits.reader.get(A, "0e000000-0000-4000-8000-0000000000ff")).toBeUndefined();
  });
});

describe("S1-11: RLS between projects", () => {
  test("another project of the same tenant sees none of project A's visits", async () => {
    const other = { tenantId: IDS.tenant, projectId: IDS.otherProject };
    expect(await h.visits.reader.list(other, { limit: 10 })).toEqual([]);
    expect(await h.visits.reader.get(other, VISIT.worker)).toBeUndefined();
  });

  test("tenant B sees only its own visit; a wrong tenant for a project sees nothing", async () => {
    const b = { tenantId: B.tenant, projectId: B.project };
    expect(ids(await h.visits.reader.list(b, { limit: 10 }))).toEqual([VISIT.b]);
    expect(await h.visits.reader.get(b, VISIT.worker)).toBeUndefined();
    const mixed = { tenantId: B.tenant, projectId: IDS.project };
    expect(await h.visits.reader.list(mixed, { limit: 10 })).toEqual([]);
  });
});
