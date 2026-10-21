// Module `tasks`: supervisor tasks (slice 4, task 4.6, RFC-0 «Исполнение», ADR-0050, ADR-0054) —
// setting from the phone and the admin app, change and cancellation, the example photo, stream
// `tasks` of the pull.
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth, CurrentUser } from "../auth/index.ts";
import type { VisitOutlets } from "../catalog/index.ts";
import type { AdminProjectScope, OrgStructure, ProjectSettings } from "../projects/index.ts";
import type { PhotoStorage } from "../visits/index.ts";
import { adminRoutes } from "./admin-routes.ts";
import {
  type ClosingVisit,
  closeByVisit,
  findForVisit,
  releaseByVisit,
  syncTaskPage,
  type TaskRow,
  type VisitTaskRow,
} from "./repository.ts";
import { mobileRoutes } from "./routes.ts";
import { TasksService } from "./service.ts";

export interface TasksOptions {
  /** sfa_app pool: everything runs with the tenant and project of the request. */
  appDb: AppDatabase;
  auth: Auth;
  /** The tenant and the user's role in a project of the admin app (`adminScope` of `projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** Subtree and members of the project (`orgStructure` of `projects`). */
  org: OrgStructure;
  /** Outlets of the project (`visitOutlets` of `catalog`). */
  outlets: Pick<VisitOutlets, "describe">;
  /** Time zone and photo retention of the project (`projectSettings` of `projects`). */
  settings: Pick<ProjectSettings, "timezone" | "photoRetentionMonths">;
  /** Photo storage (the one of `visits`); unset — example photo routes answer 503. */
  storage: PhotoStorage | undefined;
  /** Clock; tests move it. */
  now?: () => Date;
}

export interface Tasks {
  /** `PUT`/`PATCH /projects/{projectId}/tasks/{taskId}`, `…/example-photo…` under the mobile prefix. */
  mobileRoutes: FastifyPluginAsyncZod;
  /** `/projects/{projectId}/tasks…` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
}

export function createTasks(options: TasksOptions): Tasks {
  const service = new TasksService({
    appDb: options.appDb,
    adminScope: options.adminScope,
    org: options.org,
    outlets: options.outlets,
    settings: options.settings,
    storage: options.storage,
    now: options.now ?? (() => new Date()),
  });
  return {
    mobileRoutes: mobileRoutes(service, options.auth),
    adminRoutes: adminRoutes(service, options.auth),
  };
}

/** A task of stream `tasks` with its `change_seq`. */
export type SyncTaskRow = Omit<TaskRow, "contentHash" | "createdAt">;

/**
 * Stream `tasks` of the mobile pull (ADR-0054 п. 6), inside the caller's snapshot transaction with
 * project context. `from` is the first day of the device window (`syncPlans.windowStart`).
 */
export interface SyncTasks {
  /**
   * Up to `limit` tasks of an assignee among `assigneeIds` (the user, and a supervisor's team) or
   * set by `authorId` (the user), due on `from` or later, with `change_seq` above `afterSeq`, in
   * `change_seq` order, any status; `expires_at` by `timezone` of the project (ADR-0056 п. 4).
   */
  page(
    tx: Transaction,
    assigneeIds: readonly string[],
    authorId: string,
    from: string,
    timezone: string,
    afterSeq: number,
    limit: number,
  ): Promise<SyncTaskRow[]>;
}

export const syncTasks: SyncTasks = { page: syncTaskPage };

export type { ClosingVisit, VisitTaskRow } from "./repository.ts";

/**
 * Task results of a received visit (ADR-0055), inside the acceptance transaction with project
 * context. The caller holds the exclusive `change_seq` lock of the project (ADR-0055 п. 6).
 */
export interface VisitTasks {
  /** Tasks of the project among `ids`, to check the results against. */
  find(tx: Transaction, ids: readonly string[]): Promise<VisitTaskRow[]>;
  /** Closes an open task by the visit if it started before the end of the due date (п. 4). */
  close(tx: Transaction, id: string, visit: ClosingVisit, timezone: string): Promise<boolean>;
  /**
   * The visit no longer does the task it closed: it moves to the earliest of `others` that
   * qualifies, or opens again (п. 5).
   */
  release(
    tx: Transaction,
    id: string,
    visitId: string,
    others: readonly ClosingVisit[],
    timezone: string,
  ): Promise<"moved" | "reopened" | "unchanged">;
}

export const visitTasks: VisitTasks = {
  find: findForVisit,
  close: closeByVisit,
  release: releaseByVisit,
};
