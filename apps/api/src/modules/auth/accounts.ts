// Deactivation of users and revocation of devices (task 3.10, RFC-1 «Аутентификация и безопасность
// офлайн», ADR-0038): the mechanics behind the operator commands now and the user screens of
// slice 4. Who may call them is the caller's check; this file only changes the state.
import type { FastifyBaseLogger } from "fastify";
import { reportsOutbox } from "../reports/index.ts";
import { generatePassword, hashPassword } from "./password.ts";
import { APP_ROLES, type Membership } from "./roles.ts";
import {
  type AuthDatabase,
  clearPushTokens,
  createAccount,
  type DeviceVersionRow,
  deleteKeyCopiesOfDevice,
  devicesOf,
  deviceVersionsOf,
  findAccount,
  findAccountByEmail,
  membershipsOf,
  outdatedDevicesOf,
  revokeDevice,
  revokeSessions,
  setAccountName,
  setDeactivatedAt,
  setPasswordHash,
} from "./store.ts";

/** RFC-1: the outbox of a deactivated user is accepted for 7 days. */
export const UPLOAD_WINDOW_SECONDS = 7 * 24 * 60 * 60;

export type SecurityLog = Pick<FastifyBaseLogger, "info" | "warn">;

export interface UserDevice {
  id: string;
  model: string;
  osVersion: string;
  appVersion: string;
  /** Last sign-in from the device. */
  lastSignInAt: Date;
  /** Set — revoked; a new sign-in on the device clears it. */
  revokedAt: Date | null;
}

/** A device in use whose app does not understand a config version (ADR-0044 п. 6). */
export interface OutdatedDevice {
  id: string;
  userId: string;
  userName: string;
  model: string;
  appVersion: string;
  /** `null` — not reported yet (builds before task 3.8): understands version 1. */
  maxSchemaVersion: number | null;
}

/** A device in use in a project with its app version (ADR-0069 п. 14). */
export type DeviceVersion = DeviceVersionRow;

/** An account as the user screens see it (ADR-0051): never the password hash. */
export interface AccountSummary {
  id: string;
  name: string;
  isPlatformAdmin: boolean;
  deactivatedAt: Date | null;
  /** Memberships in every tenant (sfa_platform): the RFC-0 «one project» rule needs them all. */
  memberships: Membership[];
}

/**
 * A new account with a generated password, shown once (ADR-0051 п. 3, 4). `existing` — an account
 * with that email appeared meanwhile: nothing was created, the caller handles it as an existing one.
 */
export type CreateAccountResult =
  | { created: true; id: string; password: string }
  | { created: false; existing: AccountSummary };

/** Why the sessions of a user are revoked on a change of their memberships (ADR-0051 п. 6, 10). */
export type SessionsRevokedReason = "role_changed" | "membership_removed";

export type DeactivateResult =
  | { found: false }
  /** `changed: false` — already deactivated; the first deactivation time stays. */
  | { found: true; changed: boolean; deactivatedAt: Date; uploadUntil: Date };

export type ReactivateResult = { found: false } | { found: true; changed: boolean };

export type RevokeDeviceResult =
  | { found: false }
  /** `changed: false` — already revoked; the first revocation time stays. */
  | { found: true; changed: boolean; revokedAt: Date };

export class AccountAccess {
  private readonly db: AuthDatabase;
  private readonly uploadWindowSeconds: number;
  private readonly now: () => Date;

  constructor(db: AuthDatabase, uploadWindowSeconds: number, now: () => Date = () => new Date()) {
    this.db = db;
    this.uploadWindowSeconds = uploadWindowSeconds;
    this.now = now;
  }

  /**
   * Deactivates the account: no sign-in, admin sessions end now, mobile refresh gives outbox-only
   * tokens until `uploadUntil`, then the wipe answer (ADR-0038).
   */
  async deactivate(userId: string, log?: SecurityLog): Promise<DeactivateResult> {
    const now = this.now();
    const result = await this.db.transaction(async (tx) => {
      if (!(await setDeactivatedAt(tx, userId, now))) {
        const account = await findAccount(tx, userId);
        if (!account?.deactivatedAt) return undefined;
        return { changed: false, at: account.deactivatedAt, revoked: [] };
      }
      const revoked = await revokeSessions(tx, { userId, app: "admin" }, now);
      // ADR-0116 п. 3: no push after deactivation; the upload window needs none.
      await clearPushTokens(tx, { userId });
      await reportsOutbox.enqueueAccountChanged(tx, userId);
      return { changed: true, at: now, revoked };
    });
    if (!result) return { found: false };
    if (result.changed) {
      log?.warn(
        { event: "auth.user_deactivated", user_id: userId, revoked_sessions: result.revoked },
        "security: user deactivated",
      );
    }
    return {
      found: true,
      changed: result.changed,
      deactivatedAt: result.at,
      uploadUntil: new Date(result.at.getTime() + this.uploadWindowSeconds * 1000),
    };
  }

  /**
   * Reactivates the account. Mobile sessions that lived through the deactivation refresh normally
   * again; those ended by the wipe answer need a new sign-in.
   */
  async reactivate(userId: string, log?: SecurityLog): Promise<ReactivateResult> {
    const changed = await this.db.transaction(async (tx) => {
      if (await setDeactivatedAt(tx, userId, null)) {
        await reportsOutbox.enqueueAccountChanged(tx, userId);
        return true;
      }
      return (await findAccount(tx, userId)) ? false : undefined;
    });
    if (changed === undefined) return { found: false };
    if (changed) log?.warn({ event: "auth.user_reactivated", user_id: userId }, "user reactivated");
    return { found: true, changed };
  }

  /** The account with this email (case-insensitive) and all its memberships, or `undefined`. */
  async byEmail(email: string): Promise<AccountSummary | undefined> {
    return this.db.transaction(async (tx) => {
      const account = await findAccountByEmail(tx, email);
      return account && summary(account, await membershipsOf(tx, account.id));
    });
  }

  /** The account and all its memberships, in every tenant; `undefined` — no such account. */
  async byId(userId: string): Promise<AccountSummary | undefined> {
    return this.db.transaction(async (tx) => {
      const account = await findAccount(tx, userId);
      return account && summary(account, await membershipsOf(tx, account.id));
    });
  }

  /**
   * Creates an account with a generated password (ADR-0051 п. 3): only its hash is stored, the
   * password is returned to be shown once. An account with that email found inside the transaction
   * is returned instead, unchanged.
   */
  async create(
    values: { email: string; name: string },
    log?: SecurityLog,
  ): Promise<CreateAccountResult> {
    const password = generatePassword();
    const passwordHash = await hashPassword(password);
    const result = await this.db.transaction(async (tx) => {
      const raced = await findAccountByEmail(tx, values.email);
      if (raced) return { existing: summary(raced, await membershipsOf(tx, raced.id)) };
      return { id: await createAccount(tx, { ...values, isPlatformAdmin: false, passwordHash }) };
    });
    if ("existing" in result) return { created: false, existing: result.existing };
    log?.info({ event: "auth.account_created", user_id: result.id }, "account created");
    return { created: true, id: result.id, password };
  }

  /**
   * Sets a new generated password and revokes every session of the user, in both apps (ADR-0051
   * п. 3): the phone asks for a sign-in, its outbox waits. `undefined` — no such account.
   */
  async resetPassword(userId: string, log?: SecurityLog): Promise<string | undefined> {
    const password = generatePassword();
    const passwordHash = await hashPassword(password);
    const revoked = await this.db.transaction(async (tx) => {
      if (!(await findAccount(tx, userId))) return undefined;
      await setPasswordHash(tx, userId, passwordHash);
      return revokeSessions(tx, { userId }, this.now());
    });
    if (!revoked) return undefined;
    log?.warn(
      { event: "auth.password_reset", user_id: userId, revoked_sessions: revoked.length },
      "security: password reset",
    );
    return password;
  }

  /**
   * Revokes every session of the user (ADR-0051 п. 6, 10): their roles are in the access token, so
   * a changed role or a removed membership needs a new sign-in. Returns the revoked session ids.
   */
  async revokeAllSessions(
    userId: string,
    reason: SessionsRevokedReason,
    log?: SecurityLog,
  ): Promise<string[]> {
    const revoked = await this.db.transaction((tx) => revokeSessions(tx, { userId }, this.now()));
    log?.warn(
      { event: "auth.sessions_revoked", user_id: userId, reason, revoked_sessions: revoked },
      "security: sessions revoked",
    );
    return revoked;
  }

  /** Renames the account (ADR-0051 п. 9); `false` — no such account. */
  async rename(userId: string, name: string, log?: SecurityLog): Promise<boolean> {
    const found = await this.db.transaction(async (tx) => {
      if (!(await setAccountName(tx, userId, name))) return false;
      // ADR-0062 п. 9: the name in `dim_user` of every project of the account.
      await reportsOutbox.enqueueAccountChanged(tx, userId);
      return true;
    });
    if (found) log?.info({ event: "auth.account_renamed", user_id: userId }, "account renamed");
    return found;
  }

  /** Devices of the user, most recent sign-in first. */
  async devices(userId: string): Promise<UserDevice[]> {
    const rows = await this.db.transaction((tx) => devicesOf(tx, userId));
    return rows.map(({ updatedAt, ...row }) => ({ ...row, lastSignInAt: updatedAt }));
  }

  /**
   * Devices in use in the project (mobile members, not revoked, active user, live refresh token)
   * whose app does not understand visit-config `schemaVersion`: the warning of a publication
   * (RFC-2 «Совместимость приложения», ADR-0044 п. 6). By user name.
   */
  outdatedDevices(projectId: string, schemaVersion: number): Promise<OutdatedDevice[]> {
    return this.db.transaction((tx) =>
      outdatedDevicesOf(tx, projectId, schemaVersion, APP_ROLES.mobile, this.now()),
    );
  }

  /**
   * Devices in use (as for {@link outdatedDevices}) with their app version, a row per project of the
   * user — a device can come in several, for the section «App versions» (ADR-0069 п. 14). `projectIds` — only these; `undefined` — every project;
   * an empty list — nothing.
   */
  async deviceVersions(projectIds?: readonly string[]): Promise<DeviceVersion[]> {
    if (projectIds?.length === 0) return [];
    return this.db.transaction((tx) =>
      deviceVersionsOf(tx, projectIds, APP_ROLES.mobile, this.now()),
    );
  }

  /**
   * Revokes one device of the user: its sessions end now, its refresh gets the wipe answer, its
   * database key copies are deleted; other devices of the user are not touched (ADR-0038, ADR-0042).
   */
  async revokeDevice(
    userId: string,
    deviceId: string,
    log?: SecurityLog,
  ): Promise<RevokeDeviceResult> {
    const now = this.now();
    const result = await this.db.transaction(async (tx) => {
      const device = await revokeDevice(tx, userId, deviceId, now);
      if (!device.found) return undefined;
      if (device.revokedAt) return { changed: false, at: device.revokedAt, revoked: [], keys: 0 };
      const revoked = await revokeSessions(tx, { deviceId }, now);
      // ADR-0038 п. 9, ADR-0042 п. 5: the key copies of a revoked device go with it.
      const keys = await deleteKeyCopiesOfDevice(tx, deviceId);
      // ADR-0116 п. 3: and so does its push token.
      await clearPushTokens(tx, { deviceId });
      return { changed: true, at: now, revoked, keys };
    });
    if (!result) return { found: false };
    if (result.changed) {
      log?.warn(
        {
          event: "auth.device_revoked",
          user_id: userId,
          device: deviceId,
          revoked_sessions: result.revoked,
          deleted_key_copies: result.keys,
        },
        "security: device revoked",
      );
    }
    return { found: true, changed: result.changed, revokedAt: result.at };
  }
}

function summary(
  account: {
    id: string;
    name: string;
    isPlatformAdmin: boolean;
    deactivatedAt: Date | null;
  },
  memberships: Membership[],
): AccountSummary {
  const { id, name, isPlatformAdmin, deactivatedAt } = account;
  return { id, name, isPlatformAdmin, deactivatedAt, memberships };
}
