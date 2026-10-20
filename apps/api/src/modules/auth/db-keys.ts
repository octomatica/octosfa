// Copies of the local database keys of phones (task 3.9, ADR-0012 п. 2, ADR-0042): the phone saves
// the key of its database under the open `db_id` after sign-in and gets it back after a new sign-in
// when the OS secure storage lost it. The key is kept encrypted with AES-256-GCM under
// `DB_KEY_SECRET`; `db_id` and the user are the additional data, so a copy cannot be moved to
// another row.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { FastifyBaseLogger } from "fastify";
import type { CurrentUser } from "./roles.ts";
import {
  type AuthDatabase,
  deleteExpiredKeyCopies,
  deviceOfSession,
  findKeyCopy,
  otherUserHasKeyCopy,
  saveKeyCopy,
} from "./store.ts";

/** ADR-0042 п. 5: a copy without a sign-in or refresh from its device lives this long. */
export const KEY_COPY_TTL_SECONDS = 30 * 24 * 60 * 60;

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

/** AES-256-GCM of one key with its row as additional data. */
export class KeyCipher {
  readonly #secret: Buffer;

  /** `secret` — 32 bytes (`DB_KEY_SECRET`, base64 in the environment). */
  constructor(secret: Buffer) {
    if (secret.length !== KEY_BYTES) throw new Error("DB_KEY_SECRET must be 32 bytes");
    this.#secret = secret;
  }

  encrypt(key: Buffer, dbId: string, userId: string): { nonce: Buffer; ciphertext: Buffer } {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.#secret, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(aad(dbId, userId));
    const ciphertext = Buffer.concat([cipher.update(key), cipher.final(), cipher.getAuthTag()]);
    return { nonce, ciphertext };
  }

  /** The key, or undefined if the copy does not open under this secret and row. */
  decrypt(copy: { nonce: Buffer; ciphertext: Buffer }, dbId: string, userId: string) {
    const body = copy.ciphertext.subarray(0, copy.ciphertext.length - TAG_BYTES);
    const tag = copy.ciphertext.subarray(copy.ciphertext.length - TAG_BYTES);
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.#secret, copy.nonce, {
        authTagLength: TAG_BYTES,
      });
      decipher.setAAD(aad(dbId, userId));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]);
    } catch {
      return undefined;
    }
  }
}

const aad = (dbId: string, userId: string) => Buffer.from(`octosfa.db_key:${dbId}:${userId}`);

export type SaveKeyResult = { ok: true } | { ok: false; reason: "unavailable" | "device_revoked" };

/**
 * `not_found` — there is no key to give, the phone may delete the database; `other_user` — the
 * database holds data of another user whose copy is alive: the phone keeps it (ADR-0042 п. 8).
 */
export type IssueKeyResult =
  | { ok: true; key: string }
  | { ok: false; reason: "unavailable" | "not_found" | "other_user" };

export class DbKeys {
  private readonly db: AuthDatabase;
  private readonly cipher: KeyCipher | undefined;
  private readonly now: () => Date;
  private readonly uploadWindowSeconds: number;

  /** `cipher` undefined — `DB_KEY_SECRET` is not set: saving and issuing answer «unavailable». */
  constructor(
    db: AuthDatabase,
    cipher: KeyCipher | undefined,
    uploadWindowSeconds: number,
    now: () => Date = () => new Date(),
  ) {
    this.db = db;
    this.cipher = cipher;
    this.uploadWindowSeconds = uploadWindowSeconds;
    this.now = now;
  }

  get available(): boolean {
    return this.cipher !== undefined;
  }

  /**
   * Saves the key (64 lowercase hex chars) of database `dbId` of the signed-in mobile user, bound to
   * the device of the session. Repeatable. A revoked device (its access token lives on for minutes)
   * saves nothing.
   */
  async save(
    user: CurrentUser,
    dbId: string,
    keyHex: string,
    log: FastifyBaseLogger,
  ): Promise<SaveKeyResult> {
    const cipher = this.cipher;
    if (!cipher) return { ok: false, reason: "unavailable" };
    const encrypted = cipher.encrypt(Buffer.from(keyHex, "hex"), dbId, user.id);
    const replaced = await this.db.transaction(async (tx) => {
      const sessionDevice = await deviceOfSession(tx, user.sessionId);
      // Mobile sessions always have a device (CHECK auth_session_device_iff_mobile).
      if (!sessionDevice) throw new Error("mobile session without a device");
      if (sessionDevice.revokedAt) return undefined;
      const deviceId = sessionDevice.id;
      return saveKeyCopy(tx, { dbId, userId: user.id, deviceId, ...encrypted }, this.now());
    });
    if (replaced === undefined) {
      log.warn(
        { event: "auth.db_key_refused", user_id: user.id, db_id: dbId, reason: "device_revoked" },
        "security: database key copy not saved from a revoked device",
      );
      return { ok: false, reason: "device_revoked" };
    }
    log.info(
      { event: "auth.db_key_saved", user_id: user.id, db_id: dbId, replaced_copies: replaced },
      "database key copy saved",
    );
    return { ok: true };
  }

  /**
   * The key of database `dbId` for the signed-in user: only their own copy, whose device is not
   * revoked and was seen within 30 days, of a user not deactivated (ADR-0042 п. 4). One answer for
   * every refusal, except a live copy of another user of the same database (п. 8).
   */
  async issue(user: CurrentUser, dbId: string, log: FastifyBaseLogger): Promise<IssueKeyResult> {
    const cipher = this.cipher;
    if (!cipher) return { ok: false, reason: "unavailable" };
    const staleBefore = new Date(this.now().getTime() - KEY_COPY_TTL_SECONDS * 1000);
    const { copy, otherUser } = await this.db.transaction(async (tx) => ({
      copy: await findKeyCopy(tx, dbId, user.id),
      otherUser: await otherUserHasKeyCopy(tx, dbId, user.id, staleBefore),
    }));
    let refused: string | undefined;
    if (!copy) refused = "no_copy";
    else if (copy.deviceRevokedAt) refused = "device_revoked";
    else if (copy.userDeactivatedAt) refused = "user_deactivated";
    else if (copy.seenAt <= staleBefore) refused = "expired";
    const key = copy && !refused ? cipher.decrypt(copy, dbId, user.id) : undefined;
    if (copy && !refused && !key) refused = "undecryptable";
    if (!key) {
      const reason = otherUser ? "other_user" : "not_found";
      log.warn(
        {
          event: "auth.db_key_refused",
          user_id: user.id,
          db_id: dbId,
          reason: refused,
          answer: reason,
        },
        "security: database key copy not issued",
      );
      return { ok: false, reason };
    }
    log.warn(
      { event: "auth.db_key_issued", user_id: user.id, db_id: dbId },
      "security: database key copy issued",
    );
    return { ok: true, key: key.toString("hex") };
  }

  /**
   * Retention (ADR-0042 п. 5): deletes copies not seen for 30 days and copies of users whose upload
   * window after deactivation is over.
   */
  async deleteExpired(): Promise<{ stale: number; deactivated: number }> {
    const now = this.now().getTime();
    return this.db.transaction((tx) =>
      deleteExpiredKeyCopies(
        tx,
        new Date(now - KEY_COPY_TTL_SECONDS * 1000),
        new Date(now - this.uploadWindowSeconds * 1000),
      ),
    );
  }
}
