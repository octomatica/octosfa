// Module `projects`: tenants and projects (task 0.10, ADR-0001, ADR-0003).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth } from "../auth/index.ts";
import { type ProjectAccess, projectAccess } from "./access.ts";
import { type PlatformDatabase, projectName, type Transaction } from "./platform/store.ts";
import { adminRoutes } from "./routes.ts";
import { ProjectsService } from "./service.ts";

export { ADMIN_PROJECT_ROLES, type ProjectAccess, type ProjectFilter } from "./access.ts";

/**
 * What `auth` needs from `projects` at mobile sign-in: the project name for the response
 * (ADR-0002). Runs inside the sign-in transaction of the sfa_platform pool.
 */
export interface ProjectDirectory {
  projectName(tx: Transaction, projectId: string): Promise<string | undefined>;
}

export const projectDirectory: ProjectDirectory = { projectName };

export interface ProjectsOptions {
  /** sfa_app pool: everything inside one tenant. */
  appDb: AppDatabase;
  /** sfa_platform pool (the one `auth` opens): list and create tenants, tenant of a project. */
  platformDb: PlatformDatabase;
  auth: Auth;
  /** Access rules; tests replace them to check RLS alone (S0-P3). */
  access?: ProjectAccess | undefined;
}

export interface Projects {
  /** `/tenants`, `/tenants/{tenantId}/projects`, `/projects/{projectId}` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
}

export function createProjects(options: ProjectsOptions): Projects {
  const service = new ProjectsService({
    appDb: options.appDb,
    platformDb: options.platformDb,
    access: options.access ?? projectAccess,
  });
  return { adminRoutes: adminRoutes(service, options.auth) };
}
