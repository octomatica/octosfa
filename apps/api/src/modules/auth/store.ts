// Tables of `auth` through the sfa_platform pool (ADR-0001): sign-in lookup, devices, sessions,
// refresh tokens, operator commands. Nothing else in the API touches these tables.
import {
  and,
  authSession,
  type ConnectionConfig,
  device,
  eq,
  isNull,
  type PoolOptions,
  project,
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
}

const accountColumns = {
  id: user.id,
  email: user.email,
  name: user.name,
  isPlatformAdmin: user.isPlatformAdmin,
  passwordHash: user.passwordHash,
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

export interface MembershipWithProject extends Membership {
  projectName: string;
}

export function membershipsOf(tx: Transaction, userId: string): Promise<MembershipWithProject[]> {
  return tx
    .select({
      tenantId: projectMembership.tenantId,
      projectId: projectMembership.projectId,
      role: projectMembership.role,
      projectName: project.name,
    })
    .from(projectMembership)
    .innerJoin(project, eq(project.id, projectMembership.projectId))
    .where(eq(projectMembership.userId, userId))
    .orderBy(projectMembership.projectId);
}

export interface DeviceInfo {
  deviceId: string;
  model: string;
  osVersion: string;
  appVersion: string;
}

/** One row per user and app installation: a repeated sign-in updates model and versions. */
export async function upsertDevice(tx: Transaction, userId: string, info: DeviceInfo) {
  const values = { model: info.model, osVersion: info.osVersion, appVersion: info.appVersion };
  const [row] = await tx
    .insert(device)
    .values({ userId, clientDeviceId: info.deviceId, ...values })
    .onConflictDoUpdate({
      target: [device.userId, device.clientDeviceId],
      set: { ...values, updatedAt: sql`now()` },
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
) {
  await tx.insert(refreshToken).values({ sessionId, tokenHash, expiresAt });
}

/** The token row with its session, locked until the end of the transaction. */
export async function lockRefreshToken(tx: Transaction, tokenHash: string) {
  const [row] = await tx
    .select({
      tokenId: refreshToken.id,
      expiresAt: refreshToken.expiresAt,
      usedAt: refreshToken.usedAt,
      sessionId: authSession.id,
      userId: authSession.userId,
      app: authSession.app,
      deviceId: authSession.deviceId,
      revokedAt: authSession.revokedAt,
    })
    .from(refreshToken)
    .innerJoin(authSession, eq(authSession.id, refreshToken.sessionId))
    .where(eq(refreshToken.tokenHash, tokenHash))
    .for("update", { of: refreshToken });
  return row;
}

export async function markRefreshTokenUsed(tx: Transaction, tokenId: string, at: Date) {
  await tx.update(refreshToken).set({ usedAt: at }).where(eq(refreshToken.id, tokenId));
}

/** Revokes the live sessions selected by `scope`; returns their ids. */
export async function revokeSessions(
  tx: Transaction,
  scope: { sessionId: string } | { deviceId: string } | { userId: string },
  at: Date,
): Promise<string[]> {
  const where =
    "sessionId" in scope
      ? eq(authSession.id, scope.sessionId)
      : "deviceId" in scope
        ? eq(authSession.deviceId, scope.deviceId)
        : eq(authSession.userId, scope.userId);
  const rows = await tx
    .update(authSession)
    .set({ revokedAt: at })
    .where(and(where, isNull(authSession.revokedAt)))
    .returning({ id: authSession.id });
  return rows.map((r) => r.id);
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

export async function setPasswordHash(tx: Transaction, userId: string, passwordHash: string) {
  await tx.update(user).set({ passwordHash, updatedAt: sql`now()` }).where(eq(user.id, userId));
}
