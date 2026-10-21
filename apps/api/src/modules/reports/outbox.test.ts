// `reportsOutbox.enqueue` (task 5.1, ADR-0062 п. 7–8): the event lives and dies with the writer's
// transaction and takes its project from the context. The writers' own tests check that each of
// them enqueues its event.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { IDS } from "../../../test/auth-fixture.ts";
import { martEvents, migratedDatabase, query, type TestDatabase } from "../../../test/db.ts";
import { reportsOutbox } from "./index.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;

beforeAll(async () => {
  db = await migratedDatabase();
  app = createAppDatabase(db.appUrl);
  await query(db.ownerUrl, `INSERT INTO tenant (id, name) VALUES ($1, 'Outbox')`, [IDS.tenant]);
  await query(
    db.ownerUrl,
    `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, 'Outbox', 'Europe/Warsaw')`,
    [IDS.project, IDS.tenant],
  );
});

afterAll(async () => {
  await app?.close();
});

const ctx = { tenantId: IDS.tenant, projectId: IDS.project };
const B = "0b000000-0000-4000-8000-0000000000b1";

describe("reportsOutbox.enqueue", () => {
  test("is written with the tenant and project of the context, ids sorted and unique", async () => {
    await app.withContext(ctx, (tx) =>
      reportsOutbox.enqueue(tx, { kind: "task_changed", taskIds: [B, IDS.project, B] }),
    );
    expect(await martEvents(db.ownerUrl, { mentions: B })).toEqual([
      {
        kind: "task_changed",
        project_id: IDS.project,
        payload: { task_ids: [IDS.project, B].sort() },
      },
    ]);
  });

  test("rolls back with the writer's transaction", async () => {
    const failed = app.withContext(ctx, async (tx) => {
      await reportsOutbox.enqueue(tx, {
        kind: "visit_accepted",
        visitId: "0b000000-0000-4000-8000-0000000000b2",
        localDate: "2026-10-17",
      });
      throw new Error("the writer failed");
    });
    await expect(failed).rejects.toThrow("the writer failed");
    expect(
      await martEvents(db.ownerUrl, { mentions: "0b000000-0000-4000-8000-0000000000b2" }),
    ).toEqual([]);
  });

  test("nothing to tell — nothing written; no ids — every outlet of the project", async () => {
    const before = (await martEvents(db.ownerUrl)).length;
    await app.withContext(ctx, async (tx) => {
      await reportsOutbox.enqueue(tx, { kind: "plan_changed", dates: [] });
      await reportsOutbox.enqueue(tx, { kind: "member_changed", userIds: [] });
      await reportsOutbox.enqueue(tx, { kind: "task_changed", taskIds: [] });
      await reportsOutbox.enqueue(tx, { kind: "outlet_changed", outletIds: [] });
    });
    expect(await martEvents(db.ownerUrl)).toHaveLength(before);
    await app.withContext(ctx, async (tx) => {
      await reportsOutbox.enqueue(tx, { kind: "outlet_changed" });
      await reportsOutbox.enqueue(tx, { kind: "product_changed" });
      await reportsOutbox.enqueue(tx, {
        kind: "plan_changed",
        dates: ["2026-10-18", "2026-10-17", "2026-10-18"],
      });
      await reportsOutbox.enqueue(tx, {
        kind: "photo_completed",
        photoId: B,
        localDate: "2026-10-17",
      });
    });
    expect((await martEvents(db.ownerUrl)).slice(before)).toEqual([
      { kind: "outlet_changed", project_id: IDS.project, payload: {} },
      { kind: "product_changed", project_id: IDS.project, payload: {} },
      {
        kind: "plan_changed",
        project_id: IDS.project,
        payload: { dates: ["2026-10-17", "2026-10-18"] },
      },
      {
        kind: "photo_completed",
        project_id: IDS.project,
        payload: { photo_id: B, local_date: "2026-10-17" },
      },
    ]);
  });

  test("without a project in the context the writer fails instead of writing elsewhere", async () => {
    const write = app.withContext({ tenantId: IDS.tenant }, (tx) =>
      reportsOutbox.enqueue(tx, { kind: "product_changed" }),
    );
    await expect(write).rejects.toThrow();
  });
});
