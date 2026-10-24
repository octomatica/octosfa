// Module `auth`: sign-in, tokens, devices, roles (task 0.6, ADR-0002).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { messages } from "../../i18n/index.ts";
import type { ProjectDirectory } from "../projects/index.ts";
import { AccountAccess, UPLOAD_WINDOW_SECONDS } from "./accounts.ts";
import { DbKeys, KeyCipher } from "./db-keys.ts";
import { PushTokens } from "./push-tokens.ts";
import { LoginLimiter, type LoginLimits } from "./rate-limit.ts";
import { currentUserOf, requestUserOf, setCurrentUser } from "./request-user.ts";
import { type KeyCopyRetentionDeps, startKeyCopyRetention } from "./retention.ts";
import type { App, CurrentUser } from "./roles.ts";
import { adminRoutes, mobileRoutes, sendError } from "./routes.ts";
import { AuthService } from "./service.ts";
import { type AuthDatabase, noteDeviceVersion } from "./store.ts";
import { AccessTokens } from "./tokens.ts";

export {
  AccountAccess,
  type AccountSummary,
  type CreateAccountResult,
  type DeactivateResult,
  type DeviceVersion,
  type OutdatedDevice,
  type ReactivateResult,
  type RevokeDeviceResult,
  type SecurityLog,
  type SessionsRevokedReason,
  UPLOAD_WINDOW_SECONDS,
  type UserDevice,
} from "./accounts.ts";
export {
  membershipConflict,
  runAddProjectMember,
  runCreatePlatformAdmin,
  runDeactivateUser,
  runListDevices,
  runReactivateUser,
  runResetPassword,
  runRevokeDevice,
} from "./commands.ts";
export { KEY_COPY_TTL_SECONDS } from "./db-keys.ts";
export {
  type OperatorTokenOptions,
  type OperatorTokens,
  operatorTokens,
} from "./operator.ts";
export { GENERATED_PASSWORD_LENGTH, hashPassword } from "./password.ts";
export type { LoginLimits } from "./rate-limit.ts";
export type { KeyCopyRetentionDeps } from "./retention.ts";
export {
  APP_ROLES,
  type App,
  type CurrentUser,
  type Membership,
  type MembershipRole,
  type MobileContext,
  mobileContext,
} from "./roles.ts";
export { ErrorResponse } from "./routes.ts";
export { type AuthDatabase, openAuthDatabase } from "./store.ts";

/** RFC-1: access 15 minutes, refresh 30 days. */
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;

export interface AuthOptions {
  db: AuthDatabase;
  /** HS256 key of access tokens (secret, ≥ 32 characters). */
  jwtSecret: string;
  loginLimits: LoginLimits;
  /**
   * ADR-0014: a used refresh token retried within this many seconds of its use is forgiven when
   * the reply to that use was evidently lost (`REFRESH_RETRY_WINDOW_SECONDS`); 0 — never.
   */
  refreshRetryWindowSeconds: number;
  /** Project name for the mobile sign-in response (`projectDirectory` of the `projects` module). */
  projects: ProjectDirectory;
  /**
   * `DB_KEY_SECRET`, 32 bytes: encrypts the copies of local database keys (ADR-0042). Undefined —
   * the copy routes answer 503.
   */
  dbKeySecret?: Buffer | undefined;
  /** Clock; tests move it. */
  now?: () => Date;
}

export interface GuardOptions {
  platformAdmin?: boolean;
  /**
   * Outbox route (visit and photo upload, ADR-0038): also accepts the outbox-only token of a
   * deactivated user within the upload window. Other routes answer it 403.
   */
  outbox?: boolean;
}

export interface Auth {
  /**
   * `/auth/login`, `/auth/refresh`, `/auth/logout`, `/db-keys/{db_id}`, `/me/push-token`,
   * `/me/push-settings` under the mobile prefix.
   */
  mobileRoutes: FastifyPluginAsyncZod;
  /** `/auth/login`, `/auth/refresh`, `/auth/logout` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
  /**
   * preHandler of a protected route: 401 without a valid access token of `app`, 403 if
   * `platformAdmin` is required and the user is not one, or the token is outbox-only and the route
   * is not an `outbox` one. Then `currentUser(request)` works.
   */
  guard(app: App, options?: GuardOptions): preHandlerAsyncHookHandler;
  /**
   * The user of an access token of `app` sent over a WebSocket (ADR-0103), with its expiry;
   * `undefined` — not a valid token of `app`, or an outbox-only one (ADR-0038).
   */
  socketUser(token: string, app: App): Promise<{ user: CurrentUser; expiresAt: Date } | undefined>;
  /**
   * Accounts for the user screens (slice 4, ADR-0038, ADR-0051): lookup, creation with a generated
   * password, reset, rename, session revocation, deactivation, devices and their revocation.
   */
  accounts: AccountAccess;
  /** Copies of local database keys (ADR-0042); `deleteExpired` is the hourly retention. */
  dbKeys: DbKeys;
  /**
   * Starts the hourly retention of key copies (ADR-0042 п. 5) in this process; the result stops it
   * and waits for a run in progress.
   */
  startKeyCopyRetention(deps: KeyCopyRetentionDeps): () => Promise<void>;
  /**
   * Keeps on the device of the user's mobile session the app version and the highest config
   * `schema_version` the app reported (pull, ADR-0044 п. 5). Admin sessions have no device.
   */
  noteClientVersion(
    user: CurrentUser,
    version: { appVersion: string; maxSchemaVersion: number | null },
  ): Promise<void>;
}

/** The user of a request that passed `auth.guard`. Throws on an unguarded route (a bug). */
export const currentUser = currentUserOf;

/** The user of a request if it passed `auth.guard` already, else `undefined`; never throws. */
export const requestUser = requestUserOf;

const BEARER = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/;

export function createAuth(options: AuthOptions): Auth {
  const now = options.now ?? (() => new Date());
  const tokens = new AccessTokens(options.jwtSecret, ACCESS_TTL_SECONDS, now);
  const service = new AuthService({
    db: options.db,
    tokens,
    limiter: new LoginLimiter(options.loginLimits, now),
    refreshTtlSeconds: REFRESH_TTL_SECONDS,
    refreshRetryWindowSeconds: options.refreshRetryWindowSeconds,
    uploadWindowSeconds: UPLOAD_WINDOW_SECONDS,
    now,
    projects: options.projects,
  });

  const guard: Auth["guard"] = (app, { platformAdmin = false, outbox = false } = {}) =>
    async function authGuard(request: FastifyRequest, reply: FastifyReply) {
      const token = BEARER.exec(request.headers.authorization ?? "")?.[1];
      const user = token ? await tokens.verify(token, app) : undefined;
      if (!user) {
        reply.header("www-authenticate", "Bearer");
        return sendError(reply, 401, messages().auth.invalidAccessToken);
      }
      if (platformAdmin && !user.isPlatformAdmin) {
        return sendError(reply, 403, messages().auth.platformAdminOnly);
      }
      if (user.uploadUntil && !outbox) {
        return sendError(reply, 403, messages().auth.uploadOnly);
      }
      setCurrentUser(request, user);
    };
  const cipher = options.dbKeySecret ? new KeyCipher(options.dbKeySecret) : undefined;
  const dbKeys = new DbKeys(options.db, cipher, UPLOAD_WINDOW_SECONDS, now);

  return {
    mobileRoutes: mobileRoutes(service, dbKeys, new PushTokens(options.db, now), guard("mobile")),
    adminRoutes: adminRoutes(service),
    accounts: new AccountAccess(options.db, UPLOAD_WINDOW_SECONDS, now),
    async noteClientVersion(user, version) {
      if (user.app !== "mobile") return;
      await options.db.transaction((tx) =>
        noteDeviceVersion(tx, user.sessionId, version.appVersion, version.maxSchemaVersion),
      );
    },
    guard,
    async socketUser(token, app) {
      const verified = await tokens.verifyUntil(token, app);
      return verified && !verified.user.uploadUntil ? verified : undefined;
    },
    dbKeys,
    startKeyCopyRetention: (deps) => startKeyCopyRetention(dbKeys, deps),
  };
}
