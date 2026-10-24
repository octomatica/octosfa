// HTTP of `auth`: mobile (`/api/mobile/v1/auth/*`) and admin (`/api/admin/v1/auth/*`) sign-in.
// Admin refresh token lives only in an httpOnly cookie (ADR-0002); mobile gets it in the body and
// keeps it in Keychain / Keystore (RFC-1).
import type { FastifyReply, preHandlerAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { messages } from "../../i18n/index.ts";
import type { DbKeys } from "./db-keys.ts";
import type { PushSettings, PushTokens } from "./push-tokens.ts";
import { currentUserOf } from "./request-user.ts";
import type { AuthService, LoginResult, SignedIn } from "./service.ts";

export const ErrorResponse = z
  .object({ statusCode: z.number().int(), error: z.string(), message: z.string() })
  .meta({ id: "ErrorResponse" });

const STATUS_TEXT = {
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  429: "Too Many Requests",
  503: "Service Unavailable",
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

const MESSAGES = () => messages().auth;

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
      return sendError(reply, 429, MESSAGES().rateLimited);
    case "deactivated":
      return sendError(reply, 403, MESSAGES().deactivated);
    case "app_not_allowed":
      return sendError(
        reply,
        403,
        app === "mobile" ? MESSAGES().mobileNotAllowed : MESSAGES().adminNotAllowed,
      );
    default:
      return sendError(reply, 401, MESSAGES().invalidCredentials);
  }
}

const tokens = (s: SignedIn) => ({
  access_token: s.accessToken,
  access_expires_in: s.accessExpiresIn,
  refresh_token: s.refreshToken,
  refresh_expires_in: s.refreshExpiresIn,
});

const DbKeyParams = z.object({
  db_id: z.uuid().meta({ description: "Open id of the local database file (ADR-0042 п. 6)" }),
});

/** 256-bit key of the local database, 64 lowercase hex chars (SQLCipher raw key). */
const dbKey = z
  .string()
  .regex(/^[0-9a-f]{64}$/, "must be 64 lowercase hex characters")
  .meta({ description: "256-bit key of the local database, 64 lowercase hex characters" });

const DbKey = z.object({ key: dbKey }).meta({ id: "DbKey" });

/**
 * ADR-0042 п. 8: why the copy is not given. Only `db_key_not_found` lets the phone delete the
 * database; any other 404 (a missing route, a proxy) keeps it.
 */
const DbKeyRefused = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(["db_key_not_found", "other_user"]),
  })
  .meta({
    id: "DbKeyRefused",
    description:
      "db_key_not_found (404) — there is no key to give: delete the database. other_user (409) — the database holds data of another user whose copy is alive: keep it, that user must sign in",
  });

function sendKeyRefused(reply: FastifyReply, code: "db_key_not_found" | "other_user") {
  const status = code === "other_user" ? 409 : 404;
  return reply.code(status).send({
    statusCode: status,
    error: STATUS_TEXT[status],
    message: code === "other_user" ? MESSAGES().keyOfOtherUser : MESSAGES().keyNotFound,
    code,
  });
}

const PushTokenRequest = z
  .object({
    token: z
      .string()
      .min(1)
      .max(4096)
      .regex(/^[\x21-\x7e]+$/, "must be printable ASCII without spaces")
      .meta({ description: "FCM registration token of the installation" }),
    platform: z.enum(["android", "ios"]),
    locale: z
      .enum(["en", "ru"])
      .meta({ description: "Language of the app's interface: the language of notification texts" }),
  })
  .meta({ id: "PushTokenRequest" });

const PushSettingsBody = z
  .object({
    tasks: z.boolean().meta({ description: "«Tasks»: a new task" }),
    chat_messages: z.boolean().meta({
      description: "«Chat messages»: direct, group and team chats; announcements always come",
    }),
  })
  .meta({ id: "PushSettings" });

const PushSettingsUpdate = PushSettingsBody.partial().meta({
  id: "PushSettingsUpdate",
  description: "Only the switches to change; the others keep their value",
});

const pushSettings = (s: PushSettings) => ({ tasks: s.tasks, chat_messages: s.chatMessages });

export function mobileRoutes(
  service: AuthService,
  keys: DbKeys,
  push: PushTokens,
  signedIn: preHandlerAsyncHookHandler,
): FastifyPluginAsyncZod {
  return async (app) => {
    app.put(
      "/me/push-token",
      {
        preHandler: signedIn,
        schema: {
          summary: "Save the push token of this installation (repeatable)",
          description:
            "ADR-0116 п. 3: the token is bound to the device of the session; a token saved by another user of the same installation moves here. Send after sign-in, when FCM renews the token and when the interface language changes. 403 — the device is revoked or the session signed out, nothing saved.",
          body: PushTokenRequest,
          response: { 204: z.null(), 400: ErrorResponse, 401: ErrorResponse, 403: ErrorResponse },
        },
      },
      async (request, reply) => {
        const result = await push.save(currentUserOf(request), request.body, request.log);
        if (!result.ok) return sendError(reply, 403, MESSAGES().pushSignedOut);
        return reply.code(204).send(null);
      },
    );

    app.delete(
      "/me/push-token",
      {
        preHandler: signedIn,
        schema: {
          summary: "Delete the push token of this installation (repeatable)",
          description:
            "ADR-0116 п. 3: send before sign-out; the server also clears the token at sign-out, revocation and deactivation.",
          response: { 204: z.null(), 401: ErrorResponse, 403: ErrorResponse },
        },
      },
      async (request, reply) => {
        await push.delete(currentUserOf(request), request.log);
        return reply.code(204).send(null);
      },
    );

    app.get(
      "/me/push-settings",
      {
        preHandler: signedIn,
        schema: {
          summary: "Notification settings of this installation",
          description:
            "ADR-0116 п. 8: a switched off kind is not sent at all. Every kind is on by default.",
          response: { 200: PushSettingsBody, 401: ErrorResponse, 403: ErrorResponse },
        },
      },
      async (request) => pushSettings(await push.settings(currentUserOf(request))),
    );

    app.put(
      "/me/push-settings",
      {
        preHandler: signedIn,
        schema: {
          summary: "Change notification settings of this installation",
          description:
            "ADR-0116 п. 8: changes only the switches in the body and answers the whole settings. 403 — the device is revoked or the session signed out, nothing changed.",
          body: PushSettingsUpdate,
          response: {
            200: PushSettingsBody,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await push.updateSettings(currentUserOf(request), {
          tasks: request.body.tasks,
          chatMessages: request.body.chat_messages,
        });
        if (!result.ok) return sendError(reply, 403, MESSAGES().pushSignedOut);
        return pushSettings(result.value);
      },
    );

    app.put(
      "/db-keys/:db_id",
      {
        preHandler: signedIn,
        schema: {
          summary: "Save the copy of the local database key (repeatable)",
          description:
            "ADR-0042: the copy belongs to the user and the database and is bound to the device of the session; a repeated save overwrites it. 403 — the device is revoked, nothing saved. 503 — the server keeps no copies (not configured): try again later.",
          params: DbKeyParams,
          body: DbKey,
          response: {
            204: z.null(),
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await keys.save(
          currentUserOf(request),
          request.params.db_id,
          request.body.key,
          request.log,
        );
        if (result.ok) return reply.code(204).send(null);
        if (result.reason === "device_revoked") {
          return sendError(reply, 403, MESSAGES().keyDeviceRevoked);
        }
        return sendError(reply, 503, MESSAGES().keysUnavailable);
      },
    );

    app.get(
      "/db-keys/:db_id",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "The copy of the local database key, after a new sign-in on a phone that lost it",
          description:
            "ADR-0042: only the user's own copy, whose device is not revoked and signed in or refreshed within 30 days. 404 `db_key_not_found` — there is no key to give: delete the database. 409 `other_user` — another user of this database has a live copy: keep the database. 503 — not configured: keep the database and try again later.",
          params: DbKeyParams,
          response: {
            200: DbKey,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: DbKeyRefused,
            409: DbKeyRefused,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await keys.issue(currentUserOf(request), request.params.db_id, request.log);
        if (result.ok) return { key: result.key };
        if (result.reason === "unavailable") {
          return sendError(reply, 503, MESSAGES().keysUnavailable);
        }
        return sendKeyRefused(
          reply,
          result.reason === "other_user" ? "other_user" : "db_key_not_found",
        );
      },
    );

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
            message: MESSAGES().wipe,
            code: result.wipe,
          });
        }
        if (!result.ok) return sendError(reply, 401, MESSAGES().invalidToken);
        const until = result.value.user.uploadUntil;
        return { ...tokens(result.value), ...(until ? { upload_until: until.toISOString() } : {}) };
      },
    );

    app.post(
      "/auth/logout",
      {
        schema: {
          summary:
            "Sign out: revokes the session of the refresh token; unknown, used or expired tokens are ignored",
          body: MobileRefreshRequest,
          response: { 204: z.null() },
        },
      },
      async (request, reply) => {
        await service.logout("mobile", request.body.refresh_token, request.log);
        return reply.code(204).send(null);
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
          return sendError(reply, 401, MESSAGES().invalidToken);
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
