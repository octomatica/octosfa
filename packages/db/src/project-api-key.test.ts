// API keys of projects (task O.5, ADR-0133 п. 1, 2, 5): one live key per project, the lookup by
// hash without a context, and the rows of connector requests in the access log.
import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { A, A2, ADMIN_USER, B, migratedDatabase, ownerQuery, rejectionCode } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import { createPlatformDatabase } from "./platform.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
const platform = createPlatformDatabase(db.platformUrl);
afterAll(() => Promise.all([app.close(), platform.close()]));

const hashOf = (key: string) => createHash("sha256").update(key).digest();
/** Seeded keys (gate/seed.sql). */
const SEEDED = {
  a: "0a000000-0000-4000-8000-000000000301",
  a2: "0a000000-0000-4000-8000-000000000312",
  b: "0b000000-0000-4000-8000-000000000301",
};

const lookup = (key: string) =>
  app.withContext(
    {},
    async (tx) =>
      (
        await tx.execute<{ id: string; tenant_id: string; project_id: string }>(
          sql`SELECT * FROM project_api_key_lookup(${hashOf(key)})`,
        )
      ).rows,
  );

describe("project_api_key_lookup", () => {
  test("finds the live key of any project by its hash, without a context", async () => {
    expect(await lookup("sfa_gate-key-A")).toEqual([
      { id: SEEDED.a, tenant_id: A.tenant, project_id: A.project },
    ]);
    expect(await lookup("sfa_gate-key-B")).toEqual([
      { id: SEEDED.b, tenant_id: B.tenant, project_id: B.project },
    ]);
    expect(await lookup("sfa_gate-key-A2")).toEqual([
      { id: SEEDED.a2, tenant_id: A2.tenant, project_id: A2.project },
    ]);
  });

  test("a revoked or unknown key finds nothing", async () => {
    expect(await lookup("sfa_gate-key-A2-old")).toEqual([]);
    expect(await lookup("sfa_unknown")).toEqual([]);
  });

  test("only sfa_app may call it", async () => {
    const call = platform.transaction((tx) =>
      tx.execute(sql`SELECT * FROM project_api_key_lookup(${hashOf("sfa_gate-key-A")})`),
    );
    expect(await rejectionCode(call)).toBe("42501");
  });

  test("without a context the table itself shows nothing", async () => {
    const rows = await app.withContext({}, (tx) => tx.execute(sql`SELECT id FROM project_api_key`));
    expect(rows.rows).toEqual([]);
  });
});

describe("project_api_key", () => {
  const ctx = { tenantId: A.tenant, projectId: A.project };
  const insert = (key: string) =>
    sql`INSERT INTO project_api_key (tenant_id, project_id, key_hash, prefix, created_by)
        VALUES (${A.tenant}, ${A.project}, ${hashOf(key)}, 'sfa_test', ${ADMIN_USER})`;

  test("at most one live key per project; a revoked one makes room", async () => {
    expect(await rejectionCode(app.withContext(ctx, (tx) => tx.execute(insert("k1"))))).toBe(
      "23505",
    );
    await app.withContext(ctx, async (tx) => {
      await tx.execute(sql`UPDATE project_api_key SET revoked_at = now() WHERE revoked_at IS NULL`);
      await tx.execute(insert("k1"));
    });
    const live = await ownerQuery<{ n: number }>(
      db.ownerUrl,
      "SELECT count(*)::int AS n FROM project_api_key WHERE project_id = $1 AND revoked_at IS NULL",
      [A.project],
    );
    expect(live).toEqual([{ n: 1 }]);
  });

  test("the same hash cannot be stored twice, even in another project", async () => {
    const other = app.withContext({ tenantId: B.tenant, projectId: B.project }, (tx) =>
      tx.execute(sql`INSERT INTO project_api_key (tenant_id, project_id, key_hash, prefix, created_by)
                     VALUES (${B.tenant}, ${B.project}, ${hashOf("sfa_gate-key-A")}, 'sfa_x', ${B.user})`),
    );
    expect(await rejectionCode(other)).toBe("23505");
  });

  test("the hash is 32 bytes; the key, its prefix and its project never change", async () => {
    const short = app.withContext(ctx, (tx) =>
      tx.execute(sql`INSERT INTO project_api_key (tenant_id, project_id, key_hash, prefix, created_by)
                     VALUES (${A.tenant}, ${A.project}, '\\x00', 'sfa_x', ${ADMIN_USER})`),
    );
    expect(await rejectionCode(short)).toBe("23514");
    for (const change of [
      sql`UPDATE project_api_key SET prefix = 'sfa_other'`,
      sql`UPDATE project_api_key SET key_hash = ${hashOf("x")}`,
      sql`DELETE FROM project_api_key`,
    ]) {
      expect(await rejectionCode(app.withContext(ctx, (tx) => tx.execute(change)))).toBe("42501");
    }
  });
});

describe("platform_access_log of a connector", () => {
  const ctx = { tenantId: A.tenant, projectId: A.project };
  const append = (actor: { user?: string; key?: string; prefix?: string }) =>
    sql`INSERT INTO platform_access_log
          (request_key, request_id, user_id, api_key_id, api_key_prefix, tenant_id, project_id,
           method, route)
        VALUES (${randomUUID()}, 'req', ${actor.user ?? null}, ${actor.key ?? null},
                ${actor.prefix ?? null}, ${A.tenant}, ${A.project}, 'POST', '/x')`;

  test("sfa_app appends the row of a key of its context", async () => {
    await app.withContext(ctx, (tx) => tx.execute(append({ key: SEEDED.a, prefix: "sfa_gateA" })));
    const rows = await ownerQuery<{ n: number }>(
      db.ownerUrl,
      "SELECT count(*)::int AS n FROM platform_access_log WHERE api_key_id = $1 AND user_id IS NULL",
      [SEEDED.a],
    );
    expect(rows[0]?.n).toBeGreaterThanOrEqual(2);
  });

  test.each([
    ["neither a user nor a key", {}],
    ["both a user and a key", { user: ADMIN_USER, key: SEEDED.a, prefix: "sfa_gateA" }],
    ["a key without its prefix", { key: SEEDED.a }],
    ["a prefix without a key", { user: ADMIN_USER, prefix: "sfa_gateA" }],
  ])("a row with %s is refused", async (_, actor) => {
    expect(await rejectionCode(app.withContext(ctx, (tx) => tx.execute(append(actor))))).toBe(
      "23514",
    );
  });
});
