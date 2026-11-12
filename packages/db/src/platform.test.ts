// S0-D5 (database part): privileges of sfa_app and sfa_platform are exactly the listed ones.
// A new table gets no privileges unless it is added here, in a PR labelled `sensitive`.
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import {
  A,
  B,
  migratedDatabase,
  ownerQuery,
  publicTables,
  quoteTable,
  rejectionCode,
} from "../test/db.ts";
import { createPlatformDatabase } from "./platform.ts";
import { tenant } from "./schema.ts";

const PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];

const EXPECTED: Record<"sfa_app" | "sfa_platform", Record<string, string[]>> = {
  sfa_app: {
    tenant: ["SELECT"],
    project: ["SELECT", "INSERT", "UPDATE"],
    project_membership: ["SELECT", "INSERT", "UPDATE", "DELETE"],
    user: ["SELECT"],
    // Slice 1 (task 1.3): catalog is deactivated, never deleted; config versions are immutable;
    // visits and answers are only received in slice 1. Photo updates are column grants.
    outlet: ["SELECT", "INSERT", "UPDATE"],
    outlet_attribute: ["SELECT", "INSERT", "UPDATE"],
    assignment: ["SELECT", "INSERT", "UPDATE"],
    config_version: ["SELECT", "INSERT"],
    visit: ["SELECT", "INSERT"],
    photo: ["SELECT", "INSERT"],
    // Slice 2 (task 2.4): SKU, lists and the assortment are deactivated, never deleted; matrix
    // rules are replaced by a repeated import (ADR-0023, В4); the draft is overwritten.
    product: ["SELECT", "INSERT", "UPDATE"],
    product_attribute: ["SELECT", "INSERT", "UPDATE"],
    product_list: ["SELECT", "INSERT", "UPDATE"],
    product_list_item: ["SELECT", "INSERT", "UPDATE"],
    product_list_rule: ["SELECT", "INSERT", "DELETE"],
    outlet_assortment: ["SELECT", "INSERT", "UPDATE"],
    config_draft: ["SELECT", "INSERT", "UPDATE"],
    // Slice 3 (task 3.1, ADR-0036): reasons, plan rules and planned visits are deactivated, never
    // deleted. The visit's plan link is a column grant.
    cancel_reason: ["SELECT", "INSERT", "UPDATE"],
    visit_plan_rule: ["SELECT", "INSERT", "UPDATE"],
    visit_plan: ["SELECT", "INSERT", "UPDATE"],
    // Task 3.4 (ADR-0040): a correction replaces the answers of a visit; the journal of refused
    // uploads is written and read.
    answer: ["SELECT", "INSERT", "DELETE"],
    // Task 7.4 (ADR-0086): the worker deletes rejections older than 12 months.
    visit_rejection: ["SELECT", "INSERT", "DELETE"],
    // Task 4.1 (ADR-0050): tasks are never deleted, their changes are column grants; the sync
    // state is upserted by every pull.
    visit_task: ["SELECT", "INSERT"],
    user_sync_state: ["SELECT", "INSERT", "UPDATE"],
    // Task 5.1 (ADR-0062): writers enqueue mart events, the worker reads and deletes them (its retry
    // columns are column grants); reports are created and updated (deleted from slice 6). The marts
    // are derived data the worker rewrites under sfa_app (Г3).
    rpt_outbox: ["SELECT", "INSERT", "DELETE"],
    report: ["SELECT", "INSERT", "UPDATE"],
    // Task P.2 (ADR-0116 п. 4): writers enqueue push events, the worker reads and deletes them.
    push_outbox: ["SELECT", "INSERT", "DELETE"],
    // ADR-0123: the alerts job of the worker keeps when it sent each crossed threshold.
    alert_sent: ["SELECT", "INSERT", "DELETE"],
    // Task L.2 (ADR-0124 п. 8): the API inserts and reads points, retention deletes; never changed.
    location_point: ["SELECT", "INSERT", "DELETE"],
    // Task O.2 (ADR-0128 п. 5): order directories are imported and deactivated, never deleted;
    // an order and its lines never change except the column grants below; final lines are
    // replaced as a whole.
    product_group: ["SELECT", "INSERT", "UPDATE"],
    product_group_member: ["SELECT", "INSERT", "UPDATE"],
    price_list: ["SELECT", "INSERT", "UPDATE"],
    product_price: ["SELECT", "INSERT", "UPDATE"],
    warehouse: ["SELECT", "INSERT", "UPDATE"],
    stock: ["SELECT", "INSERT", "UPDATE"],
    counterparty: ["SELECT", "INSERT", "UPDATE"],
    contract: ["SELECT", "INSERT", "UPDATE"],
    contract_price_rule: ["SELECT", "INSERT", "UPDATE"],
    promo: ["SELECT", "INSERT", "UPDATE"],
    promo_outlet: ["SELECT", "INSERT", "UPDATE"],
    outlet_closed_day: ["SELECT", "INSERT", "UPDATE"],
    sales_order: ["SELECT", "INSERT"],
    sales_order_line: ["SELECT", "INSERT"],
    sales_order_final_line: ["SELECT", "INSERT", "DELETE"],
    // Task O.5 (ADR-0133 п. 1): API keys are issued and revoked, never deleted; revocation and the
    // last use are column grants.
    project_api_key: ["SELECT", "INSERT"],
    // Task O.8 (ADR-0134 п. 1): the connector of a project is set and changed, never deleted.
    order_connector: ["SELECT", "INSERT"],
    "rpt.dim_outlet": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.dim_product": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.dim_user": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.fact_answer": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.fact_photo": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.fact_plan": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.fact_task": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.fact_order": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.fact_order_line": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.fact_visit": ["SELECT", "INSERT", "UPDATE", "DELETE"],
    "rpt.last_price": ["SELECT", "INSERT", "UPDATE"],
    // Task 5.9 (ADR-0076): exports are created and never deleted; their state is column grants.
    // Task 7.4 (ADR-0086): the worker deletes rows 30 days after the file expired.
    report_export: ["SELECT", "INSERT", "DELETE"],
    // Task M.2 (ADR-0101): nothing of the messenger is deleted by the application; changes are
    // column grants.
    chat: ["SELECT", "INSERT"],
    chat_member: ["SELECT", "INSERT"],
    chat_message: ["SELECT", "INSERT"],
    chat_attachment: ["SELECT", "INSERT"],
  },
  // ADR-0001: user and membership lookup at sign-in; list and create tenants and projects;
  // devices and refresh tokens of `auth`. Column-level grants are listed in EXPECTED_COLUMNS.
  sfa_platform: {
    tenant: ["SELECT", "INSERT"],
    project: ["SELECT", "INSERT"],
    project_membership: ["SELECT"],
    user: ["SELECT"],
    device: ["SELECT", "INSERT"],
    auth_session: ["SELECT", "INSERT"],
    refresh_token: ["SELECT", "INSERT"],
    // Task 3.9 (ADR-0042): copies of local database keys are saved, issued and deleted.
    db_key_copy: ["SELECT", "INSERT", "DELETE"],
    // Task 7.6 (ADR-0069 п. 7, 15): releases are added and edited, never deleted (`withdrawn`).
    app_release: ["SELECT", "INSERT"],
    // Task 7.3 (ADR-0085): the Access log page reads the journal; rows past 24 months are deleted.
    platform_access_log: ["SELECT", "DELETE"],
  },
};

/**
 * Column-level grants on top of EXPECTED (privilege → columns). ADR-0002 operator commands create
 * accounts and set passwords; sessions are revoked and tokens marked used or voided (ADR-0014);
 * accounts are deactivated and devices revoked (ADR-0038); a key copy is re-saved (ADR-0042); the user
 * screens rename an account (ADR-0051 п. 9); nothing else changes.
 */
const EXPECTED_COLUMNS: Record<
  "sfa_app" | "sfa_platform",
  Record<string, Record<string, string[]>>
> = {
  sfa_app: {
    // RFC-1 «Фото»: `complete` marks the upload; a correction (ADR-0040 п. 3) moves a photo to
    // another answer, also a task result (ADR-0050 п. 4), or marks it removed. Retention (ADR-0086):
    // a change of the term moves `expires_at`, the worker marks a deleted file.
    photo: {
      UPDATE: [
        "deleted_at",
        "expires_at",
        "product_id",
        "question_key",
        "removed_at",
        "sha256",
        "size_bytes",
        "task_id",
        "upload_status",
        "uploaded_at",
      ],
    },
    // ADR-0050 п. 3: text, due date, photo flag, status with its fields and the example photo (its
    // retention — ADR-0086); never the author, the assignee or the outlet.
    visit_task: {
      UPDATE: [
        "cancelled_at",
        "description",
        "done_at",
        "done_visit_id",
        "done_visit_local_date",
        "due_date",
        "example_photo_deleted_at",
        "example_photo_expires_at",
        "example_photo_id",
        "example_photo_sha256",
        "example_photo_size_bytes",
        "example_photo_storage_key",
        "example_photo_uploaded_at",
        "photo_required",
        "status",
        "updated_at",
      ],
    },
    // ADR-0036 п. 1: the server re-links received visits when the plan changes; a correction
    // replaces the content (ADR-0040 п. 3), never the start, the outlet or the author.
    visit: {
      UPDATE: [
        "content_hash",
        "context",
        "corrected_at",
        "duration_seconds",
        "finished_accuracy_m",
        "finished_at",
        "finished_latitude",
        "finished_longitude",
        "revision",
        "updated_at",
        "visit_plan_id",
      ],
    },
    // ADR-0062 п. 7: the worker locks events (FOR UPDATE SKIP LOCKED) and puts off a failed one.
    rpt_outbox: { UPDATE: ["attempts", "available_at", "last_error"] },
    // ADR-0085: the API appends to the access journal (never its time or status) and never reads it.
    // ADR-0133 п. 5: or the API key of a connector's request instead of the Platform admin.
    platform_access_log: {
      INSERT: [
        "api_key_id",
        "api_key_prefix",
        "method",
        "project_id",
        "request_id",
        "request_key",
        "route",
        "tenant_id",
        "user_id",
      ],
    },
    // ADR-0133 п. 1, 6: a key is revoked once; its last use is noted at most once a minute.
    project_api_key: { UPDATE: ["last_used_at", "revoked_at"] },
    // ADR-0128 п. 5: the status, the hand-over to the connector and the time of final lines;
    // never the content, the staff member, the outlet or the sums.
    sales_order: {
      UPDATE: [
        "final_lines_at",
        "status",
        "transfer_attempts",
        "transfer_error",
        "transfer_next_at",
        "transfer_status",
        "transferred_at",
        "updated_at",
      ],
    },
    // ADR-0134 п. 1: the kind, the address and the secret; never the project.
    order_connector: {
      UPDATE: [
        "kind",
        "secret_ciphertext",
        "secret_created_at",
        "secret_key_id",
        "secret_nonce",
        "secret_prefix",
        "updated_at",
        "updated_by",
        "webhook_url",
      ],
    },
    // ADR-0123: a crossed threshold sent again moves only its time.
    alert_sent: { UPDATE: ["sent_at"] },
    // ADR-0076 п. 1: the worker writes the state and the file, the API the first download; never
    // who asked, what or the query.
    report_export: {
      UPDATE: [
        "attempts",
        "done_count",
        "downloaded_at",
        "error",
        "finished_at",
        "size_bytes",
        "started_at",
        "status",
        "storage_key",
        "total_count",
        "updated_at",
      ],
    },
    // ADR-0101: a chat is renamed, archived and numbers its messages; a member reads and leaves; a
    // message and an attachment lose their content (author, retention); never kind, people, authors.
    // ADR-0106: the worker marks the thumbnail of a photo; who uploaded it never changes.
    chat: { UPDATE: ["archived_at", "last_message_at", "last_seq", "title", "updated_at"] },
    chat_member: { UPDATE: ["joined_at", "left_at", "read_seq", "updated_at"] },
    chat_message: { UPDATE: ["deleted_at", "entity_id", "entity_kind", "expires_at", "text"] },
    chat_attachment: {
      UPDATE: ["deleted_at", "expires_at", "message_id", "position", "thumb_at", "uploaded_at"],
    },
  },
  sfa_platform: {
    user: {
      INSERT: ["email", "is_platform_admin", "name", "password_hash"],
      UPDATE: ["deactivated_at", "name", "password_hash", "updated_at"],
    },
    device: {
      UPDATE: [
        "app_version",
        "max_schema_version",
        "model",
        "os_version",
        "push_locale",
        "push_platform",
        "push_prefs",
        "push_token",
        "push_token_updated_at",
        "revoked_at",
        "updated_at",
      ],
    },
    auth_session: { UPDATE: ["revoked_at"] },
    refresh_token: { UPDATE: ["used_at", "voided_at"] },
    db_key_copy: { UPDATE: ["ciphertext", "device_id", "nonce", "seen_at", "updated_at"] },
    // ADR-0069 п. 15: every field of the form; never the id or the creation time.
    app_release: {
      UPDATE: [
        "app_store_url",
        "build",
        "min_supported",
        "notes",
        "platforms",
        "play_store_url",
        "released_at",
        "status",
        "updated_at",
        "version",
      ],
    },
    // ADR-0085: the status of the response, once.
    platform_access_log: { UPDATE: ["status"] },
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
        `SELECT p, has_table_privilege($1, $2::regclass, p) AS has
           FROM unnest($3::text[]) AS p`,
        [role, quoteTable(name), PRIVILEGES],
      );
      const granted = rows.filter((r) => r.has).map((r) => r.p);
      expect({ table: name, granted }).toEqual({
        table: name,
        granted: EXPECTED[role][name] ?? [],
      });
    }
  });

  test("column grants match the allow-list for every table", async () => {
    const tables = await publicTables(db.ownerUrl);
    for (const { name } of tables) {
      const rows = await ownerQuery<{ p: string; columns: string[] }>(
        db.ownerUrl,
        `SELECT p, array_agg(a.attname::text ORDER BY a.attname) AS columns
           FROM unnest($3::text[]) AS p
           JOIN pg_attribute a ON a.attrelid = $2::regclass
          WHERE a.attnum > 0 AND NOT a.attisdropped
            AND has_column_privilege($1, a.attrelid, a.attnum, p)
            AND NOT has_table_privilege($1, a.attrelid, p)
          GROUP BY p`,
        [role, quoteTable(name), ["SELECT", "INSERT", "UPDATE", "REFERENCES"]],
      );
      const granted = Object.fromEntries(rows.map((r) => [r.p, r.columns]));
      expect({ table: name, granted }).toEqual({
        table: name,
        granted: EXPECTED_COLUMNS[role][name] ?? {},
      });
    }
  });
});

// The identity sequences of rpt_outbox (ADR-0062 п. 7) and push_outbox (ADR-0116) need no privilege: an insert takes its values.
test("sequence privileges: only sfa_app may take change_seq values", async () => {
  const rows = await ownerQuery<{ name: string; role: string; usage: boolean; update: boolean }>(
    db.ownerUrl,
    `SELECT c.relname AS name, r AS role,
            has_sequence_privilege(r, c.oid, 'USAGE') AS usage,
            has_sequence_privilege(r, c.oid, 'UPDATE') AS update
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace,
            unnest(array['sfa_app', 'sfa_platform']) AS r
      WHERE n.nspname = 'public' AND c.relkind = 'S'
      ORDER BY 1, 2`,
  );
  expect(rows).toEqual([
    { name: "change_seq", role: "sfa_app", usage: true, update: false },
    { name: "change_seq", role: "sfa_platform", usage: false, update: false },
    { name: "push_outbox_id_seq", role: "sfa_app", usage: false, update: false },
    { name: "push_outbox_id_seq", role: "sfa_platform", usage: false, update: false },
    { name: "rpt_outbox_id_seq", role: "sfa_app", usage: false, update: false },
    { name: "rpt_outbox_id_seq", role: "sfa_platform", usage: false, update: false },
  ]);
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

  test("creates an account and sets its password (operator commands, ADR-0002)", async () => {
    const id = await platform.transaction(async (tx) => {
      const rows = await tx.execute<{ id: string }>(
        sql`INSERT INTO "user" (email, name, is_platform_admin, password_hash)
            VALUES ('ops@example.test', 'Ops', true, 'h1') RETURNING id`,
      );
      const created = rows.rows[0]?.id;
      await tx.execute(sql`UPDATE "user" SET password_hash = 'h2' WHERE id = ${created}`);
      return created;
    });
    const [row] = await ownerQuery(db.ownerUrl, `SELECT password_hash FROM "user" WHERE id = $1`, [
      id,
    ]);
    expect(row?.password_hash).toBe("h2");
  });

  test.each([
    ["UPDATE tenant", sql`UPDATE tenant SET name = 'x' WHERE id = ${A.tenant}`],
    ["DELETE project", sql`DELETE FROM project WHERE id = ${A.project}`],
    ["UPDATE project", sql`UPDATE project SET name = 'x' WHERE id = ${A.project}`],
    [
      "INSERT user with a chosen id",
      sql`INSERT INTO "user" (id, email, name) VALUES (${A.user}, 'p@example.test', 'P')`,
    ],
    ["UPDATE user flag", sql`UPDATE "user" SET is_platform_admin = true`],
    ["UPDATE user email", sql`UPDATE "user" SET email = 'x@example.test'`],
    ["DELETE user", sql`DELETE FROM "user"`],
    ["DELETE refresh_token", sql`DELETE FROM refresh_token`],
    ["UPDATE refresh_token hash", sql`UPDATE refresh_token SET token_hash = 'x'`],
    ["UPDATE refresh_token parent", sql`UPDATE refresh_token SET parent_id = NULL`],
    ["UPDATE auth_session user", sql`UPDATE auth_session SET user_id = ${B.user}`],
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
