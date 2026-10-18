// Module `auth`: sign-in, tokens, devices, roles (task 0.6, ADR-0002).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ProjectDirectory } from "../projects/index.ts";
import { LoginLimiter, type LoginLimits } from "./rate-limit.ts";
import type { App, CurrentUser } from "./roles.ts";
import { adminRoutes, mobileRoutes, sendError } from "./routes.ts";
import { AuthService } from "./service.ts";
import type { AuthDatabase } from "./store.ts";
import { AccessTokens } from "./tokens.ts";

export { runAddProjectMember, runCreatePlatformAdmin, runResetPassword } from "./commands.ts";
export { hashPassword } from "./password.ts";
export type { LoginLimits } from "./rate-limit.ts";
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
  /** Clock; tests move it. */
  now?: () => Date;
}

export interface Auth {
  /** `/auth/login`, `/auth/refresh` under the mobile prefix. */
  mobileRoutes: FastifyPluginAsyncZod;
  /** `/auth/login`, `/auth/refresh`, `/auth/logout` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
  /**
   * preHandler of a protected route: 401 without a valid access token of `app`, 403 if
   * `platformAdmin` is required and the user is not one. Then `currentUser(request)` works.
   */
  guard(app: App, options?: { platformAdmin?: boolean }): preHandlerAsyncHookHandler;
}

const users = new WeakMap<FastifyRequest, CurrentUser>();

/** The user of a request that passed `auth.guard`. Throws on an unguarded route (a bug). */
export function currentUser(request: FastifyRequest): CurrentUser {
  const user = users.get(request);
  if (!user) throw new Error("currentUser() on a route without auth.guard()");
  return user;
}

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
    now,
    projects: options.projects,
  });

  return {
    mobileRoutes: mobileRoutes(service),
    adminRoutes: adminRoutes(service),
    guard(app, { platformAdmin = false } = {}) {
      return async function authGuard(request: FastifyRequest, reply: FastifyReply) {
        const token = BEARER.exec(request.headers.authorization ?? "")?.[1];
        const user = token ? await tokens.verify(token, app) : undefined;
        if (!user) {
          reply.header("www-authenticate", "Bearer");
          return sendError(reply, 401, "Missing, invalid or expired access token");
        }
        if (platformAdmin && !user.isPlatformAdmin) {
          return sendError(reply, 403, "Platform admin only");
        }
        users.set(request, user);
      };
    },
  };
}
