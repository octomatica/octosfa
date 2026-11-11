// Module `config`: visit-config versions of a project and its draft (task 1.4; task 2.8, ADR-0028;
// RFC-0 «Версионирование», RFC-2).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth } from "../auth/index.ts";
import type { ConfigCatalog } from "../catalog/index.ts";
import type { PlanTemplates } from "../plans/index.ts";
import type { Projects } from "../projects/index.ts";
import {
  currentCurrency,
  currentProductLists,
  currentTemplateKeys,
  currentVersion,
  findDocument,
  findVersion,
  type PublishedVersion,
} from "./documents.ts";
import { adminRoutes } from "./routes.ts";
import { ConfigService } from "./service.ts";

export interface ConfigOptions {
  /** sfa_app pool: versions are read and written with the project's context. */
  appDb: AppDatabase;
  auth: Auth;
  /** Which tenant a project is in and the user's role there. */
  projects: Pick<Projects, "adminScope">;
  /** Names of the project catalog for the publication checks (`catalog`, ADR-0028 п. 7). */
  catalog: ConfigCatalog;
  /** Plan rules whose template a new version lost (`planTemplates` of `plans`, ADR-0039 п. 3). */
  plans: PlanTemplates;
  /** Clock of `published_at`; tests fix it. */
  now?: () => Date;
}

export interface Config {
  /** `/projects/{projectId}/config-versions…` and `…/config-draft…` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
}

export function createConfig(options: ConfigOptions): Config {
  const service = new ConfigService({
    appDb: options.appDb,
    adminScope: (user, projectId) => options.projects.adminScope(user, projectId),
    catalog: (tx, projectId) => options.catalog.get(tx, projectId),
    planRulesWithoutTemplate: (tx, keys) => options.plans.withoutTemplate(tx, keys),
    outdatedDevices: (projectId, schemaVersion) =>
      options.auth.accounts.outdatedDevices(projectId, schemaVersion),
    ...(options.now ? { now: options.now } : {}),
  });
  return { adminRoutes: adminRoutes(service, options.auth) };
}

export type { PublishedVersion } from "./documents.ts";

/**
 * Published versions for visit acceptance (ADR-0017) and the mobile pull and config (ADR-0019),
 * inside the caller's transaction with the project context.
 */
export interface ConfigDocuments {
  /** The document of version `version` of the project; `undefined` if it is not published. */
  find(tx: Transaction, projectId: string, version: number): Promise<unknown>;
  /** Version `version` with the id of its row (ETag); `undefined` if it is not published. */
  findVersion(
    tx: Transaction,
    projectId: string,
    version: number,
  ): Promise<PublishedVersion | undefined>;
  /** Number of the current published version; `null` — nothing is published. */
  currentVersion(tx: Transaction, projectId: string): Promise<number | null>;
  /**
   * Keys of the SKU lists the current published version refers to (`repeat.product_list`,
   * ADR-0031 п. 1), sorted; nothing published — none.
   */
  currentProductLists(tx: Transaction, projectId: string): Promise<string[]>;
  /**
   * Keys of the templates of the current published version, sorted; `null` — nothing is
   * published (plan rules, ADR-0039 п. 3).
   */
  currentTemplateKeys(tx: Transaction, projectId: string): Promise<string[] | null>;
  /** ISO 4217 currency of the current published version; `null` — nothing is published. */
  currentCurrency(tx: Transaction, projectId: string): Promise<string | null>;
}

export const configDocuments: ConfigDocuments = {
  find: findDocument,
  findVersion,
  currentVersion,
  currentProductLists,
  currentTemplateKeys,
  currentCurrency,
};
