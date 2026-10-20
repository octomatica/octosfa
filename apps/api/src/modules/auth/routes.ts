// HTTP of `auth`: mobile (`/api/mobile/v1/auth/*`) and admin (`/api/admin/v1/auth/*`) sign-in.
// Admin refresh token lives only in an httpOnly cookie (ADR-0002); mobile gets it in the body and
// keeps it in Keychain / Keystore (RFC-1).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AuthService, LoginResult, SignedIn } from "./service.ts";

export const ErrorResponse = z
  .object({ statusCode: z.number().int(), error: z.string(), message: z.string() })
  .meta({ id: "ErrorResponse" });

const STATUS_TEXT = {
  401: "Unauthorized",
  403: "Forbidden",
  429: "Too Many Requests",
} as const;

/**
 * ADR-0038: the mobile app must delete its local data (the device is revoked, or the upload window
 * of a deactivated user is over) and show the sign-in screen.
 */
export const AccessRevoked = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(["user_deactivated", "device_revoked"]),
  })
  .meta({
    id: "AccessRevoked",
    description:
      "The device is revoked or the upload window of a deactivated user is over (ADR-0038): delete local data, unsent outbox included, and show the sign-in screen",
  });

export function sendError(reply: FastifyReply, status: keyof typeof STATUS_TEXT, message: string) {
  return reply.code(status).send({ statusCode: status, error: STATUS_TEXT[status], message });
}

const MESSAGES = {
  invalidCredentials: "Invalid email or password",
  rateLimited: "Too many sign-in attempts, try again later",
  invalidToken: "Invalid or expired refresh token",
  mobileNotAllowed: "This account cannot sign in to the mobile app",
  deactivated: "This account is deactivated",
  wipe: "Access revoked: delete local data and sign in again",
  adminNotAllowed: "This account cannot sign in to the admin app",
};

const email = z.string().trim().min(1).max(320);
const password = z.string().min(1).max(1024);

const tokenPair = {
  access_token: z.string(),
  /** Seconds. */
  access_expires_in: z.number().int(),
  refresh_token: z.string(),
  /** Seconds. */
  refresh_expires_in: z.number().int(),
};

const DeviceRegistration = z
  .object({
    device_id: z.string().min(1).max(200),
    model: z.string().min(1).max(200),
    os_version: z.string().min(1).max(100),
    app_version: z.string().min(1).max(50),
  })
  .meta({ id: "DeviceRegistration" });

const MobileLoginRequest = z
  .object({ email, password, device: DeviceRegistration })
  .meta({ id: "MobileLoginRequest" });

const MobileLoginResponse = z
  .object({
    ...tokenPair,
    user: z.object({ id: z.uuid(), name: z.string(), email: z.string() }),
    /** The one project of the field worker or supervisor (ADR-0002). */
    project: z.object({ id: z.uuid(), name: z.string() }),
  })
  .meta({ id: "MobileLoginResponse" });

const MobileRefreshRequest = z
  .object({ refresh_token: z.string().min(1).max(200) })
  .meta({ id: "MobileRefreshRequest" });

const MobileTokens = z
  .object({
    ...tokenPair,
    /**
     * Set for a deactivated user (ADR-0038): until this time the access token is accepted only by
     * the visit and photo upload; pull answers 403. Then refresh answers 403 `AccessRevoked`.
     */
    upload_until: z.iso.datetime().optional().meta({
      description:
        "Deactivated user (ADR-0038): until this time the access token is accepted only by visit and photo upload, other routes answer 403; then refresh answers 403 AccessRevoked",
    }),
  })
  .meta({ id: "MobileTokens" });

const AdminLoginRequest = z.object({ email, password }).meta({ id: "AdminLoginRequest" });

const AdminSession = z
  .object({
    access_token: z.string(),
    /** Seconds. */
    access_expires_in: z.number().int(),
    user: z.object({
      id: z.uuid(),
      name: z.string(),
      email: z.string(),
      is_platform_admin: z.boolean(),
      memberships: z.array(
        z.object({
          tenant_id: z.uuid(),
          project_id: z.uuid(),
          role: z.enum(["project_admin", "observer", "supervisor", "field_worker"]),
        }),
      ),
    }),
  })
  .meta({ id: "AdminSession" });

function loginFailure(
  reply: FastifyReply,
  result: Exclude<LoginResult, { ok: true }>,
  app: string,
) {
  switch (result.reason) {
    case "rate_limited":
      reply.header("retry-after", String(result.retryAfter));
      return sendError(reply, 429, MESSAGES.rateLimited);
    case "deactivated":
      return sendError(reply, 403, MESSAGES.deactivated);
    case "app_not_allowed":
      return sendError(
        reply,
        403,
        app === "mobile" ? MESSAGES.mobileNotAllowed : MESSAGES.adminNotAllowed,
      );
    default:
      return sendError(reply, 401, MESSAGES.invalidCredentials);
  }
}

const tokens = (s: SignedIn) => ({
  access_token: s.accessToken,
  access_expires_in: s.accessExpiresIn,
  refresh_token: s.refreshToken,
  refresh_expires_in: s.refreshExpiresIn,
});

export function mobileRoutes(service: AuthService): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/auth/login",
      {
        schema: {
          summary: "Sign in from the mobile app and register the device",
          body: MobileLoginRequest,
          response: {
            200: MobileLoginResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            429: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const { device } = request.body;
        const result = await service.login(
          "mobile",
          {
            email: request.body.email,
            password: request.body.password,
            ip: request.ip,
            device: {
              deviceId: device.device_id,
              model: device.model,
              osVersion: device.os_version,
              appVersion: device.app_version,
            },
          },
          request.log,
        );
        if (!result.ok) return loginFailure(reply, result, "mobile");
        const { account, project } = result.value;
        if (!project) throw new Error("mobile sign-in without a project");
        return {
          ...tokens(result.value),
          user: { id: account.id, name: account.name, email: account.email },
          project,
        };
      },
    );

    app.post(
      "/auth/refresh",
      {
        schema: {
          summary: "Exchange a refresh token for a new token pair (rotation)",
          body: MobileRefreshRequest,
          response: { 200: MobileTokens, 401: ErrorResponse, 403: AccessRevoked },
        },
      },
      async (request, reply) => {
        const result = await service.refresh("mobile", request.body.refresh_token, request.log);
        if (!result.ok && result.reason === "wipe") {
          return reply.code(403).send({
            statusCode: 403,
            error: "Forbidden",
            message: MESSAGES.wipe,
            code: result.wipe,
          });
        }
        if (!result.ok) return sendError(reply, 401, MESSAGES.invalidToken);
        const until = result.value.user.uploadUntil;
        return { ...tokens(result.value), ...(until ? { upload_until: until.toISOString() } : {}) };
      },
    );
  };
}

/** Cookie of the admin refresh token: sent only to the admin auth endpoints. */
export const ADMIN_REFRESH_COOKIE = "sfa_admin_refresh";
const COOKIE_PATH = "/api/admin/v1/auth";

function refreshCookie(value: string, maxAgeSeconds: number): string {
  return [
    `${ADMIN_REFRESH_COOKIE}=${value}`,
    `Path=${COOKIE_PATH}`,
    `Max-Age=${maxAgeSeconds}`,
    "HttpOnly",
    "Secure",
    "SameSite=Strict",
  ].join("; ");
}

function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of header?.split(";") ?? []) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim() || undefined;
  }
  return undefined;
}

const adminSession = (s: SignedIn) => ({
  access_token: s.accessToken,
  access_expires_in: s.accessExpiresIn,
  user: {
    id: s.account.id,
    name: s.account.name,
    email: s.account.email,
    is_platform_admin: s.account.isPlatformAdmin,
    memberships: s.user.memberships.map((m) => ({
      tenant_id: m.tenantId,
      project_id: m.projectId,
      role: m.role,
    })),
  },
});

export function adminRoutes(service: AuthService): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/auth/login",
      {
        schema: {
          summary: "Sign in to the admin app; the refresh token is set as an httpOnly cookie",
          body: AdminLoginRequest,
          response: {
            200: AdminSession,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            429: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await service.login(
          "admin",
          { email: request.body.email, password: request.body.password, ip: request.ip },
          request.log,
        );
        if (!result.ok) return loginFailure(reply, result, "admin");
        reply.header(
          "set-cookie",
          refreshCookie(result.value.refreshToken, result.value.refreshExpiresIn),
        );
        return adminSession(result.value);
      },
    );

    app.post(
      "/auth/refresh",
      {
        schema: {
          summary: "New access token from the refresh cookie; the cookie is rotated",
          response: { 200: AdminSession, 401: ErrorResponse },
        },
      },
      async (request, reply) => {
        const token = readCookie(request.headers.cookie, ADMIN_REFRESH_COOKIE);
        const result = token ? await service.refresh("admin", token, request.log) : undefined;
        if (!result?.ok) {
          reply.header("set-cookie", refreshCookie("", 0));
          return sendError(reply, 401, MESSAGES.invalidToken);
        }
        reply.header(
          "set-cookie",
          refreshCookie(result.value.refreshToken, result.value.refreshExpiresIn),
        );
        return adminSession(result.value);
      },
    );

    app.post(
      "/auth/logout",
      {
        schema: {
          summary: "Sign out: revokes the session of the refresh cookie and clears it",
          response: { 204: z.null() },
        },
      },
      async (request, reply) => {
        const token = readCookie(request.headers.cookie, ADMIN_REFRESH_COOKIE);
        if (token) await service.logout("admin", token, request.log);
        reply.header("set-cookie", refreshCookie("", 0));
        return reply.code(204).send(null);
      },
    );
  };
}
