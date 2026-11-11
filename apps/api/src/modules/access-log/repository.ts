// SQL of the access log (ADR-0085). Appending runs as sfa_app inside the transaction of the access;
// reading, the status of a response and the cleanup run as sfa_platform, which alone may read the
// journal (migration 0036). Names come from `user`, `tenant` and `project`, which sfa_platform reads.
import {
  ACCESS_LOG_RETENTION_MONTHS,
  type Transaction as AppTransaction,
  type SQL,
  sql,
} from "@sfa/db";
import type { PlatformDatabase } from "@sfa/db/platform";

export interface NewEntry {
  requestKey: string;
  requestId: string;
  /** Platform admin; empty — the request of a connector, with its API key (ADR-0133 п. 5). */
  userId: string | null;
  apiKeyId: string | null;
  apiKeyPrefix: string | null;
  tenantId: string;
  projectId: string | null;
  method: string;
  route: string;
}

/** Once per request, client and project; a later transaction of the same request adds nothing. */
export async function appendEntry(tx: AppTransaction, e: NewEntry): Promise<void> {
  await tx.execute(
    sql`INSERT INTO platform_access_log
          (request_key, request_id, user_id, api_key_id, api_key_prefix, tenant_id, project_id,
           method, route)
        VALUES (${e.requestKey}, ${e.requestId}, ${e.userId}, ${e.apiKeyId}, ${e.apiKeyPrefix},
                ${e.tenantId}, ${e.projectId}, ${e.method}, ${e.route})
        ON CONFLICT DO NOTHING`,
  );
}

/** Sets the status of the response on the rows of a request that have none yet. */
export async function setStatus(
  db: PlatformDatabase,
  requestKey: string,
  status: number,
): Promise<void> {
  await db.transaction((tx) =>
    tx.execute(
      sql`UPDATE platform_access_log SET status = ${status}
           WHERE request_key = ${requestKey} AND status IS NULL`,
    ),
  );
}

export interface EntryFilter {
  userId?: string | undefined;
  tenantId?: string | undefined;
  /** Inclusive. */
  from?: Date | undefined;
  /** Exclusive. */
  to?: Date | undefined;
}

export interface Entry {
  id: string;
  at: Date;
  /** Empty: the request of a connector, see `apiKey`. */
  user: { id: string; name: string | null; email: string | null } | null;
  /** The API key of a connector's request (ADR-0133 п. 5); empty — a Platform admin's request. */
  apiKey: { id: string; prefix: string } | null;
  tenant: { id: string; name: string | null };
  project: { id: string; name: string | null } | null;
  method: string;
  route: string;
  status: number | null;
  requestId: string;
}

interface EntryRow extends Record<string, unknown> {
  id: string;
  at: Date | string;
  user_id: string | null;
  api_key_id: string | null;
  api_key_prefix: string | null;
  user_name: string | null;
  user_email: string | null;
  tenant_id: string;
  tenant_name: string | null;
  project_id: string | null;
  project_name: string | null;
  method: string;
  route: string;
  status: number | null;
  request_id: string;
}

const toEntry = (r: EntryRow): Entry => ({
  id: r.id,
  at: new Date(r.at),
  user: r.user_id ? { id: r.user_id, name: r.user_name, email: r.user_email } : null,
  apiKey: r.api_key_id && r.api_key_prefix ? { id: r.api_key_id, prefix: r.api_key_prefix } : null,
  tenant: { id: r.tenant_id, name: r.tenant_name },
  project: r.project_id ? { id: r.project_id, name: r.project_name } : null,
  method: r.method,
  route: r.route,
  status: r.status,
  requestId: r.request_id,
});

/**
 * Newest first, `limit` rows after the row `after` (the cursor of the previous page). The client and
 * project may be gone (their data deleted on request): their names are then empty.
 */
export async function listEntries(
  db: PlatformDatabase,
  filter: EntryFilter,
  page: { limit: number; after?: string | undefined },
): Promise<Entry[]> {
  const where: SQL[] = [];
  if (filter.userId) where.push(sql`l.user_id = ${filter.userId}`);
  if (filter.tenantId) where.push(sql`l.tenant_id = ${filter.tenantId}`);
  if (filter.from) where.push(sql`l.at >= ${filter.from.toISOString()}`);
  if (filter.to) where.push(sql`l.at < ${filter.to.toISOString()}`);
  // A cursor row deleted by the cleanup meanwhile compares to NULL: the page is empty, as if the
  // journal ended there.
  if (page.after) {
    where.push(
      sql`(l.at, l.id) < (SELECT c.at, c.id FROM platform_access_log c WHERE c.id = ${page.after})`,
    );
  }
  const condition = where.length > 0 ? sql`WHERE ${sql.join(where, sql` AND `)}` : sql``;
  const rows = await db.transaction(
    async (tx) =>
      (
        await tx.execute<EntryRow>(
          sql`SELECT l.id, l.at, l.user_id, u.name AS user_name, u.email AS user_email,
                     l.api_key_id, l.api_key_prefix, l.tenant_id, t.name AS tenant_name,
                     l.project_id, p.name AS project_name,
                     l.method, l.route, l.status, l.request_id
                FROM platform_access_log l
                LEFT JOIN "user" u ON u.id = l.user_id
                LEFT JOIN tenant t ON t.id = l.tenant_id
                LEFT JOIN project p ON p.id = l.project_id
                ${condition}
               ORDER BY l.at DESC, l.id DESC
               LIMIT ${page.limit}`,
        )
      ).rows,
  );
  return rows.map(toEntry);
}

/** Platform admins, active or not, for the filter of the Access log page. */
export async function listAdmins(
  db: PlatformDatabase,
): Promise<{ id: string; name: string; email: string }[]> {
  return db.transaction(
    async (tx) =>
      (
        await tx.execute<{ id: string; name: string; email: string }>(
          sql`SELECT id, name, email FROM "user" WHERE is_platform_admin ORDER BY lower(name), id`,
        )
      ).rows,
  );
}

/** Deletes the rows past the retention period (the policy allows nothing younger); their count. */
export async function deleteExpired(db: PlatformDatabase): Promise<number> {
  return db.transaction(
    async (tx) =>
      (
        await tx.execute(
          sql`DELETE FROM platform_access_log
              WHERE at < now() - make_interval(months => ${ACCESS_LOG_RETENTION_MONTHS})`,
        )
      ).rowCount ?? 0,
  );
}
