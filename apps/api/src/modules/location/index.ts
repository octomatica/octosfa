// Module `location`: the lazy location log (#53, task L.3, ADR-0124) — points the app measured
// anyway, sent up in batches, read on «Карта дня» of the admin; the settings «Журнал координат».
// Not a stream of the pull: points never go down.
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth, CurrentUser } from "../auth/index.ts";
import type { AdminProjectScope, OrgStructure, ProjectSettings } from "../projects/index.ts";
import { adminRoutes } from "./admin-routes.ts";
import { mobileRoutes } from "./routes.ts";
import { LocationService } from "./service.ts";

export interface LocationOptions {
  /** sfa_app pool: everything runs with the tenant and project of the request. */
  appDb: AppDatabase;
  auth: Auth;
  /** The tenant and the user's role in a project of the admin app (`adminScope` of `projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** Subtree of a supervisor, members of the project (`orgStructure` of `projects`). */
  org: Pick<OrgStructure, "subtree" | "member">;
  /** The switch, the term and the time zone (`projectSettings` of `projects`). */
  settings: Pick<ProjectSettings, "locationLog" | "setLocationLog" | "timezone">;
  /** Clock of the skew and the term; tests move it. */
  now?: (() => Date) | undefined;
}

export interface Location {
  /** `POST /projects/{projectId}/location-points` under the mobile prefix. */
  mobileRoutes: FastifyPluginAsyncZod;
  /** `GET …/location-points`, `GET`/`PATCH …/location-settings` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
}

export function createLocation(options: LocationOptions): Location {
  const service = new LocationService({
    appDb: options.appDb,
    adminScope: options.adminScope,
    org: options.org,
    settings: options.settings,
    now: options.now ?? (() => new Date()),
  });
  return {
    mobileRoutes: mobileRoutes(service, options.auth),
    adminRoutes: adminRoutes(service, options.auth),
  };
}
