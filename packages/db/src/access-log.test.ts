// Journal of Platform admin access (task 7.3, ADR-0085): who may write, read and clean it up.
import { randomUUID } from "node:crypto";
import { type SQL, sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { A, A2, ADMIN_USER, B, migratedDatabase, ownerQuery, rejectionCode } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";
import { createPlatformDatabase } from "./platform.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
const platform = createPlatformDatabase(db.platformUrl);
afterAll(() => Promise.all([app.close(), platform.close()]));

const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: ADMIN_USER };
/** Seeded row of tenant A older than 24 months. */
const OLD_ROW = "0a000000-0000-4000-8000-000000000151";

const append = (
  key: string,
  row: { tenantId: string; projectId: string | null },
  options: { onConflict?: boolean } = {},
): SQL =>
  sql`INSERT INTO platform_access_log
        (request_key, request_id, user_id, tenant_id, project_id, method, route)
      VALUES (${key}, 'req-1', ${ADMIN_USER}, ${row.tenantId}, ${row.projectId}, 'GET', '/x')
      ${options.onConflict ? sql`ON CONFLICT DO NOTHING` : sql``}`;

const rowsOf = async (key: string) =>
  ownerQuery<{ tenant_id: string; project_id: string | null; status: number | null }>(
    db.ownerUrl,
    `SELECT tenant_id, project_id, status FROM platform_access_log WHERE request_key = $1
      ORDER BY project_id NULLS FIRST`,
    [key],
  );

describe("sfa_app", () => {
  test("appends rows of its context, once per request, client and project", async () => {
    const key = randomUUID();
    await app.withContext(ctxA, async (tx) => {
      await tx.execute(append(key, { tenantId: A.tenant, projectId: A.project }));
      await tx.execute(
        append(key, { tenantId: A.tenant, projectId: A.project }, { onConflict: true }),
      );
    });
    await app.withContext({ tenantId: A.tenant }, (tx) =>
      tx.execute(append(key, { tenantId: A.tenant, projectId: null }, { onConflict: true })),
    );
    await app.withContext({ tenantId: A.tenant }, (tx) =>
      tx.execute(append(key, { tenantId: A.tenant, projectId: null }, { onConflict: true })),
    );
    expect(await rowsOf(key)).toEqual([
      { tenant_id: A.tenant, project_id: null, status: null },
      { tenant_id: A.tenant, project_id: A.project, status: null },
    ]);
  });

  test.each([
    ["another tenant", ctxA, { tenantId: B.tenant, projectId: B.project }],
    ["another project", ctxA, { tenantId: A.tenant, projectId: A2.project }],
    ["no project under a project context", ctxA, { tenantId: A.tenant, projectId: null }],
    [
      "a project under a tenant context",
      { tenantId: A.tenant },
      { tenantId: A.tenant, projectId: A.project },
    ],
    ["no context", {}, { tenantId: A.tenant, projectId: null }],
  ])("cannot append a row of %s", async (_, ctx, row) => {
    const insert = app.withContext(ctx, (tx) => tx.execute(append(randomUUID(), row)));
    expect(await rejectionCode(insert)).toBe("42501");
  });

  test.each([
    ["read", sql`SELECT 1 FROM platform_access_log`],
    ["change", sql`UPDATE platform_access_log SET status = 200`],
    [
      "choose the time",
      sql`INSERT INTO platform_access_log
            (at, request_key, request_id, user_id, tenant_id, project_id, method, route)
          VALUES ('2020-01-01', gen_random_uuid(), 'r', ${ADMIN_USER}, ${A.tenant}, ${A.project}, 'GET', '/x')`,
    ],
    ["delete", sql`DELETE FROM platform_access_log`],
  ])("cannot %s the journal", async (_, statement) => {
    expect(await rejectionCode(app.withContext(ctxA, (tx) => tx.execute(statement)))).toBe("42501");
  });
});

describe("sfa_platform", () => {
  test("reads the rows of every tenant", async () => {
    const tenants = await platform.transaction(async (tx) =>
      (
        await tx.execute<{ tenant_id: string }>(
          sql`SELECT DISTINCT tenant_id FROM platform_access_log ORDER BY 1`,
        )
      ).rows.map((r) => r.tenant_id),
    );
    expect(tenants).toEqual(expect.arrayContaining([A.tenant, B.tenant]));
  });

  test("sets the status of a response once", async () => {
    const key = randomUUID();
    await app.withContext(ctxA, (tx) =>
      tx.execute(append(key, { tenantId: A.tenant, projectId: A.project })),
    );
    const set = (status: number) =>
      platform.transaction(
        async (tx) =>
          (
            await tx.execute(
              sql`UPDATE platform_access_log SET status = ${status} WHERE request_key = ${key}`,
            )
          ).rowCount,
      );
    expect(await set(200)).toBe(1);
    expect(await set(500)).toBe(0);
    expect((await rowsOf(key))[0]?.status).toBe(200);
  });

  test.each([
    ["change who", sql`UPDATE platform_access_log SET user_id = ${A.user}`],
    ["change the route", sql`UPDATE platform_access_log SET route = '/y'`],
    ["append", append(randomUUID(), { tenantId: A.tenant, projectId: null })],
    ["truncate", sql`TRUNCATE platform_access_log`],
  ])("cannot %s", async (_, statement) => {
    expect(await rejectionCode(platform.transaction((tx) => tx.execute(statement)))).toBe("42501");
  });

  test("deletes only rows older than 24 months", async () => {
    const deleted = await platform.transaction(async (tx) =>
      (
        await tx.execute<{ id: string }>(sql`DELETE FROM platform_access_log RETURNING id`)
      ).rows.map((r) => r.id),
    );
    expect(deleted).toEqual([OLD_ROW]);
    const [left] = await ownerQuery<{ n: number }>(
      db.ownerUrl,
      "SELECT count(*)::int AS n FROM platform_access_log",
    );
    expect(left?.n).toBeGreaterThan(0);
  });
});
