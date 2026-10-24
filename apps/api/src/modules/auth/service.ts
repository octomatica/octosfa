// Sign-in, refresh with rotation, sign-out (RFC-1 «Аутентификация», ADR-0002).
// Results are plain values; routes.ts turns them into HTTP responses.
import type { FastifyBaseLogger } from "fastify";
import type { ProjectDirectory } from "../projects/index.ts";
import { dummyHash, verifyPassword } from "./password.ts";
import type { LoginLimiter } from "./rate-limit.ts";
import { type App, type CurrentUser, canSignIn, type Membership, mobileProject } from "./roles.ts";
import {
  type Account,
  type AuthDatabase,
  clearPushTokens,
  createSession,
  type DeviceInfo,
  findAccount,
  findAccountByEmail,
  insertRefreshToken,
  type LockedRefreshToken,
  lockChainHead,
  lockRefreshToken,
  markRefreshTokenUsed,
  membershipsOf,
  revokeSessions,
  type Transaction,
  touchKeyCopies,
  upsertDevice,
  voidRefreshToken,
} from "./store.ts";
import { type AccessTokens, newRefreshToken, refreshTokenHash } from "./tokens.ts";

export interface Tokens {
  accessToken: string;
  accessExpiresIn: number;
  refreshToken: string;
  refreshExpiresIn: number;
}

export interface SignedIn extends Tokens {
  account: Pick<Account, "id" | "email" | "name" | "isPlatformAdmin">;
  /** `user.uploadUntil` is set for a deactivated user within the upload window (ADR-0038). */
  user: CurrentUser;
  /** Mobile only: the one project of the user (ADR-0002). */
  project?: { id: string; name: string } | undefined;
}

export type LoginResult =
  | { ok: true; value: SignedIn }
  /** Wrong email or password — one answer for both (ADR-0002). */
  | { ok: false; reason: "invalid_credentials" }
  | { ok: false; reason: "rate_limited"; retryAfter: number }
  /** Right password, but the roles do not allow this app (or no single mobile project). */
  | { ok: false; reason: "app_not_allowed" }
  /** Right password, but the account is deactivated (ADR-0038). */
  | { ok: false; reason: "deactivated" };

/** Why a mobile app must wipe its local data (ADR-0038). */
export type WipeReason = "user_deactivated" | "device_revoked";

export type RefreshResult =
  | { ok: true; value: SignedIn }
  | { ok: false; reason: "invalid_token" }
  /** Mobile only: the device is revoked or the upload window of a deactivated user is over. */
  | { ok: false; reason: "wipe"; wipe: WipeReason };

export interface LoginInput {
  email: string;
  password: string;
  ip: string;
  /** Required for the mobile app. */
  device?: DeviceInfo;
}

export interface AuthServiceDeps {
  db: AuthDatabase;
  tokens: AccessTokens;
  limiter: LoginLimiter;
  refreshTtlSeconds: number;
  /** ADR-0014: a used refresh token retried within this many seconds may be forgiven; 0 — never. */
  refreshRetryWindowSeconds: number;
  /** ADR-0038: how long after deactivation the mobile outbox is still accepted. */
  uploadWindowSeconds: number;
  now: () => Date;
  /** Project name for the mobile sign-in response, from the `projects` module. */
  projects: ProjectDirectory;
}

export class AuthService {
  private readonly deps: AuthServiceDeps;

  constructor(deps: AuthServiceDeps) {
    this.deps = deps;
  }

  async login(app: App, input: LoginInput, log: FastifyBaseLogger): Promise<LoginResult> {
    const { db, limiter } = this.deps;
    const retryAfter = limiter.retryAfter(input.email, input.ip);
    if (retryAfter > 0) {
      log.warn({ event: "auth.login_rate_limited", app }, "security: sign-in attempts limited");
      return { ok: false, reason: "rate_limited", retryAfter };
    }

    const account = await db.transaction((tx) => findAccountByEmail(tx, input.email));
    // Unknown email and missing password cost one argon2 run too: same timing as a wrong password.
    const valid = await verifyPassword(
      input.password,
      account?.passwordHash ?? (await dummyHash()),
    );
    if (!account?.passwordHash || !valid) {
      limiter.fail(input.email, input.ip);
      log.info({ event: "auth.login_failed", app }, "sign-in rejected");
      return { ok: false, reason: "invalid_credentials" };
    }
    limiter.succeed(input.email);
    if (account.deactivatedAt) {
      log.info({ event: "auth.login_deactivated", app, user_id: account.id }, "sign-in rejected");
      return { ok: false, reason: "deactivated" };
    }

    const result = await db.transaction(async (tx): Promise<LoginResult> => {
      // Re-read: the account may have been deactivated while the password was being checked.
      if ((await findAccount(tx, account.id))?.deactivatedAt)
        return { ok: false, reason: "deactivated" };
      const memberships = await membershipsOf(tx, account.id);
      if (!canSignIn(app, { isPlatformAdmin: account.isPlatformAdmin, memberships })) {
        return { ok: false, reason: "app_not_allowed" };
      }
      let deviceId: string | null = null;
      let project: SignedIn["project"];
      if (app === "mobile") {
        const membership = mobileProject(memberships);
        if (!membership || !input.device) return { ok: false, reason: "app_not_allowed" };
        const name = await this.deps.projects.projectName(tx, membership.projectId);
        if (name === undefined) throw new Error("membership of a missing project");
        project = { id: membership.projectId, name };
        deviceId = await upsertDevice(tx, account.id, input.device);
        // A new sign-in on the device ends its previous session.
        await revokeSessions(tx, { deviceId }, this.deps.now());
      }
      const sessionId = await createSession(tx, account.id, app, deviceId);
      const user = currentUser(account, sessionId, app, memberships);
      const tokens = await this.#issue(tx, user, null);
      return { ok: true, value: { ...tokens, account: publicAccount(account), user, project } };
    });

    if (!result.ok && result.reason === "deactivated") {
      log.info({ event: "auth.login_deactivated", app, user_id: account.id }, "sign-in rejected");
    } else if (result.ok) {
      log.info(
        { event: "auth.login", app, user_id: account.id, session_id: result.value.user.sessionId },
        "signed in",
      );
    } else {
      log.info({ event: "auth.login_app_denied", app, user_id: account.id }, "sign-in rejected");
    }
    return result;
  }

  /**
   * Exchanges a refresh token for a new pair. A token presented a second time is treated as
   * stolen (ADR-0002): every session of its device (mobile) or the session itself (admin) is
   * revoked, and a security event is logged without the token. Exception (ADR-0014): the reply to
   * the exchange was evidently lost — the head of the chain was issued for this token and is
   * unused, the token was used within the retry window, and a normal refresh would pass. Then the
   * head is voided and a new pair is issued for the same token.
   */
  async refresh(app: App, token: string, log: FastifyBaseLogger): Promise<RefreshResult> {
    const now = this.deps.now();
    const outcome = await this.deps.db.transaction(async (tx) => {
      const row = await lockRefreshToken(tx, refreshTokenHash(token));
      if (!row || row.app !== app) return { kind: "invalid" as const };
      const wipe = await this.#wipe(tx, row, now);
      if (wipe) return { kind: "wipe" as const, row, ...wipe };
      if (row.usedAt || row.voidedAt) {
        // A voided token is never forgiven: its retry already was (ADR-0014).
        const retry =
          row.usedAt && !row.voidedAt ? await this.#retry(tx, row, row.usedAt, now) : undefined;
        if (retry) return { kind: "retry" as const, row, value: retry };
        const scope = row.deviceId ? { deviceId: row.deviceId } : { sessionId: row.sessionId };
        const revoked = await revokeSessions(tx, scope, now);
        return { kind: "reused" as const, row, revoked };
      }
      if (row.revokedAt || row.expiresAt <= now) return { kind: "invalid" as const };
      await markRefreshTokenUsed(tx, row.tokenId, now);

      const signedIn = await this.#signIn(tx, row);
      if (!signedIn) {
        await revokeSessions(tx, { sessionId: row.sessionId }, now);
        return { kind: "denied" as const, row };
      }
      // ADR-0042 п. 5: a refresh from the device keeps its database key copies alive.
      if (row.deviceId) await touchKeyCopies(tx, row.userId, row.deviceId, now);
      return { kind: "ok" as const, value: signedIn };
    });

    switch (outcome.kind) {
      case "ok":
        if (outcome.value.user.uploadUntil) {
          log.info(
            {
              event: "auth.refresh_upload_only",
              app,
              user_id: outcome.value.user.id,
              session_id: outcome.value.user.sessionId,
              upload_until: outcome.value.user.uploadUntil.toISOString(),
            },
            "deactivated user: outbox-only token issued",
          );
        }
        return { ok: true, value: outcome.value };
      case "wipe":
        log.warn(
          {
            event: "auth.refresh_wipe",
            app,
            user_id: outcome.row.userId,
            session_id: outcome.row.sessionId,
            device: outcome.row.deviceId,
            reason: outcome.reason,
            revoked_sessions: outcome.revoked,
          },
          "security: refresh refused, the app is told to wipe local data",
        );
        return { ok: false, reason: "wipe", wipe: outcome.reason };
      case "retry":
        log.warn(
          {
            event: "auth.refresh_retry",
            app,
            user_id: outcome.row.userId,
            session_id: outcome.row.sessionId,
            device: outcome.row.deviceId,
          },
          "used refresh token retried within the window: chain head voided, new pair issued",
        );
        return { ok: true, value: outcome.value };
      case "reused":
        log.warn(
          {
            event: "auth.refresh_token_reuse",
            app,
            user_id: outcome.row.userId,
            session_id: outcome.row.sessionId,
            device: outcome.row.deviceId,
            revoked_sessions: outcome.revoked,
          },
          "security: refresh token reused, sessions revoked",
        );
        return { ok: false, reason: "invalid_token" };
      case "denied":
        log.info(
          { event: "auth.refresh_app_denied", app, user_id: outcome.row.userId },
          "refresh rejected: the account or its roles no longer allow this app",
        );
        return { ok: false, reason: "invalid_token" };
      default:
        return { ok: false, reason: "invalid_token" };
    }
  }

  /** Revokes the session of a refresh token (used or not). Unknown tokens are ignored. */
  async logout(app: App, token: string, log: FastifyBaseLogger): Promise<void> {
    const now = this.deps.now();
    const revoked = await this.deps.db.transaction(async (tx) => {
      const row = await lockRefreshToken(tx, refreshTokenHash(token));
      if (!row || row.app !== app) return undefined;
      await revokeSessions(tx, { sessionId: row.sessionId }, now);
      return row;
    });
    // ADR-0116 п. 3: a signed-out phone gets no push, even if the app could not delete its token.
    // A transaction of its own: the session is locked above, and the lock order of `device` is
    // «device, then session» (sign-in, revocation). A save after the commit sees the revoked
    // session; a crash in between leaves a token the sender skips (no live session).
    if (revoked?.deviceId) {
      const deviceId = revoked.deviceId;
      await this.deps.db.transaction((tx) => clearPushTokens(tx, { deviceId }));
    }
    if (revoked) {
      log.info(
        { event: "auth.logout", app, user_id: revoked.userId, session_id: revoked.sessionId },
        "signed out",
      );
    }
  }

  /**
   * ADR-0038: a mobile token of a revoked device, or of a deactivated user after the upload window,
   * gets the wipe answer whatever its own state (used, expired, revoked): it tells the app only to
   * drop its data. The device's sessions are revoked then, so nothing refreshes there any more.
   */
  async #wipe(tx: Transaction, row: LockedRefreshToken, now: Date) {
    if (row.app !== "mobile") return undefined;
    let reason: WipeReason | undefined;
    if (row.deviceRevokedAt) {
      reason = "device_revoked";
    } else {
      const account = await findAccount(tx, row.userId);
      const until = account && this.#uploadUntil(account);
      if (until && until <= now) reason = "user_deactivated";
    }
    if (!reason) return undefined;
    const scope = row.deviceId ? { deviceId: row.deviceId } : { sessionId: row.sessionId };
    const revoked = await revokeSessions(tx, scope, now);
    return { reason, revoked };
  }

  /** End of the upload window of a deactivated account (ADR-0038); undefined if it is active. */
  #uploadUntil(account: Account): Date | undefined {
    if (!account.deactivatedAt) return undefined;
    return new Date(account.deactivatedAt.getTime() + this.deps.uploadWindowSeconds * 1000);
  }

  /**
   * The forgiven retry of used token `row` (ADR-0014), or undefined when the reuse rule applies.
   * The session is locked by the caller, so the head read here cannot change under us.
   */
  async #retry(
    tx: Transaction,
    row: LockedRefreshToken,
    usedAt: Date,
    now: Date,
  ): Promise<SignedIn | undefined> {
    // 2. Within the window from the first use, by the API clock; 0 turns forgiveness off.
    const windowMs = this.deps.refreshRetryWindowSeconds * 1000;
    if (windowMs <= 0 || now.getTime() - usedAt.getTime() > windowMs) return undefined;
    // 1. The head was issued for this token and is unused: its reply evidently never arrived.
    const head = await lockChainHead(tx, row.sessionId);
    if (head?.parentId !== row.tokenId) return undefined;
    // 3. Every check of a normal refresh. A failure here keeps the head and applies the reuse rule.
    if (row.revokedAt || row.expiresAt <= now) return undefined;
    return this.#signIn(tx, row, () => voidRefreshToken(tx, head.id, now));
  }

  /**
   * Re-reads the account and roles of the session and issues a pair for `row`'s session with
   * `row` as parent. Undefined when the roles no longer allow the app (ADR-0009 p. 2), or the
   * account is deactivated and the app is not mobile or its upload window is over (ADR-0038); then
   * nothing is written. A deactivated mobile user within the window gets an outbox-only access
   * token. `beforeIssue` runs once the roles allow it, before the new token.
   */
  async #signIn(
    tx: Transaction,
    row: LockedRefreshToken,
    beforeIssue?: () => Promise<void>,
  ): Promise<SignedIn | undefined> {
    const account = await findAccount(tx, row.userId);
    const memberships = await membershipsOf(tx, row.userId);
    if (
      !account ||
      !canSignIn(row.app, { isPlatformAdmin: account.isPlatformAdmin, memberships })
    ) {
      return undefined;
    }
    const uploadUntil = this.#uploadUntil(account);
    if (uploadUntil && (row.app !== "mobile" || uploadUntil <= this.deps.now())) return undefined;
    await beforeIssue?.();
    const user = { ...currentUser(account, row.sessionId, row.app, memberships), uploadUntil };
    const tokens = await this.#issue(tx, user, row.tokenId);
    return { ...tokens, account: publicAccount(account), user };
  }

  async #issue(tx: Transaction, user: CurrentUser, parentId: string | null): Promise<Tokens> {
    const { tokens, refreshTtlSeconds, now } = this.deps;
    const refreshToken = newRefreshToken();
    const expiresAt = new Date(now().getTime() + refreshTtlSeconds * 1000);
    await insertRefreshToken(
      tx,
      user.sessionId,
      refreshTokenHash(refreshToken),
      expiresAt,
      parentId,
    );
    return {
      accessToken: await tokens.issue(user),
      accessExpiresIn: tokens.lifetime(user),
      refreshToken,
      refreshExpiresIn: refreshTtlSeconds,
    };
  }
}

function currentUser(
  account: Account,
  sessionId: string,
  app: App,
  memberships: readonly Membership[],
): CurrentUser {
  return {
    id: account.id,
    sessionId,
    app,
    isPlatformAdmin: account.isPlatformAdmin,
    memberships: memberships.map(({ tenantId, projectId, role }) => ({
      tenantId,
      projectId,
      role,
    })),
  };
}

function publicAccount(account: Account): SignedIn["account"] {
  const { id, email, name, isPlatformAdmin } = account;
  return { id, email, name, isPlatformAdmin };
}
