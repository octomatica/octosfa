// S0-D5 (database part): privileges of sfa_app and sfa_platform are exactly the listed ones.
// A new table gets no privileges unless it is added here, in a PR labelled `sensitive`.
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { A, B, migratedDatabase, ownerQuery, publicTables, rejectionCode } from "../test/db.ts";
import { createPlatformDatabase } from "./platform.ts";
import { tenant } from "./schema.ts";

const PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];

const EXPECTED: Record<"sfa_app" | "sfa_platform", Record<string, string[]>> = {
  sfa_app: {
    tenant: ["SELECT"],
    project: ["SELECT", "INSERT", "UPDATE"],
    project_membership: ["SELECT", "INSERT", "UPDATE", "DELETE"],
    user: ["SELECT"],
  },
  // ADR-0001: user and membership lookup at sign-in; list and create tenants and projects.
  sfa_platform: {
    tenant: ["SELECT", "INSERT"],
    project: ["SELECT", "INSERT"],
    project_membership: ["SELECT"],
    user: ["SELECT"],
  },
};

const db = await migratedDatabase();
const platform = createPlatformDatabase(db.platformUrl);
afterAll(() => platform.close());

describe.each(["sfa_app", "sfa_platform"] as const)("%s table privileges", (role) => {
  test("match the allow-list for every table", async () => {
    const tables = await publicTables(db.ownerUrl);
    for (const { name } of tables) {
      const rows = await ownerQuery<{ p: string; has: boolean }>(
        db.ownerUrl,
        `SELECT p, has_table_privilege($1, format('public.%I', $2::text), p) AS has
           FROM unnest($3::text[]) AS p`,
        [role, name, PRIVILEGES],
      );
      const granted = rows.filter((r) => r.has).map((r) => r.p);
      expect({ table: name, granted }).toEqual({
        table: name,
        granted: EXPECTED[role][name] ?? [],
      });
    }
  });
});

describe("sfa_platform operations", () => {
  test("lists all tenants and creates a tenant and a project", async () => {
    const created = await platform.transaction(async (tx) => {
      const all = await tx.select({ id: tenant.id }).from(tenant);
      expect(all.map((t) => t.id)).toEqual(expect.arrayContaining([A.tenant, B.tenant]));
      const [t] = await tx.insert(tenant).values({ name: "Platform created" }).returning();
      await tx.execute(
        sql`INSERT INTO project (tenant_id, name, timezone) VALUES (${t?.id}, 'P', 'Europe/Warsaw')`,
      );
      return t;
    });
    expect(created?.status).toBe("active");
  });

  test("finds a user and memberships by email (sign-in lookup)", async () => {
    const rows = await platform.transaction(async (tx) =>
      (
        await tx.execute<{ project_id: string }>(
          sql`SELECT m.project_id FROM "user" u JOIN project_membership m ON m.user_id = u.id
               WHERE lower(u.email) = lower('Member.A@example.test')`,
        )
      ).rows.map((r) => r.project_id),
    );
    expect(rows).toEqual([A.project]);
  });

  test.each([
    ["UPDATE tenant", sql`UPDATE tenant SET name = 'x' WHERE id = ${A.tenant}`],
    ["DELETE project", sql`DELETE FROM project WHERE id = ${A.project}`],
    ["UPDATE project", sql`UPDATE project SET name = 'x' WHERE id = ${A.project}`],
    ["INSERT user", sql`INSERT INTO "user" (email, name) VALUES ('p@example.test', 'P')`],
    ["UPDATE user", sql`UPDATE "user" SET is_platform_admin = true`],
    [
      "INSERT membership",
      sql`INSERT INTO project_membership (tenant_id, project_id, user_id, role)
          VALUES (${B.tenant}, ${B.project}, ${A.user}, 'observer')`,
    ],
    ["DELETE membership", sql`DELETE FROM project_membership`],
  ])("%s is rejected", async (_, statement) => {
    expect(await rejectionCode(platform.transaction((tx) => tx.execute(statement)))).toBe("42501");
  });
});
