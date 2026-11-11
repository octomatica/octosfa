// The API key of a project for a connector (task O.5, RFC-7 «Справочники: загрузка», «Права и
// безопасность», ADR-0132 п. 1, 2): `sfa_` and 32 random bytes in base64url, shown once. Only its
// SHA-256 is stored: a key of 256 random bits needs no slow hash (argon2 protects guessable
// passwords). The plain key never reaches the database, a log line or Sentry.
import { createHash, randomBytes } from "node:crypto";
import { type AppDatabase, sql, type Transaction } from "@sfa/db";

const PREFIX = "sfa_";
/** `sfa_` and 43 base64url characters (32 bytes). */
const KEY_SHAPE = /^sfa_[A-Za-z0-9_-]{43}$/;
/** Characters of the key shown in the admin and the access log: `sfa_` and 8 of the secret. */
const SHOWN = PREFIX.length + 8;

export const newApiKey = (): string => `${PREFIX}${randomBytes(32).toString("base64url")}`;
export const apiKeyHash = (key: string): Buffer => createHash("sha256").update(key).digest();
export const apiKeyPrefix = (key: string): string => key.slice(0, SHOWN);
/** Has the shape of a key: anything else is refused without a database lookup. */
export const isApiKeyShape = (value: string): boolean => KEY_SHAPE.test(value);

export interface ApiKeyInfo {
  id: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}

interface KeyRow extends Record<string, unknown> {
  id: string;
  prefix: string;
  created_at: Date | string;
  last_used_at: Date | string | null;
}

const info = (r: KeyRow): ApiKeyInfo => ({
  id: r.id,
  prefix: r.prefix,
  createdAt: new Date(r.created_at),
  lastUsedAt: r.last_used_at === null ? null : new Date(r.last_used_at),
});

/** The live key of the project of the transaction's context, if any. */
export async function liveKey(tx: Transaction): Promise<ApiKeyInfo | undefined> {
  const rows = await tx.execute<KeyRow>(
    sql`SELECT id, prefix, created_at, last_used_at FROM project_api_key WHERE revoked_at IS NULL`,
  );
  const row = rows.rows[0];
  return row && info(row);
}

/**
 * Issues a key for the project of the context, revoking the live one in the same transaction. Two
 * issues of one project wait for each other (an advisory lock), so the second does not fail on the
 * unique index of live keys. The key is returned once and never stored.
 */
export async function issueKey(
  tx: Transaction,
  ctx: { tenantId: string; projectId: string },
  createdBy: string,
): Promise<{ key: string; info: ApiKeyInfo; revoked: string | undefined }> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`project_api_key:${ctx.projectId}`}, 0))`,
  );
  const revoked = await tx.execute<{ id: string }>(
    sql`UPDATE project_api_key SET revoked_at = now() WHERE revoked_at IS NULL RETURNING id`,
  );
  const key = newApiKey();
  const rows = await tx.execute<KeyRow>(
    sql`INSERT INTO project_api_key (tenant_id, project_id, key_hash, prefix, created_by)
        VALUES (${ctx.tenantId}, ${ctx.projectId}, ${apiKeyHash(key)}, ${apiKeyPrefix(key)},
                ${createdBy})
        RETURNING id, prefix, created_at, last_used_at`,
  );
  const row = rows.rows[0];
  if (!row) throw new Error("project_api_key: insert returned no row");
  return { key, info: info(row), revoked: revoked.rows[0]?.id };
}

/** Revokes the live key of the project of the context: its id, or none. */
export async function revokeKey(tx: Transaction): Promise<string | undefined> {
  const rows = await tx.execute<{ id: string }>(
    sql`UPDATE project_api_key SET revoked_at = now() WHERE revoked_at IS NULL RETURNING id`,
  );
  return rows.rows[0]?.id;
}

export interface FoundKey {
  id: string;
  tenantId: string;
  projectId: string;
}

/** The live key with this hash in any project, without a context (ADR-0132 п. 2). */
export async function findKey(db: AppDatabase, hash: Buffer): Promise<FoundKey | undefined> {
  const rows = await db.withContext({}, (tx) =>
    tx.execute<{ id: string; tenant_id: string; project_id: string }>(
      sql`SELECT id, tenant_id, project_id FROM project_api_key_lookup(${hash})`,
    ),
  );
  const row = rows.rows[0];
  return row && { id: row.id, tenantId: row.tenant_id, projectId: row.project_id };
}

/**
 * Notes a use of the key (`last_used_at`) and reads its prefix; none — revoked meanwhile. The
 * caller decides how often (ADR-0132 п. 6).
 */
export async function touchKey(tx: Transaction, id: string, at: Date): Promise<string | undefined> {
  const rows = await tx.execute<{ prefix: string }>(
    sql`UPDATE project_api_key SET last_used_at = ${at.toISOString()}
         WHERE id = ${id} AND revoked_at IS NULL
        RETURNING prefix`,
  );
  return rows.rows[0]?.prefix;
}
