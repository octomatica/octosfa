// Module `sync`: mobile pull and config download (task 1.6, RFC-1 «Синхронизация вниз», ADR-0019);
// the device clock header of mobile requests (RFC-1 «Время»). Outbox push is the visits module.
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth } from "../auth/index.ts";
import type { SyncOutlets } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import { mobileRoutes } from "./routes.ts";
import { SyncService } from "./service.ts";

export {
  DEVICE_TIME_HEADER,
  isDeviceTime,
  noteDeviceTime,
  optionalDeviceTime,
  requiredDeviceTime,
} from "./device-time.ts";

export interface SyncOptions {
  /** sfa_app pool: a pull reads one snapshot with the project context. */
  appDb: AppDatabase;
  auth: Auth;
  /** Stream `outlets` (`syncOutlets` of the `catalog` module). */
  outlets: SyncOutlets;
  /** Published config versions (`configDocuments` of the `config` module). */
  configs: ConfigDocuments;
  /** Clock of the device-time skew; tests move it. */
  now?: () => Date;
}

export interface Sync {
  /** `POST /projects/{projectId}/sync/pull`, `GET /projects/{projectId}/config/{version}`. */
  mobileRoutes: FastifyPluginAsyncZod;
}

export function createSync(options: SyncOptions): Sync {
  const service = new SyncService({
    appDb: options.appDb,
    outlets: options.outlets,
    configs: options.configs,
  });
  return { mobileRoutes: mobileRoutes(service, options.auth, options.now ?? (() => new Date())) };
}
