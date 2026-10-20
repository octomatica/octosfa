// Module `plans`: the visit plan — rules, their file, the planned visits of the window and their
// daily expansion (task 3.2, RFC-0 «Исполнение», ADR-0036, ADR-0039).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth, CurrentUser } from "../auth/index.ts";
import type { PlanOutlets } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { AdminProjectScope, ProjectLookup } from "../projects/index.ts";
import type { PlanLinks } from "../visits/index.ts";
import { planRepository } from "./repository.ts";
import { adminRoutes } from "./routes.ts";
import { expandAll, type PlanSchedulerDeps, startPlanScheduler } from "./scheduler.ts";
import { PlanService } from "./service.ts";
import { planOutletIds, planPage, type SyncPlanRow, windowStart } from "./sync-plans.ts";

export { PLAN_RULE_COLUMNS } from "./rule-rows.ts";
export { EXPANSION_INTERVAL_MS } from "./scheduler.ts";
export type { SyncPlanRow };

export interface PlansOptions {
  /** sfa_app pool: everything runs with the tenant and project of the request. */
  appDb: AppDatabase;
  auth: Auth;
  /** The tenant and the user's role in a project of the admin app (`adminScope` of `projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** The project, its field workers and every live project (`projectLookup` of `projects`). */
  people: Pick<ProjectLookup, "get" | "fieldWorkers" | "fieldWorkerAccounts" | "liveProjects">;
  /** Outlets and assignments (`planOutlets` of `catalog`). */
  outlets: PlanOutlets;
  /** Templates of the current version (`configDocuments` of `config`). */
  configs: Pick<ConfigDocuments, "currentTemplateKeys">;
  /** Links of visits to the plan (`planLinks` of `visits`). */
  links: PlanLinks;
  /** Clock; tests move it. */
  now?: () => Date;
}

export interface Plans {
  /**
   * `/projects/{projectId}/plan-rules…` and `/projects/{projectId}/plan` under the admin prefix.
   */
  adminRoutes: FastifyPluginAsyncZod;
  /** One run of the daily expansion over every live project; resolves with the failed count. */
  expandAll(): Promise<number>;
  /** Starts the hourly expansion (ADR-0039 п. 6); the result stops it. */
  startScheduler(
    options: Pick<PlanSchedulerDeps, "logger" | "onError" | "intervalMs">,
  ): () => Promise<void>;
}

export function createPlans(options: PlansOptions): Plans {
  const service = new PlanService({
    appDb: options.appDb,
    adminScope: options.adminScope,
    people: options.people,
    outlets: options.outlets,
    configs: options.configs,
    links: options.links,
    now: options.now ?? (() => new Date()),
  });
  const schedulerDeps = (rest: Pick<PlanSchedulerDeps, "logger" | "onError" | "intervalMs">) => ({
    projects: () => options.people.liveProjects(),
    expand: (project: { id: string; tenantId: string; timezone: string }) =>
      service.expandProject(project),
    ...rest,
  });
  return {
    adminRoutes: adminRoutes(service, options.auth),
    expandAll: () => expandAll(schedulerDeps({ logger: silentLogger })),
    startScheduler: (rest) => startPlanScheduler(schedulerDeps(rest)),
  };
}

const silentLogger = { info: () => {}, error: () => {} };

/**
 * Plan rules for the publication of a visit config (`config`, ADR-0039 п. 3), inside its
 * transaction with the project context.
 */
export interface PlanTemplates {
  /** Active rules naming a template not among `keys`: the key and the number of rules. */
  withoutTemplate(
    tx: Transaction,
    keys: readonly string[],
  ): Promise<{ templateKey: string; rules: number }[]>;
}

export const planTemplates: PlanTemplates = { withoutTemplate: planRepository.withoutTemplate };

/**
 * The planned visit of a received visit (`visits`, task 3.4, ADR-0036 п. 1), inside its
 * transaction with the project context, after the shared `change_seq` lock.
 */
export interface VisitPlans {
  /** The active planned visit of the user at the outlet on the local date; `undefined` — none. */
  activePlanId(
    tx: Transaction,
    day: { userId: string; outletId: string; date: string },
  ): Promise<string | undefined>;
}

export const visitPlans: VisitPlans = { activePlanId: planRepository.activePlanId };

/**
 * Stream `plans` of the mobile pull (RFC-1, ADR-0041), inside the caller's snapshot transaction
 * with project context. `from` is the first day of the device window (`windowStart`).
 */
export interface SyncPlans {
  /** Yesterday in the project's time zone: the first day of the window «yesterday … +7». */
  windowStart(timezone: string, now: Date): string;
  /** The outlets of the user's active planned visits on `from` and later, sorted. */
  outletIds(tx: Transaction, userId: string, from: string): Promise<string[]>;
  /**
   * Up to `limit` planned visits of the user on `from` and later with `change_seq` above
   * `afterSeq`, in `change_seq` order, deactivated ones included; none at `excludedOutletIds`.
   */
  page(
    tx: Transaction,
    userId: string,
    from: string,
    excludedOutletIds: readonly string[],
    afterSeq: number,
    limit: number,
  ): Promise<SyncPlanRow[]>;
}

export const syncPlans: SyncPlans = { windowStart, outletIds: planOutletIds, page: planPage };
