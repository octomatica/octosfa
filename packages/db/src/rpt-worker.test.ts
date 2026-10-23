// What the mart worker gets from migration 0029 (task 5.2, ADR-0064): ids of projects with due
// events and of every project without a context, NOTIFY on rpt_outbox, and `listen` of the pool.
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, inject, test } from "vitest";
import { A, A2, B, migratedDatabase, ownerQuery, rejectionCode, withDatabase } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import { createPlatformDatabase } from "./platform.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 3 });
const platform = createPlatformDatabase(db.platformUrl);
afterAll(async () => {
  await app.close();
  await platform.close();
});

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const enqueue = (project: { tenant: string; project: string }, delay = "0 s") =>
  q(
    `INSERT INTO rpt_outbox (tenant_id, project_id, kind, available_at)
     VALUES ($1, $2, 'product_changed', now() + $3::interval)`,
    [project.tenant, project.project, delay],
  );
const noContext = <R extends Record<string, unknown>>(statement: ReturnType<typeof sql>) =>
  app.withContext({}, async (tx) => (await tx.execute<R>(statement)).rows);
const tick = () => new Promise((resolve) => setTimeout(resolve, 300));

beforeEach(async () => {
  await q("DELETE FROM rpt_outbox");
});

describe("rpt_outbox_pending_projects", () => {
  test("ids of projects with due events, oldest event first, without a context", async () => {
    await enqueue(B);
    await enqueue(A);
    await enqueue(B);
    await enqueue(A2, "1 hour"); // a retry later: not due
    const rows = await noContext(sql`SELECT * FROM rpt_outbox_pending_projects(10)`);
    expect(rows).toEqual([
      { tenant_id: B.tenant, project_id: B.project },
      { tenant_id: A.tenant, project_id: A.project },
    ]);
    expect(await noContext(sql`SELECT * FROM rpt_outbox_pending_projects(1)`)).toHaveLength(1);
    // The table itself stays hidden without a context.
    expect(await noContext(sql`SELECT id FROM rpt_outbox`)).toEqual([]);
  });

  test("only sfa_app may call it", async () => {
    const call = platform.transaction((tx) =>
      tx.execute(sql`SELECT * FROM rpt_outbox_pending_projects(10)`),
    );
    expect(await rejectionCode(call)).toBe("42501");
  });
});

describe("rpt_project_contexts", () => {
  test("every project with its tenant, or one", async () => {
    const all = await noContext<{ tenant_id: string; project_id: string }>(
      sql`SELECT * FROM rpt_project_contexts(NULL)`,
    );
    expect(all).toEqual(
      expect.arrayContaining([
        { tenant_id: A.tenant, project_id: A.project },
        { tenant_id: A2.tenant, project_id: A2.project },
        { tenant_id: B.tenant, project_id: B.project },
      ]),
    );
    expect(await noContext(sql`SELECT * FROM rpt_project_contexts(${B.project})`)).toEqual([
      { tenant_id: B.tenant, project_id: B.project },
    ]);
    expect(
      await noContext(
        sql`SELECT * FROM rpt_project_contexts('00000000-0000-4000-8000-000000000000')`,
      ),
    ).toEqual([]);
    const call = platform.transaction((tx) =>
      tx.execute(sql`SELECT * FROM rpt_project_contexts(NULL)`),
    );
    expect(await rejectionCode(call)).toBe("42501");
  });
});

describe("listen", () => {
  test("a committed event notifies, a rolled back one does not", async () => {
    let notified = 0;
    const listener = await app.listen("rpt_outbox", { onNotify: () => notified++ });
    try {
      const ctx = { tenantId: A.tenant, projectId: A.project };
      await app
        .withContext(ctx, async (tx) => {
          await tx.execute(sql`INSERT INTO rpt_outbox (tenant_id, project_id, kind)
            VALUES (sfa_current_tenant_id(), sfa_current_project_id(), 'product_changed')`);
          throw new Error("rollback");
        })
        .catch(() => undefined);
      await tick();
      expect(notified).toBe(0);
      // Two events in one statement: one notification.
      await app.withContext(ctx, (tx) =>
        tx.execute(sql`INSERT INTO rpt_outbox (tenant_id, project_id, kind)
          VALUES (sfa_current_tenant_id(), sfa_current_project_id(), 'product_changed'),
                 (sfa_current_tenant_id(), sfa_current_project_id(), 'outlet_changed')`),
      );
      await tick();
      expect(notified).toBe(1);
    } finally {
      await listener.close();
      await listener.close();
    }
    await enqueue(A);
    await tick();
    expect(notified).toBe(1);
  });

  test("the payload of a notification reaches the handler; none is an empty string", async () => {
    const payloads: string[] = [];
    const listener = await app.listen("chat_event", { onNotify: (p) => payloads.push(p) });
    try {
      const ctx = { tenantId: A.tenant, projectId: A.project };
      await app.withContext(ctx, (tx) =>
        tx.execute(sql`SELECT pg_notify('chat_event', '{"a":1}')`),
      );
      await app.withContext(ctx, (tx) => tx.execute(sql`NOTIFY chat_event`));
      await tick();
      expect(payloads).toEqual(['{"a":1}', ""]);
    } finally {
      await listener.close();
    }
  });

  test("a dropped connection is reported; a bad channel name is refused", async () => {
    const errors: Error[] = [];
    const listener = await app.listen("rpt_outbox", {
      onNotify: () => undefined,
      onError: (err) => errors.push(err),
    });
    const database = new URL(db.ownerUrl).pathname.slice(1);
    await ownerQuery(
      withDatabase(inject("pgUrl"), database),
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE usename = 'sfa_app' AND datname = current_database() AND query LIKE 'LISTEN%'`,
    );
    await tick();
    expect(errors).toHaveLength(1);
    await listener.close();
    await expect(
      app.listen("rpt_outbox; drop table x", { onNotify: () => undefined }),
    ).rejects.toThrow("bad channel name");
    await expect(app.ping()).resolves.toBeUndefined();
  });
});
