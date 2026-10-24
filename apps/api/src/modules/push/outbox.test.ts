// `pushOutbox.enqueue` (task P.4, ADR-0118, P-8) against Postgres in a container: a row in the
// project of the transaction only, with every recipient once; nothing on a rollback, without
// recipients or without a project context.
import { createAppDatabase, type Transaction } from "@sfa/db";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, USERS } from "../../../test/auth-fixture.ts";
import { pushEvents, query } from "../../../test/db.ts";
import { pushOutbox } from "./index.ts";

let h: Harness;
let db: ReturnType<typeof createAppDatabase>;
const ctx = { tenantId: IDS.tenant, projectId: IDS.project };
const W = USERS.fieldWorker.id;
const S = USERS.supervisor.id;
const TASK = "1a000000-0000-4000-8000-0000000000f1";

beforeAll(async () => {
  h = await harness();
  db = createAppDatabase({ connectionString: h.db.appUrl, max: 2 });
});

afterAll(async () => {
  await db?.close();
  await h?.close();
});

beforeEach(async () => {
  await query(h.db.ownerUrl, "DELETE FROM push_outbox");
});

const write = (fn: (tx: Transaction) => Promise<void>, c: object = ctx) => db.withContext(c, fn);

describe("pushOutbox.enqueue", () => {
  test("one row in the project of the context; recipients once, in lower case", async () => {
    await write((tx) =>
      pushOutbox.enqueue(tx, {
        kind: "task.assigned",
        taskId: TASK.toUpperCase(),
        userIds: [W.toUpperCase(), W, S],
      }),
    );
    await write((tx) => pushOutbox.enqueue(tx, { kind: "sync", userIds: [W] }), {
      tenantId: IDS.tenant,
      projectId: IDS.otherProject,
    });
    expect(await pushEvents(h.db.ownerUrl)).toEqual([
      {
        kind: "task.assigned",
        project_id: IDS.project,
        entity_id: TASK,
        recipients: [W, S].sort(),
      },
      { kind: "sync", project_id: IDS.otherProject, entity_id: null, recipients: [W] },
    ]);
  });

  test("nobody to tell — no row", async () => {
    await write((tx) => pushOutbox.enqueue(tx, { kind: "sync", userIds: [] }));
    expect(await pushEvents(h.db.ownerUrl)).toEqual([]);
  });

  test("a rolled back transaction leaves no row", async () => {
    await expect(
      write(async (tx) => {
        await pushOutbox.enqueue(tx, { kind: "sync", userIds: [W] });
        throw new Error("the write of the event failed");
      }),
    ).rejects.toThrow("the write of the event failed");
    expect(await pushEvents(h.db.ownerUrl)).toEqual([]);
  });

  test("without a project in the context RLS refuses the row", async () => {
    await expect(
      write((tx) => pushOutbox.enqueue(tx, { kind: "sync", userIds: [W] }), {
        tenantId: IDS.tenant,
      }),
    ).rejects.toThrow();
    expect(await pushEvents(h.db.ownerUrl)).toEqual([]);
  });
});
