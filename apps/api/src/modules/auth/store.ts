// Tables of `auth` through the sfa_platform pool (ADR-0001): sign-in lookup, devices, sessions,
// refresh tokens, operator commands. Nothing else in the API touches these tables.
import {
  and,
  authSession,
  type ConnectionConfig,
  dbKeyCopy,
  desc,
  device,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  or,
  type PoolOptions,
  type PushPrefs,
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

/** ADR-0051 п. 9: the user screens rename an account; returns whether such an account exists. */
export async function setAccountName(tx: Transaction, userId: string, name: string) {
  const rows = await tx
    .update(user)
    .set({ name, updatedAt: sql`now()` })
    .where(eq(user.id, userId))
    .returning({ id: user.id });
  return rows.length > 0;
}

export interface StoredKeyCopy {
  nonce: Buffer;
  ciphertext: Buffer;
  seenAt: Date;
  /** Revocation of the device the copy was saved from (ADR-0038). */
  deviceRevokedAt: Date | null;
  /** Deactivation of the user (ADR-0038). */
  userDeactivatedAt: Date | null;
}

/**
 * Saves the copy of `(dbId, userId)` from `deviceId` (ADR-0042 п. 1): a repeated save overwrites it
 * and moves it to the device; other copies of the user on that device go (one database per
 * installation). Returns how many of those were deleted.
 */
export async function saveKeyCopy(
  tx: Transaction,
  values: { dbId: string; userId: string; deviceId: string; nonce: Buffer; ciphertext: Buffer },
  at: Date,
): Promise<number> {
  const replaced = await tx
    .delete(dbKeyCopy)
    .where(
      and(
        eq(dbKeyCopy.userId, values.userId),
        eq(dbKeyCopy.deviceId, values.deviceId),
        sql`${dbKeyCopy.dbId} <> ${values.dbId}`,
      ),
    )
    .returning({ id: dbKeyCopy.id });
  const content = {
    deviceId: values.deviceId,
    nonce: values.nonce,
    ciphertext: values.ciphertext,
    seenAt: at,
    updatedAt: at,
  };
  await tx
    .insert(dbKeyCopy)
    .values({ dbId: values.dbId, userId: values.userId, ...content })
    .onConflictDoUpdate({ target: [dbKeyCopy.dbId, dbKeyCopy.userId], set: content });
  return replaced.length;
}

export async function findKeyCopy(
  tx: Transaction,
  dbId: string,
  userId: string,
): Promise<StoredKeyCopy | undefined> {
  const [row] = await tx
    .select({
      nonce: dbKeyCopy.nonce,
      ciphertext: dbKeyCopy.ciphertext,
      seenAt: dbKeyCopy.seenAt,
      deviceRevokedAt: device.revokedAt,
      userDeactivatedAt: user.deactivatedAt,
    })
    .from(dbKeyCopy)
    .innerJoin(device, eq(device.id, dbKeyCopy.deviceId))
    .innerJoin(user, eq(user.id, dbKeyCopy.userId))
    .where(and(eq(dbKeyCopy.dbId, dbId), eq(dbKeyCopy.userId, userId)));
  return row;
}

/**
 * Is there a copy of database `dbId` another user could still get (ADR-0042 п. 8): device not
 * revoked, seen after `staleBefore`, user not deactivated? Such a database is not deleted.
 */
export async function otherUserHasKeyCopy(
  tx: Transaction,
  dbId: string,
  userId: string,
  staleBefore: Date,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: dbKeyCopy.id })
    .from(dbKeyCopy)
    .innerJoin(device, eq(device.id, dbKeyCopy.deviceId))
    .innerJoin(user, eq(user.id, dbKeyCopy.userId))
    .where(
      and(
        eq(dbKeyCopy.dbId, dbId),
        sql`${dbKeyCopy.userId} <> ${userId}`,
        gt(dbKeyCopy.seenAt, staleBefore),
        isNull(device.revokedAt),
        isNull(user.deactivatedAt),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** A sign-in or refresh from the device (ADR-0042 п. 5): its copies of the user stay alive. */
export async function touchKeyCopies(tx: Transaction, userId: string, deviceId: string, at: Date) {
  await tx
    .update(dbKeyCopy)
    .set({ seenAt: at })
    .where(and(eq(dbKeyCopy.userId, userId), eq(dbKeyCopy.deviceId, deviceId)));
}

/** Deletes the copies saved from the device (it is revoked, ADR-0038 п. 9); returns their number. */
export async function deleteKeyCopiesOfDevice(tx: Transaction, deviceId: string): Promise<number> {
  const rows = await tx
    .delete(dbKeyCopy)
    .where(eq(dbKeyCopy.deviceId, deviceId))
    .returning({ id: dbKeyCopy.id });
  return rows.length;
}

/**
 * Retention of ADR-0042 п. 5: copies not seen since `staleBefore`, and copies of users deactivated
 * before `deactivatedBefore` (their upload window is over). Returns the number of each.
 */
export async function deleteExpiredKeyCopies(
  tx: Transaction,
  staleBefore: Date,
  deactivatedBefore: Date,
): Promise<{ stale: number; deactivated: number }> {
  const deactivatedUsers = tx
    .select({ id: user.id })
    .from(user)
    .where(lte(user.deactivatedAt, deactivatedBefore));
  const rows = await tx
    .delete(dbKeyCopy)
    .where(or(lte(dbKeyCopy.seenAt, staleBefore), inArray(dbKeyCopy.userId, deactivatedUsers)))
    .returning({ seenAt: dbKeyCopy.seenAt });
  const stale = rows.filter((r) => r.seenAt <= staleBefore).length;
  return { stale, deactivated: rows.length - stale };
}

/** Device of a session and its revocation; undefined for an admin session. */
export async function deviceOfSession(
  tx: Transaction,
  sessionId: string,
): Promise<{ id: string; revokedAt: Date | null } | undefined> {
  const [row] = await tx
    .select({ id: device.id, revokedAt: device.revokedAt })
    .from(authSession)
    .innerJoin(device, eq(device.id, authSession.deviceId))
    .where(eq(authSession.id, sessionId));
  return row;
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

/** A live session of the device in `device.id`: not revoked, with an unused, unexpired token. */
function liveSessionOf(tx: Transaction, at: Date) {
  return tx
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
  const live = liveSessionOf(tx, at);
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

export interface DeviceVersionRow {
  projectId: string;
  deviceId: string;
  /** As the app reported it (`1.4.0+12`). */
  appVersion: string;
}

/**
 * Devices in use with their app version, one row per project of the device's user (ADR-0069
 * п. 14): a device of a user in two projects comes twice — count devices by id. The same «in use» as
 * {@link outdatedDevicesOf}: a mobile member's device that is not revoked, of an active user, with a
 * live refresh token. `projectIds` — only these projects; `undefined` — every project.
 */
export function deviceVersionsOf(
  tx: Transaction,
  projectIds: readonly string[] | undefined,
  mobileRoles: readonly string[],
  at: Date,
): Promise<DeviceVersionRow[]> {
  const live = liveSessionOf(tx, at);
  return tx
    .select({
      projectId: projectMembership.projectId,
      deviceId: device.id,
      appVersion: device.appVersion,
    })
    .from(device)
    .innerJoin(user, eq(user.id, device.userId))
    .innerJoin(
      projectMembership,
      and(
        eq(projectMembership.userId, device.userId),
        inArray(projectMembership.role, mobileRoles as ("field_worker" | "supervisor")[]),
        projectIds === undefined
          ? undefined
          : inArray(projectMembership.projectId, [...projectIds]),
      ),
    )
    .where(and(isNull(device.revokedAt), isNull(user.deactivatedAt), sql`EXISTS (${live})`))
    .orderBy(projectMembership.projectId, device.id);
}

/** A push token as the app saved it (ADR-0116 п. 3). */
export interface PushTokenValues {
  token: string;
  platform: "android" | "ios";
  locale: "en" | "ru";
}

/**
 * The device of a mobile session for a push write, with what decides whether it may write. Lock
 * order is that of sign-in, device revocation and anonymization: the device row first (`FOR
 * UPDATE`), then the session (`FOR SHARE`), so a sign-out (session `FOR UPDATE`) or a revocation
 * runs before or after the write, never between the check and the write. `auth_session.device_id`
 * never changes, so it is read without a lock. Undefined for an admin session.
 */
export async function lockPushDevice(tx: Transaction, sessionId: string) {
  const [found] = await tx
    .select({ deviceId: authSession.deviceId })
    .from(authSession)
    .where(eq(authSession.id, sessionId));
  if (!found?.deviceId) return undefined;
  const [row] = await tx
    .select({ id: device.id, revokedAt: device.revokedAt, userId: device.userId })
    .from(device)
    .where(eq(device.id, found.deviceId))
    .for("update");
  const [session] = await tx
    .select({ revokedAt: authSession.revokedAt })
    .from(authSession)
    .where(eq(authSession.id, sessionId))
    .for("share");
  if (!row || !session) return undefined;
  // An access token issued before a deactivation lives on for minutes without the upload-only mark.
  const [account] = await tx
    .select({ deactivatedAt: user.deactivatedAt })
    .from(user)
    .where(eq(user.id, row.userId));
  return {
    id: row.id,
    revokedAt: row.revokedAt,
    sessionRevokedAt: session.revokedAt,
    userDeactivatedAt: account?.deactivatedAt ?? null,
  };
}

const NO_PUSH_TOKEN = {
  pushToken: null,
  pushPlatform: null,
  pushLocale: null,
  pushTokenUpdatedAt: null,
} as const;

/**
 * Makes saves of one token wait for each other (ADR-0116 п. 3): take it first in the transaction,
 * before `lockPushDevice` — a save locks its own row and then the row that held the token.
 */
export async function lockPushToken(tx: Transaction, token: string) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`push_token:${token}`}, 0))`,
  );
}

/**
 * Saves the token on `deviceId` (ADR-0116 п. 3): one installation, one owner — the token is cleared
 * on any other device row first (another user signed in on the same phone). Two saves of one token
 * wait for each other (`lockPushToken`), so the unique index never fails. Returns how
 * many other rows lost it. `updated_at` stays the last sign-in. Call after `lockPushToken` and
 * `lockPushDevice`. Two installations swapping two tokens at the same moment would lock each
 * other's rows in opposite order (Postgres aborts one, the app retries): FCM never issues that.
 */
export async function savePushToken(
  tx: Transaction,
  deviceId: string,
  values: PushTokenValues,
  at: Date,
): Promise<number> {
  const moved = await tx
    .update(device)
    .set(NO_PUSH_TOKEN)
    .where(and(eq(device.pushToken, values.token), sql`${device.id} <> ${deviceId}`))
    .returning({ id: device.id });
  await tx
    .update(device)
    .set({
      pushToken: values.token,
      pushPlatform: values.platform,
      pushLocale: values.locale,
      pushTokenUpdatedAt: at,
    })
    .where(eq(device.id, deviceId));
  return moved.length;
}

/**
 * Clears the push tokens of one device or of every device of a user (sign-out, revocation,
 * deactivation — ADR-0116 п. 3); the settings stay. Every row
 * of the scope is written, with a token or not: a save in progress holds its row, the update waits
 * for it and then clears the token it wrote.
 */
export async function clearPushTokens(
  tx: Transaction,
  scope: { deviceId: string } | { userId: string },
): Promise<void> {
  await tx
    .update(device)
    .set(NO_PUSH_TOKEN)
    .where("deviceId" in scope ? eq(device.id, scope.deviceId) : eq(device.userId, scope.userId));
}

export async function pushPrefsOf(tx: Transaction, deviceId: string): Promise<PushPrefs> {
  const [row] = await tx
    .select({ prefs: device.pushPrefs })
    .from(device)
    .where(eq(device.id, deviceId));
  return row?.prefs ?? {};
}

/** Merges `changes` into the settings of the device (ADR-0116 п. 8); returns the result. */
export async function updatePushPrefs(
  tx: Transaction,
  deviceId: string,
  changes: PushPrefs,
): Promise<PushPrefs> {
  const [row] = await tx
    .update(device)
    .set({ pushPrefs: sql`${device.pushPrefs} || ${JSON.stringify(changes)}::jsonb` })
    .where(eq(device.id, deviceId))
    .returning({ prefs: device.pushPrefs });
  return row?.prefs ?? {};
}
