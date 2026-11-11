// Tenant isolation as a CI gate (RFC-3 gate 5): S0-D2, S0-D3, S0-D4 and the SQL part of S0-2.
// Table-driven over the live schema: a new table without RLS, without a tenant key or without
// rows in gate/seed.sql fails here.
import { type SQL, sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import {
  A,
  A2,
  ADMIN_USER,
  B,
  migratedDatabase,
  ownerQuery,
  partitions,
  publicTables,
  quoteTable,
  rejectionCode,
  SUPERVISOR_A,
} from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";
import type { Transaction } from "./pool.ts";

/** Tables without a tenant: each must have its own visibility test below. */
const GLOBAL_TABLES = [
  "user",
  "device",
  "auth_session",
  "refresh_token",
  "db_key_copy",
  "app_release",
];
/**
 * Global tables used only through sfa_platform — by the `auth` module, and `app_release` by
 * `releases` (ADR-0069 п. 4): invisible to sfa_app.
 */
const AUTH_TABLES = ["device", "auth_session", "refresh_token", "db_key_copy", "app_release"];
/**
 * Tables filtered by tenant only (ADR-0001 «Уровни контекста», ADR-0008). Every other table with
 * a tenant must have `project_id` and hide rows of other projects of the same tenant.
 */
const TENANT_LEVEL_TABLES = ["tenant", "project", "project_membership"];
/**
 * Journals over all tenants (ADR-0085): sfa_app only appends rows of its own context and reads
 * nothing; tested in access-log.test.ts.
 */
const JOURNAL_TABLES = ["platform_access_log"];

const db = await migratedDatabase();
// One connection: proves that a context does not survive its transaction on a pooled connection.
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
afterAll(() => app.close());

const tables = await publicTables(db.ownerUrl);
const tenantTables = tables.flatMap((t) =>
  t.tenantKey && !JOURNAL_TABLES.includes(t.name) ? [{ ...t, key: t.tenantKey }] : [],
);

const insertableColumns = async (name: string) =>
  (
    await ownerQuery<{ c: string }>(
      db.ownerUrl,
      `SELECT column_name AS c FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = $2 AND is_generated = 'NEVER'
          AND identity_generation IS DISTINCT FROM 'ALWAYS'
        ORDER BY ordinal_position`,
      name.includes(".") ? name.split(".") : ["public", name],
    )
  ).map((r) => r.c);
const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: A.user };
const count = async (tx: Transaction, query: SQL) =>
  (await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM (${query}) q`)).rows[0]?.n;

test("every table is tenant-scoped or listed as global", () => {
  const unclassified = tables.filter((t) => !t.tenantKey && !GLOBAL_TABLES.includes(t.name));
  expect(tables.filter((t) => JOURNAL_TABLES.includes(t.name)).map((t) => t.name)).toEqual(
    JOURNAL_TABLES,
  );
  expect(unclassified.map((t) => t.name)).toEqual([]);
  expect(tables.filter((t) => !t.rls || !t.force).map((t) => t.name)).toEqual([]);
});

test("every tenant-scoped table is tenant-level (listed) or project-level (has project_id)", () => {
  const unclassified = tenantTables.filter(
    (t) => !TENANT_LEVEL_TABLES.includes(t.name) && !t.hasProjectId,
  );
  expect(unclassified.map((t) => t.name)).toEqual([]);
});

const projectTables = tenantTables.filter((t) => !TENANT_LEVEL_TABLES.includes(t.name));

test("slice 1 tables are project-level", () => {
  expect(projectTables.map((t) => t.name)).toEqual(
    expect.arrayContaining([
      "answer",
      "assignment",
      "config_version",
      "outlet",
      "outlet_attribute",
      "photo",
      "visit",
    ]),
  );
});

test("slice 2 tables are project-level", () => {
  expect(projectTables.map((t) => t.name)).toEqual(
    expect.arrayContaining([
      "config_draft",
      "outlet_assortment",
      "product",
      "product_attribute",
      "product_list",
      "product_list_item",
      "product_list_rule",
    ]),
  );
});

// S3-12 (SQL part): plans and cancellation reasons of another project are invisible.
test("slice 3 tables are project-level", () => {
  expect(projectTables.map((t) => t.name)).toEqual(
    expect.arrayContaining(["cancel_reason", "visit_plan", "visit_plan_rule", "visit_rejection"]),
  );
});

// S4-8 (SQL part): tasks and sync state of another project are invisible.
test("slice 4 tables are project-level", () => {
  expect(projectTables.map((t) => t.name)).toEqual(
    expect.arrayContaining(["user_sync_state", "visit_task"]),
  );
});

// C-6 (SQL part, ADR-0100): chats, members, messages and attachments of another project are invisible.
test("messenger tables are project-level", () => {
  expect(projectTables.map((t) => t.name)).toEqual(
    expect.arrayContaining(["chat", "chat_attachment", "chat_member", "chat_message"]),
  );
});

// G-6 (SQL part, ADR-0124): points of the location log of another project are invisible.
test("location log table is project-level", () => {
  expect(projectTables.map((t) => t.name)).toEqual(expect.arrayContaining(["location_point"]));
});

// O-13 (SQL part, ADR-0128): order directories and orders of another project are invisible.
test("order tables are project-level", () => {
  expect(projectTables.map((t) => t.name)).toEqual(
    expect.arrayContaining([
      "contract",
      "contract_price_rule",
      "counterparty",
      "outlet_closed_day",
      "price_list",
      "product_group",
      "product_group_member",
      "product_price",
      "promo",
      "promo_outlet",
      "sales_order",
      "sales_order_final_line",
      "sales_order_line",
      "stock",
      "warehouse",
    ]),
  );
});

// O-13 (SQL part, ADR-0133): the API key of another project is invisible.
test("API key table is project-level", () => {
  expect(projectTables.map((t) => t.name)).toEqual(expect.arrayContaining(["project_api_key"]));
});

// O-13 (SQL part, ADR-0134): the connector and the webhook secret of another project are invisible.
test("order connector table is project-level", () => {
  expect(projectTables.map((t) => t.name)).toEqual(expect.arrayContaining(["order_connector"]));
});

// S1-11 (SQL part), S1-D1: two projects of one tenant (A and A2) see only their own rows.
describe.each(projectTables)("$name (project-level)", ({ name }) => {
  const table = sql.raw(quoteTable(name));
  const otherProject = "0a000000-0000-4000-8000-0000000000ff";

  test("gate/seed.sql has rows of a second project of tenant A", async () => {
    const [row] = await ownerQuery(
      db.ownerUrl,
      `SELECT count(*)::int AS n FROM ${quoteTable(name)} WHERE project_id = $1`,
      [A2.project],
    );
    expect(row?.n).toBeGreaterThan(0);
  });

  test("context of project A sees no rows of project A2 and vice versa", async () => {
    for (const [ctx, own] of [
      [ctxA, A.project],
      [{ tenantId: A2.tenant, projectId: A2.project, userId: A2.user }, A2.project],
    ] as const) {
      await app.withContext(ctx, async (tx) => {
        expect(await count(tx, sql`SELECT 1 FROM ${table}`)).toBeGreaterThan(0);
        expect(await count(tx, sql`SELECT 1 FROM ${table} WHERE project_id <> ${own}`)).toBe(0);
      });
    }
  });

  test("tenant context without a project, or with another project, sees no rows", async () => {
    for (const ctx of [{ tenantId: A.tenant }, { tenantId: A.tenant, projectId: otherProject }]) {
      await app.withContext(ctx, async (tx) => {
        expect(await count(tx, sql`SELECT 1 FROM ${table}`)).toBe(0);
      });
    }
  });

  test("INSERT of a project A2 row under project A is rejected", async () => {
    const [row] = await ownerQuery(
      db.ownerUrl,
      `SELECT row_to_json(t) AS r FROM ${quoteTable(name)} t WHERE project_id = $1 LIMIT 1`,
      [A2.project],
    );
    // Generated and identity columns (project_membership.supervisor_role, rpt_outbox.id) take no value.
    const columns = sql.join(
      (await insertableColumns(name)).map((c) => sql.identifier(c)),
      sql`, `,
    );
    const insert = app.withContext(ctxA, (tx) =>
      tx.execute(
        sql`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM json_populate_record(null::${table}, ${JSON.stringify(row?.r)}::json)`,
      ),
    );
    expect(await rejectionCode(insert)).toBe("42501");
  });

  test("UPDATE moving a row of project A to project A2 is rejected", async () => {
    const update = app.withContext(ctxA, (tx) =>
      tx.execute(
        sql`UPDATE ${table} SET project_id = ${A2.project} WHERE project_id = ${A.project}`,
      ),
    );
    expect(await rejectionCode(update)).toBe("42501");
  });

  test("UPDATE and DELETE of project A2 rows under project A touch nothing", async () => {
    for (const statement of [
      sql`UPDATE ${table} SET project_id = project_id WHERE project_id = ${A2.project}`,
      sql`DELETE FROM ${table} WHERE project_id = ${A2.project}`,
    ]) {
      // Either no privilege at all (42501) or the rows are invisible (0 rows).
      const result = await app.withContext(ctxA, (tx) => tx.execute(statement)).catch((e) => e);
      if (result instanceof Error)
        expect(await rejectionCode(Promise.reject(result))).toBe("42501");
      else expect(result.rowCount).toBe(0);
    }
  });
});

test("partitions are under RLS with FORCE and unreachable for the application roles", async () => {
  const parts = await partitions(db.ownerUrl);
  expect(new Set(parts.map((p) => p.parent))).toEqual(
    new Set(["answer", "photo", "rpt.fact_answer", "rpt.fact_photo"]),
  );
  expect(parts.filter((p) => !p.rls || !p.force).map((p) => p.name)).toEqual([]);
  for (const role of ["sfa_app", "sfa_platform"]) {
    const granted = await ownerQuery(
      db.ownerUrl,
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname IN ('public', 'rpt') AND c.relispartition
          AND (has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
               OR has_any_column_privilege($1, c.oid, 'SELECT,INSERT,UPDATE'))`,
      [role],
    );
    expect({ role, granted }).toEqual({ role, granted: [] });
  }
  const direct = app.withContext(ctxA, (tx) => tx.execute(sql`SELECT 1 FROM answer_2026_10`));
  expect(await rejectionCode(direct)).toBe("42501");
});

describe.each(tenantTables)("$name", ({ name, key }) => {
  const table = sql.raw(quoteTable(name));
  const column = sql.identifier(key);

  test("gate/seed.sql has rows of both tenants", async () => {
    const rows = await ownerQuery(
      db.ownerUrl,
      `SELECT count(*) FILTER (WHERE "${key}" = $1)::int AS a,
              count(*) FILTER (WHERE "${key}" = $2)::int AS b FROM ${quoteTable(name)}`,
      [A.tenant, B.tenant],
    );
    expect(rows[0]).toEqual({ a: expect.any(Number), b: expect.any(Number) });
    expect(rows[0]?.a).toBeGreaterThan(0);
    expect(rows[0]?.b).toBeGreaterThan(0);
  });

  test("S0-D2: context of tenant A sees its rows and no rows of tenant B", async () => {
    await app.withContext(ctxA, async (tx) => {
      expect(await count(tx, sql`SELECT 1 FROM ${table}`)).toBeGreaterThan(0);
      expect(await count(tx, sql`SELECT 1 FROM ${table} WHERE ${column} <> ${A.tenant}`)).toBe(0);
    });
  });

  test("S0-D4: no context, no rows — also right after a context on the same connection", async () => {
    await app.withContext({}, async (tx) => {
      expect(await count(tx, sql`SELECT 1 FROM ${table}`)).toBe(0);
    });
    await app.withContext(ctxA, async () => {});
    await app.withContext({ userId: A.user }, async (tx) => {
      expect(await count(tx, sql`SELECT 1 FROM ${table}`)).toBe(0);
    });
  });

  test("S0-D3: INSERT of a tenant B row under tenant A is rejected", async () => {
    const [row] = await ownerQuery(
      db.ownerUrl,
      `SELECT row_to_json(t) AS r FROM ${quoteTable(name)} t WHERE "${key}" = $1 LIMIT 1`,
      [B.tenant],
    );
    // Generated and identity columns (project_membership.supervisor_role, rpt_outbox.id) take no value.
    const columns = sql.join(
      (await insertableColumns(name)).map((c) => sql.identifier(c)),
      sql`, `,
    );
    const insert = app.withContext(ctxA, (tx) =>
      tx.execute(
        sql`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM json_populate_record(null::${table}, ${JSON.stringify(row?.r)}::json)`,
      ),
    );
    expect(await rejectionCode(insert)).toBe("42501");
  });

  test("S0-D3: UPDATE moving a row of tenant A to tenant B is rejected", async () => {
    const update = app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE ${table} SET ${column} = ${B.tenant} WHERE ${column} = ${A.tenant}`),
    );
    expect(await rejectionCode(update)).toBe("42501");
  });

  test("UPDATE and DELETE of tenant B rows under tenant A touch nothing", async () => {
    for (const statement of [
      sql`UPDATE ${table} SET ${column} = ${column} WHERE ${column} = ${B.tenant}`,
      sql`DELETE FROM ${table} WHERE ${column} = ${B.tenant}`,
    ]) {
      // Either no privilege at all (42501) or the rows are invisible (0 rows).
      const result = await app.withContext(ctxA, (tx) => tx.execute(statement)).catch((e) => e);
      if (result instanceof Error)
        expect(await rejectionCode(Promise.reject(result))).toBe("42501");
      else expect(result.rowCount).toBe(0);
    }
    const [rows] = await ownerQuery(
      db.ownerUrl,
      `SELECT count(*)::int AS n FROM ${quoteTable(name)} WHERE "${key}" = $1`,
      [B.tenant],
    );
    expect(rows?.n).toBeGreaterThan(0);
  });
});

describe("user (global account, ADR-0001)", () => {
  const visibleUsers = (ctx: SessionContext) =>
    app.withContext(ctx, async (tx) =>
      (await tx.execute<{ id: string }>(sql`SELECT id FROM "user" ORDER BY id`)).rows.map(
        (r) => r.id,
      ),
    );

  test("sfa_app sees the current user and members of the current tenant only", async () => {
    expect(await visibleUsers({ tenantId: A.tenant, userId: ADMIN_USER })).toEqual([
      A.user,
      A2.user,
      SUPERVISOR_A,
      ADMIN_USER,
    ]);
    expect(await visibleUsers({ tenantId: B.tenant })).toEqual([B.user]);
    expect(await visibleUsers({ userId: A.user })).toEqual([A.user]);
    expect(await visibleUsers({})).toEqual([]);
  });

  test("sfa_app cannot create or change accounts", async () => {
    const insert = app.withContext(ctxA, (tx) =>
      tx.execute(sql`INSERT INTO "user" (email, name) VALUES ('x@example.test', 'X')`),
    );
    expect(await rejectionCode(insert)).toBe("42501");
    const update = app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE "user" SET is_platform_admin = true WHERE id = ${A.user}`),
    );
    expect(await rejectionCode(update)).toBe("42501");
  });
});

describe.each(AUTH_TABLES)("%s (sfa_platform only, global)", (name) => {
  test("sfa_app can neither read nor write it, whatever the context", async () => {
    const table = sql.raw(quoteTable(name));
    for (const ctx of [ctxA, { userId: A.user }, {}]) {
      expect(
        await rejectionCode(app.withContext(ctx, (tx) => tx.execute(sql`SELECT 1 FROM ${table}`))),
      ).toBe("42501");
    }
    const del = app.withContext(ctxA, (tx) => tx.execute(sql`DELETE FROM ${table}`));
    expect(await rejectionCode(del)).toBe("42501");
  });
});

test("S0-2 (SQL part): project of tenant B is not found under a session of tenant A", async () => {
  const found = await app.withContext(ctxA, async (tx) =>
    count(tx, sql`SELECT 1 FROM project WHERE id = ${B.project}`),
  );
  expect(found).toBe(0);
});
