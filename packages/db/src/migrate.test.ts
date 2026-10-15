// S0-D1: migrations on an empty database.
import { describe, expect, test } from "vitest";
import { asRole, createDatabase, ownerQuery, publicTables } from "../test/db.ts";
import { runMigrations, setRolePasswords } from "./migrate.ts";

describe("migrations on an empty database (S0-D1)", () => {
  test("create the tables, both roles and RLS with FORCE on every table", async () => {
    const ownerUrl = await createDatabase();
    await runMigrations(ownerUrl);

    const tables = await publicTables(ownerUrl);
    expect(tables.map((t) => t.name)).toEqual(["project", "project_membership", "tenant", "user"]);
    for (const t of tables) {
      expect({ table: t.name, rls: t.rls, force: t.force }).toEqual({
        table: t.name,
        rls: true,
        force: true,
      });
    }

    const userColumns = await ownerQuery(
      ownerUrl,
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'user'`,
    );
    expect(userColumns.map((c) => c.column_name)).not.toContain("tenant_id");

    // Applying again is a no-op.
    await runMigrations(ownerUrl);
  });

  test("application roles are not superusers and do not bypass RLS", async () => {
    const ownerUrl = await createDatabase();
    await runMigrations(ownerUrl);
    const roles = await ownerQuery(
      ownerUrl,
      `SELECT rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb
         FROM pg_roles WHERE rolname IN ('sfa_app', 'sfa_platform') ORDER BY rolname`,
    );
    expect(roles).toEqual(
      ["sfa_app", "sfa_platform"].map((rolname) => ({
        rolname,
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
      })),
    );
  });

  test("setRolePasswords enables login; roles without a password are skipped", async () => {
    const ownerUrl = await createDatabase();
    await runMigrations(ownerUrl);
    // Same password as the global setup: roles are cluster-wide and shared by all test files.
    await setRolePasswords(ownerUrl, { sfa_app: "test-only-role-password", sfa_platform: "" });
    const [row] = await ownerQuery(asRole(ownerUrl, "sfa_app"), "SELECT current_user AS who");
    expect(row?.who).toBe("sfa_app");
  });
});
