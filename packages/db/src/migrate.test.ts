// S0-D1: migrations on an empty database.
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { describe, expect, test } from "vitest";
import { asOwner, CREATE_OWNER_SQL, OWNER_ROLE, withDatabase } from "../test/constants.ts";
import {
  asRole,
  createDatabase,
  MIGRATIONS_TIMEOUT,
  ownerQuery,
  pgCode,
  publicTables,
} from "../test/db.ts";
import { IMAGE } from "../test/global-setup.ts";
import { runMigrations, scramSha256Verifier, setRolePasswords } from "./migrate.ts";
import { startContainer } from "./testing.ts";

// Each test applies the whole set of migrations to a database of its own.
describe("migrations on an empty database (S0-D1)", { timeout: MIGRATIONS_TIMEOUT }, () => {
  test("create the tables, both roles and RLS with FORCE on every table", async () => {
    const ownerUrl = await createDatabase();
    await runMigrations(ownerUrl);

    const tables = await publicTables(ownerUrl);
    expect(tables.map((t) => t.name).sort((x, y) => x.localeCompare(y))).toEqual(
      [
        "alert_sent",
        "answer",
        "app_release",
        "assignment",
        "auth_session",
        "cancel_reason",
        "chat",
        "chat_attachment",
        "chat_member",
        "chat_message",
        "config_draft",
        "config_version",
        "db_key_copy",
        "device",
        "location_point",
        "outlet",
        "outlet_assortment",
        "outlet_attribute",
        "photo",
        "platform_access_log",
        "product",
        "product_attribute",
        "product_list",
        "product_list_item",
        "product_list_rule",
        "project",
        "project_membership",
        "push_outbox",
        "refresh_token",
        "tenant",
        "user",
        "visit",
        "visit_plan",
        "visit_plan_rule",
        "visit_rejection",
        "visit_task",
        "user_sync_state",
        "rpt_outbox",
        "report",
        "report_export",
        "rpt.dim_outlet",
        "rpt.dim_product",
        "rpt.dim_user",
        "rpt.fact_answer",
        "rpt.fact_photo",
        "rpt.fact_plan",
        "rpt.fact_task",
        "rpt.fact_order",
        "rpt.fact_order_line",
        "rpt.fact_visit",
        "rpt.last_price",
        // Orders (task O.2, ADR-0128).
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
        // API key of a project (task O.5, ADR-0133).
        "project_api_key",
        // Connector of the orders of a project (task O.8, ADR-0134).
        "order_connector",
      ].sort((x, y) => x.localeCompare(y)),
    );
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

describe("schema owner (ADR-0007)", () => {
  test("tests and migrations run as a NOSUPERUSER owner with BYPASSRLS", async () => {
    const ownerUrl = await createDatabase();
    const [me] = await ownerQuery(
      ownerUrl,
      `SELECT current_user AS who, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    );
    expect(me).toEqual({ who: "sfa_owner", rolsuper: false, rolbypassrls: true });
  });

  test("migrations refuse an existing sfa_app that bypasses RLS", async () => {
    // Own cluster: altering the shared roles would break the other test files.
    const container = await startContainer(() => new PostgreSqlContainer(IMAGE).start());
    try {
      const client = new pg.Client({ connectionString: container.getConnectionUri() });
      await client.connect();
      await client.query("CREATE ROLE sfa_app NOLOGIN BYPASSRLS");
      await client.query(CREATE_OWNER_SQL);
      await client.query(`CREATE DATABASE m1 OWNER ${OWNER_ROLE}`);
      await client.end();
      const ownerUrl = asOwner(withDatabase(container.getConnectionUri(), "m1"));
      await expect(runMigrations(ownerUrl)).rejects.toSatisfy(
        (e) => pgCode(e) === "P0001" && /NOBYPASSRLS/.test(String((e as Error).cause ?? e)),
      );
    } finally {
      await container.stop();
    }
    // Its own container: starting and stopping it takes most of the time on a busy runner.
  }, 120_000);
});

describe("scramSha256Verifier", () => {
  test("has the Postgres SCRAM format and does not contain the password", () => {
    const salt = Buffer.alloc(16, 1);
    const verifier = scramSha256Verifier("s3cret-Password", salt);
    expect(verifier).toMatch(
      /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]{24}\$[A-Za-z0-9+/=]{44}:[A-Za-z0-9+/=]{44}$/,
    );
    expect(verifier).not.toContain("s3cret");
    expect(scramSha256Verifier("s3cret-Password", salt)).toBe(verifier);
    expect(scramSha256Verifier("s3cret-Password")).not.toBe(verifier);
  });

  test("rejects passwords that SASLprep could change", () => {
    expect(() => scramSha256Verifier("пароль")).toThrow(/printable ASCII/);
    expect(() => scramSha256Verifier("tab\tinside")).toThrow(/printable ASCII/);
  });
});
