// Push tokens and notification settings of the device of a mobile session (task P.2, ADR-0116
// п. 3, 8): the app saves its FCM token after sign-in and when FCM renews it, deletes it at
// sign-out; the worker sends to it (task P.3). The token identifies the phone: it is never logged.
import type { FastifyBaseLogger } from "fastify";
import type { CurrentUser } from "./roles.ts";
import {
  type AuthDatabase,
  clearPushTokens,
  lockPushDevice,
  lockPushToken,
  type PushTokenValues,
  pushPrefsOf,
  savePushToken,
  type Transaction,
  updatePushPrefs,
} from "./store.ts";

/** Switches of visible notifications (plan В3); every one is on unless turned off. */
export interface PushSettings {
  tasks: boolean;
  chatMessages: boolean;
}

export type PushWriteResult<T> = { ok: true; value: T } | { ok: false; reason: "signed_out" };

export class PushTokens {
  private readonly db: AuthDatabase;
  private readonly now: () => Date;

  constructor(db: AuthDatabase, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  /**
   * Saves the token on the device of the session; repeatable. A revoked device, a signed-out
   * session or a deactivated user (their access token lives on for minutes) saves nothing.
   */
  async save(
    user: CurrentUser,
    values: PushTokenValues,
    log: FastifyBaseLogger,
  ): Promise<PushWriteResult<void>> {
    const result = await this.db.transaction(async (tx) => {
      await lockPushToken(tx, values.token);
      const target = await this.#liveDevice(tx, user);
      if (!target) return undefined;
      const moved = await savePushToken(tx, target, values, this.now());
      return { deviceId: target, moved };
    });
    if (!result) {
      log.warn(
        { event: "push.token_refused", user_id: user.id, reason: "signed_out" },
        "push token not saved: device revoked or signed out",
      );
      return { ok: false, reason: "signed_out" };
    }
    log.info(
      {
        event: "push.token_saved",
        user_id: user.id,
        device: result.deviceId,
        platform: values.platform,
        moved_from_devices: result.moved,
      },
      "push token saved",
    );
    return { ok: true, value: undefined };
  }

  /** Clears the token of the device of the session; repeatable, also after a revocation. */
  async delete(user: CurrentUser, log: FastifyBaseLogger): Promise<void> {
    await this.db.transaction(async (tx) => {
      const target = await lockPushDevice(tx, user.sessionId);
      if (target) await clearPushTokens(tx, { deviceId: target.id });
    });
    log.info({ event: "push.token_deleted", user_id: user.id }, "push token deleted");
  }

  async settings(user: CurrentUser): Promise<PushSettings> {
    return this.db.transaction(async (tx) => {
      const target = await lockPushDevice(tx, user.sessionId);
      return toSettings(target ? await pushPrefsOf(tx, target.id) : {});
    });
  }

  /** Changes the given switches, keeps the others; answers the whole settings. */
  async updateSettings(
    user: CurrentUser,
    changes: { tasks?: boolean | undefined; chatMessages?: boolean | undefined },
  ): Promise<PushWriteResult<PushSettings>> {
    const prefs = await this.db.transaction(async (tx) => {
      const target = await this.#liveDevice(tx, user);
      if (!target) return undefined;
      return updatePushPrefs(tx, target, {
        ...(changes.tasks === undefined ? {} : { tasks: changes.tasks }),
        ...(changes.chatMessages === undefined ? {} : { chat_messages: changes.chatMessages }),
      });
    });
    return prefs ? { ok: true, value: toSettings(prefs) } : { ok: false, reason: "signed_out" };
  }

  async #liveDevice(tx: Transaction, user: CurrentUser): Promise<string | undefined> {
    const target = await lockPushDevice(tx, user.sessionId);
    // Mobile sessions always have a device (CHECK auth_session_device_iff_mobile).
    if (!target) throw new Error("mobile session without a device");
    const signedOut = target.revokedAt || target.sessionRevokedAt || target.userDeactivatedAt;
    return signedOut ? undefined : target.id;
  }
}

const toSettings = (prefs: { tasks?: boolean; chat_messages?: boolean }): PushSettings => ({
  tasks: prefs.tasks ?? true,
  chatMessages: prefs.chat_messages ?? true,
});
