// Tables of `auth` through the sfa_platform pool (ADR-0001): sign-in lookup, devices, sessions,
// refresh tokens, operator commands. Nothing else in the API touches these tables.
import {
  and,
  authSession,
  type ConnectionConfig,
  desc,
  device,
  eq,
  inArray,
  isNull,
  type PoolOptions,
  projectMembership,
  refreshToken,
  sql,
  user,
} from "@sfa/db";
import { createPlatformDatabase, type PlatformDatabase, type Transaction } from "@sfa/db/platform";
import type { App, Membership } from "./roles.ts";

export type { PlatformDatabase as AuthDatabase, Transaction };

/** Pool of `auth` (sfa_platform, DATABASE_URL_PLATFORM). */
export function openAuthDatabase(
  config: ConnectionConfig,
  options?: PoolOptions,
): PlatformDatabase {
  return createPlatformDatabase(config, options);
}

export interface Account {
  id: string;
  email: string;
  name: string;
  isPlatformAdmin: boolean;
  passwordHash: string | null;
  /** ADR-0038: set — the account is deactivated. */
  deactivatedAt: Date | null;
}

const accountColumns = {
  id: user.id,
  email: user.email,
  name: user.name,
  isPlatformAdmin: user.isPlatformAdmin,
  passwordHash: user.passwordHash,
  deactivatedAt: user.deactivatedAt,
};

/** Email is unique case-insensitively (index on lower(email)). */
export async function findAccountByEmail(tx: Transaction, email: string) {
  const [row] = await tx
    .select(accountColumns)
    .from(user)
    .where(sql`lower(${user.email}) = lower(${email})`);
  return row as Account | undefined;
}

export async function findAccount(tx: Transaction, id: string) {
  const [row] = await tx.select(accountColumns).from(user).where(eq(user.id, id));
  return row as Account | undefined;
}

export function membershipsOf(tx: Transaction, userId: string): Promise<Membership[]> {
  return tx
    .select({
      tenantId: projectMembership.tenantId,
      projectId: projectMembership.projectId,
      role: projectMembership.role,
    })
    .from(projectMembership)
    .where(eq(projectMembership.userId, userId))
    .orderBy(projectMembership.projectId);
}

export interface DeviceInfo {
  deviceId: string;
  model: string;
  osVersion: string;
  appVersion: string;
}

/**
 * One row per user and app installation: a repeated sign-in updates model and versions and clears
 * a revocation (ADR-0038: the password proves the device is back with its owner).
 */
export async function upsertDevice(tx: Transaction, userId: string, info: DeviceInfo) {
  const values = {
    model: info.model,
    osVersion: info.osVersion,
    appVersion: info.appVersion,
    revokedAt: null,
  };
  const [row] = await tx
    .insert(device)
    .values({ userId, clientDeviceId: info.deviceId, ...values })
    .onConflictDoUpdate({
      target: [device.userId, device.clientDeviceId],
      set: {
        ...values,
        // Another build signed in: what the previous one understood no longer holds, and a build
        // before task 3.8 never reports it (ADR-0044 п. 5). The next pull of a later build sets it.
        maxSchemaVersion: sql`CASE WHEN ${device.appVersion} IS DISTINCT FROM excluded.app_version THEN NULL ELSE ${device.maxSchemaVersion} END`,
        updatedAt: sql`now()`,
      },
    })
    .returning({ id: device.id });
  if (!row) throw new Error("device upsert returned no row");
  return row.id;
}

export async function createSession(
  tx: Transaction,
  userId: string,
  app: App,
  deviceId: string | null,
) {
  const [row] = await tx
    .insert(authSession)
    .values({ userId, app, deviceId })
    .returning({ id: authSession.id });
  if (!row) throw new Error("session insert returned no row");
  return row.id;
}

export async function insertRefreshToken(
  tx: Transaction,
  sessionId: string,
  tokenHash: string,
  expiresAt: Date,
  /** The token this one is issued in exchange for (ADR-0014); null at sign-in. */
  parentId: string | null,
) {
  await tx.insert(refreshToken).values({ sessionId, tokenHash, expiresAt, parentId });
}

export interface LockedRefreshToken {
  tokenId: string;
  expiresAt: Date;
  usedAt: Date | null;
  voidedAt: Date | null;
  sessionId: string;
  userId: string;
  app: App;
  deviceId: string | null;
  revokedAt: Date | null;
  /** Revocation of the session's device (ADR-0038); null for admin sessions. */
  deviceRevokedAt: Date | null;
}

/**
 * The token row with its session, both locked until the end of the transaction. Lock order of
 * every path with a refresh token is "session, then tokens" (ADR-0014): the session is found
 * without a lock, locked, and only then the token is locked and read. All refreshes and sign-outs
 * of one session therefore run one after another and cannot fork its chain.
 */
export async function lockRefreshToken(
  tx: Transaction,
  tokenHash: string,
): Promise<LockedRefreshToken | undefined> {
  const [found] = await tx
    .select({ sessionId: refreshToken.sessionId })
    .from(refreshToken)
    .where(eq(refreshToken.tokenHash, tokenHash));
  if (!found) return undefined;
  const [session] = await tx
    .select({
      userId: authSession.userId,
      app: authSession.app,
      deviceId: authSession.deviceId,
      revokedAt: authSession.revokedAt,
    })
    .from(authSession)
    .where(eq(authSession.id, found.sessionId))
    .for("update");
  const [token] = await tx
    .select({
      tokenId: refreshToken.id,
      expiresAt: refreshToken.expiresAt,
      usedAt: refreshToken.usedAt,
      voidedAt: refreshToken.voidedAt,
    })
    .from(refreshToken)
    .where(eq(refreshToken.tokenHash, tokenHash))
    .for("update");
  if (!session || !token) return undefined;
  const deviceRevokedAt = session.deviceId ? await deviceRevocation(tx, session.deviceId) : null;
  return { ...token, ...session, deviceRevokedAt, sessionId: found.sessionId };
}

async function deviceRevocation(tx: Transaction, deviceId: string): Promise<Date | null> {
  const [row] = await tx
    .select({ revokedAt: device.revokedAt })
    .from(device)
    .where(eq(device.id, deviceId));
  return row?.revokedAt ?? null;
}

/**
 * Head of the session's chain: its last issued token, neither used nor voided (ADR-0014), locked.
 * Call only with the session locked (`lockRefreshToken`).
 */
export async function lockChainHead(tx: Transaction, sessionId: string) {
  const [row] = await tx
    .select({ id: refreshToken.id, parentId: refreshToken.parentId })
    .from(refreshToken)
    .where(
      and(
        eq(refreshToken.sessionId, sessionId),
        isNull(refreshToken.usedAt),
        isNull(refreshToken.voidedAt),
      ),
    )
    .orderBy(desc(refreshToken.createdAt), desc(refreshToken.id))
    .limit(1)
    .for("update");
  return row;
}

export async function markRefreshTokenUsed(tx: Transaction, tokenId: string, at: Date) {
  await tx.update(refreshToken).set({ usedAt: at }).where(eq(refreshToken.id, tokenId));
}

export async function voidRefreshToken(tx: Transaction, tokenId: string, at: Date) {
  await tx.update(refreshToken).set({ voidedAt: at }).where(eq(refreshToken.id, tokenId));
}

/**
 * Revokes the live sessions selected by `scope`; returns their ids. The sessions are locked in
 * `id` order first, so two revocations of overlapping sets cannot deadlock (ADR-0014).
 */
export async function revokeSessions(
  tx: Transaction,
  scope: { sessionId: string } | { deviceId: string } | { userId: string; app?: App },
  at: Date,
): Promise<string[]> {
  const where =
    "sessionId" in scope
      ? eq(authSession.id, scope.sessionId)
      : "deviceId" in scope
        ? eq(authSession.deviceId, scope.deviceId)
        : scope.app
          ? and(eq(authSession.userId, scope.userId), eq(authSession.app, scope.app))
          : eq(authSession.userId, scope.userId);
  const locked = await tx
    .select({ id: authSession.id })
    .from(authSession)
    .where(and(where, isNull(authSession.revokedAt)))
    .orderBy(authSession.id)
    .for("update");
  const ids = locked.map((r) => r.id);
  if (ids.length === 0) return [];
  await tx.update(authSession).set({ revokedAt: at }).where(inArray(authSession.id, ids));
  return ids;
}

/**
 * Raw SQL on purpose: drizzle lists every column (`DEFAULT` for omitted ones), and sfa_platform may
 * insert only these four columns of `user`.
 */
export async function createAccount(
  tx: Transaction,
  values: { email: string; name: string; isPlatformAdmin: boolean; passwordHash: string },
) {
  const { rows } = await tx.execute<{ id: string }>(
    sql`INSERT INTO "user" (email, name, is_platform_admin, password_hash)
        VALUES (${values.email}, ${values.name}, ${values.isPlatformAdmin}, ${values.passwordHash})
        RETURNING id`,
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("user insert returned no row");
  return id;
}

/**
 * ADR-0038: `at` deactivates an active account, null reactivates a deactivated one. Returns whether
 * the row changed: of two concurrent deactivations only the first sets the date.
 */
export async function setDeactivatedAt(tx: Transaction, userId: string, at: Date | null) {
  const rows = await tx
    .update(user)
    .set({ deactivatedAt: at, updatedAt: sql`now()` })
    .where(
      and(
        eq(user.id, userId),
        at ? isNull(user.deactivatedAt) : sql`${user.deactivatedAt} IS NOT NULL`,
      ),
    )
    .returning({ id: user.id });
  return rows.length > 0;
}

export interface DeviceRow {
  id: string;
  model: string;
  osVersion: string;
  appVersion: string;
  /** Last sign-in from the device (the row is updated on every one). */
  updatedAt: Date;
  revokedAt: Date | null;
}

/** Devices of a user, most recent sign-in first. */
export function devicesOf(tx: Transaction, userId: string): Promise<DeviceRow[]> {
  return tx
    .select({
      id: device.id,
      model: device.model,
      osVersion: device.osVersion,
      appVersion: device.appVersion,
      updatedAt: device.updatedAt,
      revokedAt: device.revokedAt,
    })
    .from(device)
    .where(eq(device.userId, userId))
    .orderBy(desc(device.updatedAt), device.id);
}

/**
 * Marks the device of `userId` revoked (ADR-0038); returns whether such a device exists. An already
 * revoked device keeps its first revocation time.
 */
export async function revokeDevice(
  tx: Transaction,
  userId: string,
  deviceId: string,
  at: Date,
): Promise<{ found: boolean; revokedAt: Date | null }> {
  const [row] = await tx
    .select({ revokedAt: device.revokedAt })
    .from(device)
    .where(and(eq(device.id, deviceId), eq(device.userId, userId)))
    .for("update");
  if (!row) return { found: false, revokedAt: null };
  if (row.revokedAt) return { found: true, revokedAt: row.revokedAt };
  await tx.update(device).set({ revokedAt: at }).where(eq(device.id, deviceId));
  return { found: true, revokedAt: null };
}

export async function setPasswordHash(tx: Transaction, userId: string, passwordHash: string) {
  await tx.update(user).set({ passwordHash, updatedAt: sql`now()` }).where(eq(user.id, userId));
}

/**
 * Keeps the version the app of the session reported (ADR-0044 п. 5) on its device; the row is not
 * written when nothing changed. `updated_at` stays the last sign-in.
 */
export async function noteDeviceVersion(
  tx: Transaction,
  sessionId: string,
  appVersion: string,
  maxSchemaVersion: number | null,
) {
  await tx
    .update(device)
    .set({ appVersion, maxSchemaVersion })
    .where(
      and(
        sql`${device.id} = (SELECT ${authSession.deviceId} FROM ${authSession} WHERE ${authSession.id} = ${sessionId})`,
        sql`(${device.appVersion}, ${device.maxSchemaVersion}) IS DISTINCT FROM (${appVersion}, ${maxSchemaVersion}::integer)`,
      ),
    );
}

export interface OutdatedDeviceRow {
  id: string;
  userId: string;
  userName: string;
  model: string;
  appVersion: string;
  maxSchemaVersion: number | null;
}

/**
 * Devices in use in the project whose app does not understand `schemaVersion` (ADR-0044 п. 6):
 * a mobile member's device that is not revoked, of an active user, with a live refresh token. Not
 * reported yet — version 1.
 */
export function outdatedDevicesOf(
  tx: Transaction,
  projectId: string,
  schemaVersion: number,
  mobileRoles: readonly string[],
  at: Date,
): Promise<OutdatedDeviceRow[]> {
  const live = tx
    .select({ one: sql`1` })
    .from(authSession)
    .innerJoin(refreshToken, eq(refreshToken.sessionId, authSession.id))
    .where(
      and(
        eq(authSession.deviceId, device.id),
        isNull(authSession.revokedAt),
        isNull(refreshToken.usedAt),
        isNull(refreshToken.voidedAt),
        sql`${refreshToken.expiresAt} > ${at}`,
      ),
    );
  return tx
    .select({
      id: device.id,
      userId: device.userId,
      userName: user.name,
      model: device.model,
      appVersion: device.appVersion,
      maxSchemaVersion: device.maxSchemaVersion,
    })
    .from(device)
    .innerJoin(user, eq(user.id, device.userId))
    .innerJoin(
      projectMembership,
      and(
        eq(projectMembership.userId, device.userId),
        eq(projectMembership.projectId, projectId),
        inArray(projectMembership.role, mobileRoles as ("field_worker" | "supervisor")[]),
      ),
    )
    .where(
      and(
        isNull(device.revokedAt),
        isNull(user.deactivatedAt),
        sql`coalesce(${device.maxSchemaVersion}, 1) < ${schemaVersion}`,
        sql`EXISTS (${live})`,
      ),
    )
    .orderBy(user.name, device.id);
}
