// Module `config`: visit-config versions of a project (task 1.4, RFC-0 «Версионирование», RFC-2).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth } from "../auth/index.ts";
import type { Projects } from "../projects/index.ts";
import { adminRoutes } from "./routes.ts";
import { ConfigService } from "./service.ts";

export interface ConfigOptions {
  /** sfa_app pool: versions are read and written with the project's context. */
  appDb: AppDatabase;
  auth: Auth;
  /** Which tenant a project is in and the user's role there. */
  projects: Pick<Projects, "adminScope">;
  /** Clock of `published_at`; tests fix it. */
  now?: () => Date;
}

export interface Config {
  /** `/projects/{projectId}/config-versions…` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
}

export function createConfig(options: ConfigOptions): Config {
  const service = new ConfigService({
    appDb: options.appDb,
    adminScope: (user, projectId) => options.projects.adminScope(user, projectId),
    ...(options.now ? { now: options.now } : {}),
  });
  return { adminRoutes: adminRoutes(service, options.auth) };
}
