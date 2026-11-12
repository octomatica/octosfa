// Module `visits`: visits, answers and photos (slice 1, RFC-0 «Исполнение», RFC-1).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth, CurrentUser } from "../auth/index.ts";
import type { VisitOutlets, VisitProducts } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { VisitOrders } from "../orders/index.ts";
import type { VisitPlans } from "../plans/index.ts";
import type {
  AdminProjectScope,
  OrgStructure,
  ProjectLookup,
  ProjectSettings,
} from "../projects/index.ts";
import type { VisitTasks } from "../tasks/index.ts";
import { VisitsAdmin } from "./admin.ts";
import { adminRoutes } from "./admin-routes.ts";
import { existingVisits } from "./chat-cards.ts";
import { type PlanDay, relinkPlanDays } from "./plan-links.ts";
import { type ProjectContext, taskResultsOf, type VisitTaskResult } from "./repository.ts";
import { PhotoRetentionService } from "./retention.ts";
import { retentionRoutes } from "./retention-routes.ts";
import { mobileRoutes } from "./routes.ts";
import { type VisitDetail, type VisitFilter, type VisitRow, VisitsService } from "./service.ts";
import type { PhotoStorage } from "./storage.ts";
import { type TeamVisitDay, teamVisitDay } from "./team-day.ts";
import { VisitUploads } from "./upload.ts";

export {
  CLOCK_SKEW_LIMIT_SECONDS,
  clockSkewFlagged,
  DEFAULT_GEOFENCE_RADIUS_M,
  durationFlag,
} from "./accept.ts";
export { VISIT_VIEWER_ROLES } from "./admin.ts";
export { TaskResultPhoto, taskPhotoBody } from "./admin-routes.ts";
export { type ExpireDemoPhotos, expireDemoPhotos } from "./demo-photos.ts";
export {
  PhotoRejected,
  PhotoTooLarge,
  PhotoUploadComplete,
  PhotoUploaded,
  PhotoUploadUrl,
} from "./photo-schemas.ts";
export type { PlanDay } from "./plan-links.ts";
export type {
  AnswerRow,
  PhotoRow,
  ProjectContext,
  TaskPhoto,
  TaskResultRow,
  VisitCursor,
  VisitTaskResult,
} from "./repository.ts";
export type { VisitDetail, VisitFilter, VisitRow } from "./service.ts";
export { PHOTO_MAX_BYTES } from "./service.ts";
export {
  attachmentDisposition,
  createS3PhotoStorage,
  DOWNLOAD_URL_TTL_SECONDS,
  type DownloadOptions,
  type DownloadUrl,
  PHOTO_CONTENT_TYPE,
  type PhotoStorage,
  UPLOAD_URL_TTL_SECONDS,
  type UploadUrl,
} from "./storage.ts";
export type { TeamVisitDay } from "./team-day.ts";

export interface VisitsOptions {
  /** sfa_app pool; every query runs with the tenant and project of the request. */
  appDb: AppDatabase;
  auth: Auth;
  /**
   * Photo retention, edit window and cancellation reasons of a project (`projectSettings` of the
   * `projects` module).
   */
  projects: ProjectSettings;
  /** Outlets and assignments (`visitOutlets` of the `catalog` module). */
  outlets: VisitOutlets;
  /** The plan a received visit belongs to (`visitPlans` of the `plans` module, ADR-0040 п. 6). */
  plans: VisitPlans;
  /** SKU of visit snapshots (`visitProducts` of the `catalog` module, ADR-0027). */
  products: VisitProducts;
  /** Tasks the results of a visit close (`visitTasks` of the `tasks` module, ADR-0055). */
  tasks: VisitTasks;
  /** Orders made in a visit, for its card (`visitOrders` of `orders`, task O.16). */
  orders: VisitOrders;
  /**
   * The tenant and the user's role in a project of the admin app (`adminScope` of `projects`):
   * who may see the visits (task 1.11).
   */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** Authors of visits by name (`projectLookup` of `projects`). */
  people: Pick<ProjectLookup, "mobileMembers">;
  /** The subtree of a supervisor: the visits they see in the admin app (`orgStructure`, task 4.5). */
  org: OrgStructure;
  /** Published config versions (`configDocuments` of the `config` module). */
  configs: ConfigDocuments;
  /** Unset: no storage is configured, the photo routes answer 503. */
  storage: PhotoStorage | undefined;
  /** Clock; tests move it. */
  now?: () => Date;
}

/** What the admin app reads (task 1.11). The caller decides who may see the project. */
export interface VisitReader {
  /** Visits of the project, newest local date first. */
  list(ctx: ProjectContext, filter: VisitFilter): Promise<VisitRow[]>;
  /** One visit with its answers and photos; `undefined` if the project has no such visit. */
  get(ctx: ProjectContext, visitId: string): Promise<VisitDetail | undefined>;
}

export interface Visits {
  /**
   * `PUT /projects/{projectId}/visits/{visitId}`, `/projects/{projectId}/photos/{photoId}/upload-url`,
   * `/complete` and `GET /projects/{projectId}/me/sync-status` (task 3.13) under the mobile prefix.
   */
  mobileRoutes: FastifyPluginAsyncZod;
  /**
   * `/projects/{projectId}/visits`, `/visits/{visitId}`, `/visit-authors` (task 1.11),
   * `/visit-rejections` (task 4.5) and `/photo-retention` (task 7.4) under the admin prefix.
   */
  adminRoutes: FastifyPluginAsyncZod;
  reader: VisitReader;
}

export function createVisits(options: VisitsOptions): Visits {
  const now = options.now ?? (() => new Date());
  const service = new VisitsService({
    appDb: options.appDb,
    storage: options.storage,
    projects: options.projects,
    now,
  });
  const uploads = new VisitUploads({
    appDb: options.appDb,
    outlets: options.outlets,
    products: options.products,
    configs: options.configs,
    plans: options.plans,
    projects: options.projects,
    tasks: options.tasks,
    now,
  });
  const reader: VisitReader = {
    list: (ctx, filter) => service.listVisits(ctx, filter),
    get: (ctx, visitId) => service.getVisit(ctx, visitId),
  };
  const admin = new VisitsAdmin({
    appDb: options.appDb,
    visits: { ...reader, rejections: (ctx, filter) => service.listRejections(ctx, filter) },
    org: options.org,
    adminScope: options.adminScope,
    people: options.people,
    settings: options.projects,
    outlets: options.outlets,
    products: options.products,
    configs: options.configs,
    tasks: options.tasks,
    orders: options.orders,
    storage: options.storage,
    now,
  });
  const retention = new PhotoRetentionService({
    appDb: options.appDb,
    settings: options.projects,
    tasks: options.tasks,
    adminScope: options.adminScope,
    now,
  });
  const visitRoutes = adminRoutes(admin, options.auth);
  const photoRetention = retentionRoutes(retention, options.auth);
  return {
    mobileRoutes: mobileRoutes(service, uploads, options.auth),
    adminRoutes: async (app, opts) => {
      await visitRoutes(app, opts);
      await photoRetention(app, opts);
    },
    reader,
  };
}

/**
 * What the mobile pull (`sync`) needs from visits for `team_status` (ADR-0056 п. 5), inside its
 * snapshot transaction with project context.
 */
export interface TeamVisits {
  /** Completed visits of `userIds` on the local date `date`, by user; none — missing. */
  day(
    tx: Transaction,
    userIds: readonly string[],
    date: string,
  ): Promise<Map<string, TeamVisitDay>>;
}

export const teamVisits: TeamVisits = { day: teamVisitDay };

/**
 * Links of visits to the plan for `plans` (task 3.2, ADR-0036 п. 1), inside the transaction of the
 * plan change with the project context.
 */
export interface PlanLinks {
  /** Visits of the days get the planned visit given for their day (`null` — none). */
  relink(tx: Transaction, days: readonly PlanDay[]): Promise<void>;
}

export const planLinks: PlanLinks = { relink: relinkPlanDays };

/**
 * Results of a task in the visits that sent them, for its admin card (`tasks`, task 4.9, ADR-0057
 * п. 3), inside the caller's transaction with the project context.
 */
export interface TaskResults {
  /** Every accepted visit with a result of the task, first received first, with its photos. */
  forTask(tx: Transaction, taskId: string): Promise<VisitTaskResult[]>;
}

export const taskResults: TaskResults = { forTask: taskResultsOf };

/**
 * Visits of message cards for `chat` (task M.3, ADR-0101 п. 5), inside the caller's transaction with
 * the project context.
 */
export interface ChatVisits {
  /** The ids among `ids` that are visits of the project. */
  existing(tx: Transaction, ids: readonly string[]): Promise<string[]>;
}

export const chatVisits: ChatVisits = { existing: existingVisits };
