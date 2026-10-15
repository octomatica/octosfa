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
  createSession,
  type DeviceInfo,
  findAccount,
  findAccountByEmail,
  insertRefreshToken,
  lockRefreshToken,
  markRefreshTokenUsed,
  membershipsOf,
  revokeSessions,
  type Transaction,
  upsertDevice,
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
  | { ok: false; reason: "app_not_allowed" };

export type RefreshResult = { ok: true; value: SignedIn } | { ok: false; reason: "invalid_token" };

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

    const result = await db.transaction(async (tx): Promise<LoginResult> => {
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
      const tokens = await this.#issue(tx, user);
      return { ok: true, value: { ...tokens, account: publicAccount(account), user, project } };
    });

    if (result.ok) {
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
   * revoked, and a security event is logged without the token.
   */
  async refresh(app: App, token: string, log: FastifyBaseLogger): Promise<RefreshResult> {
    const now = this.deps.now();
    const outcome = await this.deps.db.transaction(async (tx) => {
      const row = await lockRefreshToken(tx, refreshTokenHash(token));
      if (!row || row.app !== app) return { kind: "invalid" as const };
      if (row.usedAt) {
        const scope = row.deviceId ? { deviceId: row.deviceId } : { sessionId: row.sessionId };
        const revoked = await revokeSessions(tx, scope, now);
        return { kind: "reused" as const, row, revoked };
      }
      if (row.revokedAt || row.expiresAt <= now) return { kind: "invalid" as const };
      await markRefreshTokenUsed(tx, row.tokenId, now);

      const account = await findAccount(tx, row.userId);
      const memberships = await membershipsOf(tx, row.userId);
      if (!account || !canSignIn(app, { isPlatformAdmin: account.isPlatformAdmin, memberships })) {
        await revokeSessions(tx, { sessionId: row.sessionId }, now);
        return { kind: "denied" as const, row };
      }
      const user = currentUser(account, row.sessionId, app, memberships);
      const tokens = await this.#issue(tx, user);
      return { kind: "ok" as const, value: { ...tokens, account: publicAccount(account), user } };
    });

    switch (outcome.kind) {
      case "ok":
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
          "refresh rejected: roles no longer allow this app",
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
    if (revoked) {
      log.info(
        { event: "auth.logout", app, user_id: revoked.userId, session_id: revoked.sessionId },
        "signed out",
      );
    }
  }

  async #issue(tx: Transaction, user: CurrentUser): Promise<Tokens> {
    const { tokens, refreshTtlSeconds, now } = this.deps;
    const refreshToken = newRefreshToken();
    const expiresAt = new Date(now().getTime() + refreshTtlSeconds * 1000);
    await insertRefreshToken(tx, user.sessionId, refreshTokenHash(refreshToken), expiresAt);
    return {
      accessToken: await tokens.issue(user),
      accessExpiresIn: tokens.ttlSeconds,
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
