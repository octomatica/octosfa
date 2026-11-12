// GDPR erasure (task 7.5, ADR-0091): deleting all data of a project or of a whole client (ADR-0096)
// and anonymizing a person on a request of the client (the controller, RFC-0). Exported only as `@sfa/db/erasure`; the only
// importer is apps/api/src/gdpr (biome.json `noRestrictedImports`).
//
// Runs as the schema owner `sfa_owner` (ADR-0007), like a data migration: the application roles
// deliberately cannot delete visits, photos or config versions, and must not get that right for a
// command run once a year. The owner bypasses RLS, so every statement names the project or the user
// it touches; table names come only from the constants below, values only from parameters.
import pg from "pg";

/**
 * Tables with rows of a project, children before parents, deleted in batches before the final
 * transaction (each batch commits: a crash loses no work, a re-run continues). Every table of the
 * schemas `public` and `rpt` with a `project_id` column is here, in `FINAL_ONLY_TABLES` or in
 * `KEPT_TABLES` — `src/erasure.test.ts` fails otherwise.
 */
export const BATCHED_TABLES = [
  // Marts and their queue (RFC-5): derived data, keyed to the project only.
  "rpt.fact_answer",
  "rpt.fact_photo",
  "rpt.fact_visit",
  "rpt.fact_plan",
  "rpt.fact_task",
  "rpt.fact_order_line",
  "rpt.fact_order",
  "rpt.dim_outlet",
  "rpt.dim_product",
  "rpt.dim_user",
  "rpt.last_price",
  "rpt_outbox",
  // Push events (ADR-0116 п. 12): ids only, keyed to the project.
  "push_outbox",
  // Sent alerts of the worker (ADR-0123): threshold names and times, keyed to the project.
  "alert_sent",
  // Location log (ADR-0124 п. 11): points of staff, keyed to the project and the account.
  "location_point",
  "report_export",
  "report",
  // Messenger (ADR-0100 п. 10): attachments, then messages (replies are set null), members, chats.
  "chat_attachment",
  "chat_message",
  "chat_member",
  "chat",
  "user_sync_state",
  "visit_rejection",
  "config_draft",
  // Visits: answers and photos point to visits and task results, task results to visits.
  "answer",
  "photo",
  "visit_task",
  "visit",
  "visit_plan",
  "visit_plan_rule",
  // API keys of connectors (ADR-0133): nothing points to them, the access log keeps its own copy.
  "project_api_key",
  // Connector of the orders (ADR-0134): its address and encrypted secret, nothing points to it.
  "order_connector",
  // Orders (ADR-0128 п. 7): lines, then orders, then the directories they point to; groups point
  // to their parents with SET NULL, so a batch may take a parent first.
  "sales_order_final_line",
  "sales_order_line",
  "sales_order",
  "contract_price_rule",
  "contract",
  "counterparty",
  "promo_outlet",
  "promo",
  "outlet_closed_day",
  "stock",
  "warehouse",
  "product_price",
  "price_list",
  "product_group_member",
  "product_group",
  // Catalog.
  "outlet_assortment",
  "product_list_item",
  "product_list_rule",
  "product_list",
  "assignment",
  "product",
  "product_attribute",
  "outlet",
  "outlet_attribute",
  "cancel_reason",
] as const;

/**
 * Deleted only in the final transaction: `config_version` is immutable (its trigger is disabled
 * only there, ADR-0091 п. 3); `project_membership` points to itself (supervisor), so it goes in one
 * statement, after the tasks that point to it.
 */
export const FINAL_ONLY_TABLES = ["config_version", "project_membership"] as const;

/**
 * Kept on purpose: the access log of Platform admins outlives the data of a project (ADR-0085) —
 * it answers the client "who of the contractor looked at our data", also after the deletion. It
 * holds ids, routes and times, no personal data of the client's staff.
 */
export const KEPT_TABLES = ["platform_access_log"] as const;

/** Rows per batch: small enough for short locks and transactions, large enough to finish. */
export const ERASE_BATCH = 5000;

/** Domain of the addresses of anonymized accounts: `.invalid` is reserved (RFC 2606). */
export const ANONYMIZED_DOMAIN = "anonymized.invalid";
const ANONYMIZED_EMAIL = /^former-employee-(\d+)@anonymized\.invalid$/;
/** Advisory lock key of anonymization: numbers are given out one at a time. */
const ANONYMIZE_LOCK = "sfa:anonymize";

const quote = (table: string) =>
  table
    .split(".")
    .map((part) => `"${part}"`)
    .join(".");

/** Pool of the schema owner (DATABASE_URL_OWNER); one connection is enough for a command. */
export function createOwnerPool(url: string): pg.Pool {
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  pool.on("error", () => {});
  return pool;
}

export interface ProjectRow {
  id: string;
  name: string;
  status: string;
  tenantId: string;
  tenantName: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Projects by id, or by the names of the client and the project ignoring case (ADR-0003: a project
 * name is unique within its client, so at most one).
 */
export async function findProjects(
  pool: pg.Pool,
  ref: { tenant?: string; project: string },
): Promise<ProjectRow[]> {
  const byId = UUID.test(ref.project);
  const { rows } = await pool.query<ProjectRow>(
    `SELECT p.id, p.name, p.status, t.id AS "tenantId", t.name AS "tenantName"
       FROM project p JOIN tenant t ON t.id = p.tenant_id
      WHERE ${byId ? "p.id = $1::uuid" : "lower(p.name) = lower($1) AND lower(t.name) = lower($2)"}`,
    byId ? [ref.project] : [ref.project, ref.tenant ?? ""],
  );
  return rows;
}

export interface ProjectInventory {
  /** Rows of the project per table, in the order of deletion; tables without rows included. */
  tables: { table: string; rows: number }[];
  /** Accounts that are members of this project only (not Platform admins): anonymized with it. */
  accountsToAnonymize: number;
}

/** Accounts whose only memberships are in the project; not Platform admins, not anonymized yet. */
const ONLY_HERE = `
  SELECT u.id FROM "user" u
   WHERE NOT u.is_platform_admin
     AND u.email NOT LIKE '%@${ANONYMIZED_DOMAIN}'
     AND EXISTS (SELECT 1 FROM project_membership m WHERE m.user_id = u.id AND m.project_id = $1)
     AND NOT EXISTS (SELECT 1 FROM project_membership m WHERE m.user_id = u.id AND m.project_id <> $1)`;

/** What `eraseProject` would delete; changes nothing. */
export async function projectInventory(
  pool: pg.Pool,
  projectId: string,
): Promise<ProjectInventory> {
  const tables: ProjectInventory["tables"] = [];
  for (const table of [...BATCHED_TABLES, ...FINAL_ONLY_TABLES]) {
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM ${quote(table)} WHERE project_id = $1`,
      [projectId],
    );
    tables.push({ table, rows: Number(rows[0]?.n ?? 0) });
  }
  const { rows } = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM (${ONLY_HERE}) a`, [
    projectId,
  ]);
  return { tables, accountsToAnonymize: Number(rows[0]?.n ?? 0) };
}

/**
 * Archives the project (ADR-0003: the contract ended): background work over live projects (daily
 * plan expansion, retention) leaves it alone while it is being deleted. Returns false if there is
 * no such project.
 */
export async function archiveProject(pool: pg.Pool, projectId: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE project SET status = 'archived', updated_at = now() WHERE id = $1`,
    [projectId],
  );
  return (rowCount ?? 0) > 0;
}

export interface EraseOptions {
  batchSize?: number;
  /** After every committed batch; tests fail here to simulate a crash. */
  onBatch?: (table: string, deleted: number) => void | Promise<void>;
}

export interface EraseResult {
  /** Deleted rows per table (both phases); `project` — 1 if the row was there. */
  deleted: Record<string, number>;
  /** Accounts anonymized because they were members of this project only. */
  anonymized: number;
}

/**
 * Deletes every row of the project (ADR-0091 п. 2): the tables in batches, then one transaction
 * that deletes what is left (also rows written meanwhile), the config versions, the memberships and
 * the project row, and anonymizes the accounts that were members of this project only. Idempotent:
 * a re-run after a crash continues; on a project that is gone it deletes nothing.
 */
export async function eraseProject(
  pool: pg.Pool,
  projectId: string,
  options: EraseOptions = {},
): Promise<EraseResult> {
  const batch = options.batchSize ?? ERASE_BATCH;
  const deleted: Record<string, number> = {};
  const add = (table: string, n: number) => {
    deleted[table] = (deleted[table] ?? 0) + n;
  };

  for (const table of BATCHED_TABLES) {
    const name = quote(table);
    for (;;) {
      // (tableoid, ctid) identifies a row also in a partitioned table (answer, photo, rpt facts).
      const { rowCount } = await pool.query(
        `DELETE FROM ${name} WHERE (tableoid, ctid) IN (
           SELECT tableoid, ctid FROM ${name} WHERE project_id = $1 LIMIT $2)`,
        [projectId, batch],
      );
      const n = rowCount ?? 0;
      if (n === 0) break;
      add(table, n);
      await options.onBatch?.(table, n);
      if (n < batch) break;
    }
  }

  const client = await pool.connect();
  let anonymized = 0;
  try {
    await client.query("BEGIN");
    // The trigger is disabled below under this lock: nobody else sees it disabled. Taken before
    // the project row, so a publication (config_version, then project) cannot deadlock with us.
    await client.query("LOCK TABLE config_version IN ACCESS EXCLUSIVE MODE");
    const project = await client.query(`SELECT id FROM project WHERE id = $1 FOR UPDATE`, [
      projectId,
    ]);
    if (project.rowCount === 0) {
      await client.query("ROLLBACK");
      return { deleted, anonymized };
    }
    const accounts = await client.query<{ id: string }>(ONLY_HERE, [projectId]);
    for (const table of BATCHED_TABLES) {
      const r = await client.query(`DELETE FROM ${quote(table)} WHERE project_id = $1`, [
        projectId,
      ]);
      add(table, r.rowCount ?? 0);
    }
    await client.query(`UPDATE project SET current_config_version_id = NULL WHERE id = $1`, [
      projectId,
    ]);
    await client.query("ALTER TABLE config_version DISABLE TRIGGER config_version_immutable");
    const versions = await client.query(`DELETE FROM config_version WHERE project_id = $1`, [
      projectId,
    ]);
    await client.query("ALTER TABLE config_version ENABLE TRIGGER config_version_immutable");
    add("config_version", versions.rowCount ?? 0);
    const members = await client.query(`DELETE FROM project_membership WHERE project_id = $1`, [
      projectId,
    ]);
    add("project_membership", members.rowCount ?? 0);
    await client.query(`DELETE FROM project WHERE id = $1`, [projectId]);
    add("project", 1);
    for (const { id } of accounts.rows) {
      if ((await anonymizeIn(client, id)).outcome === "anonymized") anonymized += 1;
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { deleted, anonymized };
}

export interface TenantRow {
  id: string;
  name: string;
  status: string;
  /** Projects of the client, by name. */
  projects: ProjectRow[];
}

/** The client by id, or by name ignoring case (the name is unique so, ADR-0003). */
export async function findTenant(pool: pg.Pool, ref: string): Promise<TenantRow | undefined> {
  const byId = UUID.test(ref);
  const { rows } = await pool.query<Omit<TenantRow, "projects">>(
    `SELECT id, name, status FROM tenant WHERE ${byId ? "id = $1::uuid" : "lower(name) = lower($1)"}`,
    [ref],
  );
  const found = rows[0];
  if (!found) return undefined;
  const projects = await pool.query<ProjectRow>(
    `SELECT p.id, p.name, p.status, p.tenant_id AS "tenantId", $2::text AS "tenantName"
       FROM project p WHERE p.tenant_id = $1 ORDER BY lower(p.name)`,
    [found.id, found.name],
  );
  return { ...found, projects: projects.rows };
}

/**
 * Accounts with memberships of this client only (not Platform admins, not anonymized yet): deleting
 * its projects one by one anonymizes each of them with the last project it was a member of.
 */
export async function tenantAccountsToAnonymize(pool: pg.Pool, tenantId: string): Promise<number> {
  const { rows } = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM "user" u
      WHERE NOT u.is_platform_admin
        AND u.email NOT LIKE '%@${ANONYMIZED_DOMAIN}'
        AND EXISTS (SELECT 1 FROM project_membership m WHERE m.user_id = u.id AND m.tenant_id = $1)
        AND NOT EXISTS (SELECT 1 FROM project_membership m WHERE m.user_id = u.id AND m.tenant_id <> $1)`,
    [tenantId],
  );
  return rows[0]?.n ?? 0;
}

/**
 * Archives the client and all its projects (ADR-0003): nobody signs in, background work over live
 * projects leaves them alone while they are being deleted. Returns false if there is no such client.
 */
export async function archiveTenant(pool: pg.Pool, tenantId: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE tenant SET status = 'archived', updated_at = now() WHERE id = $1`,
    [tenantId],
  );
  await pool.query(
    `UPDATE project SET status = 'archived', updated_at = now() WHERE tenant_id = $1`,
    [tenantId],
  );
  return (rowCount ?? 0) > 0;
}

/**
 * Deletes the client row once it has no projects (ADR-0096): only `project` points to `tenant`.
 * The row lock waits for a project being created meanwhile, which then fails on its key.
 */
export async function eraseTenant(
  pool: pg.Pool,
  tenantId: string,
): Promise<"deleted" | "projects_left" | "not_found"> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(`SELECT id FROM tenant WHERE id = $1 FOR UPDATE`, [tenantId]);
    if (found.rowCount === 0) {
      await client.query("ROLLBACK");
      return "not_found";
    }
    const left = await client.query(`SELECT 1 FROM project WHERE tenant_id = $1 LIMIT 1`, [
      tenantId,
    ]);
    if ((left.rowCount ?? 0) > 0) {
      await client.query("ROLLBACK");
      return "projects_left";
    }
    await client.query(`DELETE FROM tenant WHERE id = $1`, [tenantId]);
    await client.query("COMMIT");
    return "deleted";
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export interface AccountRow {
  id: string;
  email: string;
  name: string;
  isPlatformAdmin: boolean;
  deactivatedAt: Date | null;
  memberships: { tenant: string; project: string; role: string }[];
  /** Not revoked yet: devices, sessions. Authored in all projects: visits, chat messages. */
  activeDevices: number;
  activeSessions: number;
  visits: number;
  chatMessages: number;
  /** Points of the location log in all projects, deleted by anonymization (ADR-0124 п. 11). */
  locationPoints: number;
}

/**
 * Points of the location log of an account in every project, project by project: the index
 * `(project_id, user_id, measured_at)` serves each lookup, and a former member is found too.
 */
const ACCOUNT_POINTS = `SELECT l.id FROM project p
  CROSS JOIN LATERAL (SELECT id FROM location_point x
                       WHERE x.project_id = p.id AND x.user_id = $1) l`;

/** The account with this email (ignoring case) and what anonymizing it touches; changes nothing. */
export async function findAccount(pool: pg.Pool, email: string): Promise<AccountRow | undefined> {
  const { rows } = await pool.query<Omit<AccountRow, "memberships" | "locationPoints">>(
    `SELECT u.id, u.email, u.name, u.is_platform_admin AS "isPlatformAdmin",
            u.deactivated_at AS "deactivatedAt",
            (SELECT count(*)::int FROM device d WHERE d.user_id = u.id AND d.revoked_at IS NULL)
              AS "activeDevices",
            (SELECT count(*)::int FROM auth_session s WHERE s.user_id = u.id AND s.revoked_at IS NULL)
              AS "activeSessions",
            (SELECT count(*)::int FROM visit v WHERE v.user_id = u.id) AS visits,
            (SELECT count(*)::int FROM chat_message c WHERE c.author_id = u.id) AS "chatMessages"
       FROM "user" u WHERE lower(u.email) = lower($1)`,
    [email],
  );
  const found = rows[0];
  if (!found) return undefined;
  const points = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM (${ACCOUNT_POINTS}) a`,
    [found.id],
  );
  const account = { ...found, locationPoints: points.rows[0]?.n ?? 0 };
  const memberships = await pool.query<AccountRow["memberships"][number]>(
    `SELECT t.name AS tenant, p.name AS project, m.role::text AS role
       FROM project_membership m
       JOIN project p ON p.id = m.project_id
       JOIN tenant t ON t.id = m.tenant_id
      WHERE m.user_id = $1
      ORDER BY t.name, p.name`,
    [account.id],
  );
  return { ...account, memberships: memberships.rows };
}

export interface ChatExportChat {
  id: string;
  kind: "direct" | "group" | "team" | "announcements";
  /**
   * As the apps name it: a group by its title, a direct chat by the other person, a team chat by
   * its supervisor; «Announcements» has no name.
   */
  name: string | null;
  /** Empty — no member row: the person wrote to the chat (a direct chat made by the other one). */
  joinedAt: Date | null;
  leftAt: Date | null;
  /** `seq` of the last message the person has read. */
  readSeq: number;
}

export interface ChatExportAttachment {
  id: string;
  kind: "photo" | "file";
  fileName: string;
  contentType: string;
  sizeBytes: number;
  storageKey: string;
  uploadedAt: Date | null;
  /** The object is gone: retention, or the message was deleted. */
  deletedAt: Date | null;
}

export interface ChatExportMessage {
  id: string;
  chatId: string;
  seq: number;
  createdAt: Date;
  text: string;
  /** `seq` of the message replied to, in the same chat; its text is someone else's data. */
  replyToSeq: number | null;
  entityKind: "outlet" | "visit" | "task" | null;
  entityId: string | null;
  deletedAt: Date | null;
  attachments: ChatExportAttachment[];
}

export interface ChatExport {
  chats: ChatExportChat[];
  messages: ChatExportMessage[];
}

/**
 * Chat data of a person in a project (ADR-0100 п. 10, ADR-0107): the chats they are or were a
 * member of or wrote to, and the messages they wrote with their attachments, in the order of
 * chats and numbers. Messages of other people are not included. Changes nothing; one snapshot,
 * so a message written meanwhile is either there with its chat and attachments or not at all.
 */
export async function chatExport(
  pool: pg.Pool,
  projectId: string,
  userId: string,
): Promise<ChatExport> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await chatExportIn(client, projectId, userId);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function chatExportIn(
  pool: pg.PoolClient,
  projectId: string,
  userId: string,
): Promise<ChatExport> {
  const chats = await pool.query<ChatExportChat>(
    `SELECT c.id, c.kind::text AS kind,
            CASE c.kind
              WHEN 'group' THEN c.title
              WHEN 'team' THEN s.name
              WHEN 'direct' THEN o.name
            END AS name,
            m.joined_at AS "joinedAt", m.left_at AS "leftAt",
            coalesce(m.read_seq, 0)::int AS "readSeq"
       FROM chat c
       LEFT JOIN chat_member m ON m.chat_id = c.id AND m.user_id = $2
       LEFT JOIN "user" s ON s.id = c.team_supervisor_id
       LEFT JOIN "user" o
         ON o.id = CASE WHEN c.direct_user_a = $2 THEN c.direct_user_b ELSE c.direct_user_a END
      WHERE c.project_id = $1
        AND (m.id IS NOT NULL
             OR EXISTS (SELECT 1 FROM chat_message x
                         WHERE x.project_id = $1 AND x.chat_id = c.id AND x.author_id = $2))
      ORDER BY c.created_at, c.id`,
    [projectId, userId],
  );
  const messages = await pool.query<Omit<ChatExportMessage, "attachments">>(
    `SELECT x.id, x.chat_id AS "chatId", x.seq::int AS seq, x.created_at AS "createdAt", x.text,
            r.seq::int AS "replyToSeq", x.entity_kind::text AS "entityKind",
            x.entity_id AS "entityId", x.deleted_at AS "deletedAt"
       FROM chat_message x
       JOIN chat c ON c.id = x.chat_id
       LEFT JOIN chat_message r ON r.id = x.reply_to_id
      WHERE x.project_id = $1 AND x.author_id = $2
      ORDER BY c.created_at, c.id, x.seq`,
    [projectId, userId],
  );
  const attachments = await pool.query<ChatExportAttachment & { messageId: string }>(
    `SELECT a.id, a.message_id AS "messageId", a.kind::text AS kind, a.file_name AS "fileName",
            a.content_type AS "contentType", a.size_bytes AS "sizeBytes",
            a.storage_key AS "storageKey", a.uploaded_at AS "uploadedAt",
            a.deleted_at AS "deletedAt"
       FROM chat_attachment a
       JOIN chat_message x ON x.id = a.message_id
      WHERE a.project_id = $1 AND x.project_id = $1 AND x.author_id = $2
      ORDER BY a.message_id, a.position`,
    [projectId, userId],
  );
  const byMessage = new Map<string, ChatExportAttachment[]>();
  for (const { messageId, ...a } of attachments.rows) {
    const list = byMessage.get(messageId) ?? [];
    list.push(a);
    byMessage.set(messageId, list);
  }
  return {
    chats: chats.rows,
    messages: messages.rows.map((m) => ({ ...m, attachments: byMessage.get(m.id) ?? [] })),
  };
}

export interface LocationExportPoint {
  id: string;
  /** Time of the measurement, corrected by the clock skew of the device (ADR-0124 п. 6). */
  measuredAt: Date;
  source: string;
  lat: number;
  lon: number;
  accuracyM: number;
  /** Device minus server, ms, at the upload. */
  clockSkewMs: number;
  visitId: string | null;
  receivedAt: Date;
}

/**
 * Points of the location log of a person in a project (ADR-0124 п. 11), by the time of the
 * measurement: all that retention has kept. Changes nothing.
 */
export async function locationExport(
  pool: pg.Pool,
  projectId: string,
  userId: string,
): Promise<LocationExportPoint[]> {
  const { rows } = await pool.query<LocationExportPoint>(
    `SELECT id, measured_at AS "measuredAt", source, lat, lon, accuracy_m AS "accuracyM",
            clock_skew_ms::float8 AS "clockSkewMs", visit_id AS "visitId",
            received_at AS "receivedAt"
       FROM location_point
      WHERE project_id = $1 AND user_id = $2
      ORDER BY measured_at, id`,
    [projectId, userId],
  );
  return rows;
}

/**
 * Points of the location log of an account that arrived after its anonymization (ADR-0124 п. 11):
 * an access token of its phone stays valid up to 15 minutes after the revocation, and a batch begun
 * before the anonymization commits after it. Deletes them; only for an anonymized account.
 */
export async function deleteLatePoints(pool: pg.Pool, userId: string): Promise<number> {
  const result = await pool.query(
    `DELETE FROM location_point
      WHERE id IN (${ACCOUNT_POINTS})
        AND EXISTS (SELECT 1 FROM "user" u WHERE u.id = $1 AND u.email ~ $2)`,
    [userId, ANONYMIZED_EMAIL.source],
  );
  return result.rowCount ?? 0;
}

export type AnonymizeResult =
  | { outcome: "anonymized"; number: number; name: string }
  | { outcome: "already" | "platform_admin" | "not_found" };

/**
 * Anonymizes an account in one transaction (ADR-0091 п. 5, В4): the name becomes «Former employee
 * N», the email `former-employee-N@anonymized.invalid` (the address is free again), no password,
 * deactivated, every device and session revoked, copies of database keys deleted; marts rebuild
 * the name (`rpt_enqueue_account_changed`). Visits, answers and photos stay: they are the client's
 * data for its reports. Chat messages stay too (ADR-0100 п. 10): chats show the author's name from
 * the account, so they show «Former employee N» with nothing else to change. Points of the location
 * log are deleted, not kept (ADR-0124 п. 11): without the person the client has no use for them,
 * and they would point back to the person.
 */
export async function anonymizeAccount(pool: pg.Pool, userId: string): Promise<AnonymizeResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await anonymizeIn(client, userId);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function anonymizeIn(client: pg.PoolClient, userId: string): Promise<AnonymizeResult> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [ANONYMIZE_LOCK]);
  const { rows } = await client.query<{ email: string; is_platform_admin: boolean }>(
    `SELECT email, is_platform_admin FROM "user" WHERE id = $1 FOR UPDATE`,
    [userId],
  );
  const account = rows[0];
  if (!account) return { outcome: "not_found" };
  if (ANONYMIZED_EMAIL.test(account.email)) return { outcome: "already" };
  if (account.is_platform_admin) return { outcome: "platform_admin" };

  const last = await client.query<{ n: number | null }>(
    `SELECT max(substring(email FROM '^former-employee-(\\d+)@')::int) AS n
       FROM "user" WHERE email LIKE 'former-employee-%@${ANONYMIZED_DOMAIN}'`,
  );
  const number = (last.rows[0]?.n ?? 0) + 1;
  const name = `Former employee ${number}`;
  await client.query(
    `UPDATE "user"
        SET name = $2, email = $3, password_hash = NULL,
            deactivated_at = coalesce(deactivated_at, now()), updated_at = now()
      WHERE id = $1`,
    [userId, name, `former-employee-${number}@${ANONYMIZED_DOMAIN}`],
  );
  await client.query(
    `UPDATE device SET revoked_at = now(), updated_at = now()
      WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
  // ADR-0116 п. 12: push tokens and notification settings are data of the device.
  await client.query(
    `UPDATE device
        SET push_token = NULL, push_platform = NULL, push_locale = NULL,
            push_token_updated_at = NULL, push_prefs = '{}'
      WHERE user_id = $1 AND (push_token IS NOT NULL OR push_prefs <> '{}')`,
    [userId],
  );
  await client.query(
    `UPDATE auth_session SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
  await client.query(`DELETE FROM db_key_copy WHERE user_id = $1`, [userId]);
  await client.query(`DELETE FROM location_point WHERE id IN (${ACCOUNT_POINTS})`, [userId]);
  await client.query(`SELECT rpt_enqueue_account_changed($1)`, [userId]);
  return { outcome: "anonymized", number, name };
}
