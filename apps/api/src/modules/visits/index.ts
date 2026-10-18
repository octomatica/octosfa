// Module `visits`: visits, answers and photos (slice 1, RFC-0 «Исполнение», RFC-1).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth } from "../auth/index.ts";
import type { VisitOutlets } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { ProjectSettings } from "../projects/index.ts";
import type { ProjectContext } from "./repository.ts";
import { mobileRoutes } from "./routes.ts";
import { type VisitDetail, type VisitFilter, type VisitRow, VisitsService } from "./service.ts";
import type { PhotoStorage } from "./storage.ts";
import { VisitUploads } from "./upload.ts";

export type { AnswerRow, PhotoRow, ProjectContext, VisitCursor } from "./repository.ts";
export type { VisitDetail, VisitFilter, VisitRow } from "./service.ts";
export {
  createS3PhotoStorage,
  PHOTO_CONTENT_TYPE,
  type PhotoStorage,
  UPLOAD_URL_TTL_SECONDS,
  type UploadUrl,
} from "./storage.ts";

export interface VisitsOptions {
  /** sfa_app pool; every query runs with the tenant and project of the request. */
  appDb: AppDatabase;
  auth: Auth;
  /** Photo retention of a project (`projectSettings` of the `projects` module). */
  projects: ProjectSettings;
  /** Outlets and assignments (`visitOutlets` of the `catalog` module). */
  outlets: VisitOutlets;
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
   * `PUT /projects/{projectId}/visits/{visitId}`, `/projects/{projectId}/photos/{photoId}/upload-url`
   * and `/complete` under the mobile prefix.
   */
  mobileRoutes: FastifyPluginAsyncZod;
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
    configs: options.configs,
    now,
  });
  return {
    mobileRoutes: mobileRoutes(service, uploads, options.auth),
    reader: {
      list: (ctx, filter) => service.listVisits(ctx, filter),
      get: (ctx, visitId) => service.getVisit(ctx, visitId),
    },
  };
}
