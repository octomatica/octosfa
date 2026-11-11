// Module `access-log`: the journal of Platform admin access to client data (task 7.3, ADR-0085).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
//
// The third user of the sfa_platform pool after `auth` and the platform part of `projects`
// (ADR-0001, ADR-0085): it alone reads the journal, sets the status of a response and cleans up.
import type { AppDatabase } from "@sfa/db";
import type { PlatformDatabase } from "@sfa/db/platform";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { type Auth, requestUser } from "../auth/index.ts";
import { type ApiKeyActor, createRecorder } from "./recorder.ts";
import { deleteExpired, listAdmins, listEntries, setStatus } from "./repository.ts";
import { type AccessLogRetentionDeps, startAccessLogRetention } from "./retention.ts";
import { adminRoutes } from "./routes.ts";

export type { ApiKeyActor } from "./recorder.ts";
export type { AccessLogRetentionDeps } from "./retention.ts";
export { CSV_MAX_ROWS, PAGE_SIZE } from "./routes.ts";

export interface AccessLogOptions {
  /** The sfa_app pool the other modules would get. */
  appDb: AppDatabase;
  platformDb: PlatformDatabase;
  auth: Auth;
}

export interface AccessLog {
  /**
   * `appDb` for every other module: a transaction under a client context in an HTTP request of a
   * Platform admin also writes the journal, in the same transaction.
   */
  appDb: AppDatabase;
  /** Global preHandler (callback style) of the app: the scope of the request for `appDb`. */
  bindRequest(request: FastifyRequest, reply: FastifyReply, done: () => void): void;
  /**
   * The request came with the API key of a project (ADR-0132 п. 5): the journal gets a row of the
   * key for each client context the request works under, as for a Platform admin.
   */
  actAsApiKey(request: FastifyRequest, key: ApiKeyActor): void;
  /** Global onResponse of the app: the status of the response on the request's rows. */
  recordStatus(request: FastifyRequest, reply: FastifyReply): Promise<void>;
  /** `/access-log…` under the admin prefix, Platform admin only. */
  adminRoutes: FastifyPluginAsyncZod;
  /** Starts the daily cleanup of rows past 24 months; the result stops it. */
  startRetention(deps: AccessLogRetentionDeps): () => Promise<void>;
  /** One cleanup run: the number of rows deleted. */
  deleteExpired(): Promise<number>;
}

export function createAccessLog(options: AccessLogOptions): AccessLog {
  const { platformDb } = options;
  const recorder = createRecorder(options.appDb, requestUser);
  const reader = {
    list: listEntries.bind(null, platformDb),
    admins: () => listAdmins(platformDb),
  };
  return {
    appDb: recorder.db,
    bindRequest: recorder.bind,
    actAsApiKey: recorder.actAsApiKey,
    async recordStatus(request, reply) {
      const key = recorder.touchedKey(request);
      if (!key) return;
      // After the response: a failure costs the status only, the row is already there.
      try {
        await setStatus(platformDb, key, reply.statusCode);
      } catch (err) {
        request.log.warn({ err, event: "access_log.status_failed" }, "access log status not set");
      }
    },
    adminRoutes: adminRoutes(reader, options.auth),
    startRetention: (deps) => startAccessLogRetention(() => deleteExpired(platformDb), deps),
    deleteExpired: () => deleteExpired(platformDb),
  };
}
