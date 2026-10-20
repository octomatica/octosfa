// Deactivation of users and revocation of devices (task 3.10, RFC-1 «Аутентификация и безопасность
// офлайн», ADR-0038): the mechanics behind the operator commands now and the user screens of
// slice 4. Who may call them is the caller's check; this file only changes the state.
import type { FastifyBaseLogger } from "fastify";
import { APP_ROLES } from "./roles.ts";
import {
  type AuthDatabase,
  deleteKeyCopiesOfDevice,
  devicesOf,
  findAccount,
  outdatedDevicesOf,
  revokeDevice,
  revokeSessions,
  setDeactivatedAt,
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
      if (await setDeactivatedAt(tx, userId, null)) return true;
      return (await findAccount(tx, userId)) ? false : undefined;
    });
    if (changed === undefined) return { found: false };
    if (changed) log?.warn({ event: "auth.user_reactivated", user_id: userId }, "user reactivated");
    return { found: true, changed };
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
