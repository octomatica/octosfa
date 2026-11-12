// Module `reports`: reporting over marts (slice 5, RFC-5). It owns schema `rpt`, `rpt_outbox` and
// `report` (ADR-0062); the field catalog and the compiler (task 5.4, ADR-0065); the standard reports
// of a project and the choice of their questions (task 5.5, ADR-0066); the photo report (task 5.6,
// ADR-0067); exports to Excel and ZIP (task 5.9, ADR-0076); stream `last_prices` of the mobile
// pull from its mart (task 5.12, ADR-0068).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth, CurrentUser } from "../auth/index.ts";
import type { ReportAttributes } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { OrderExports } from "../orders/index.ts";
import type { AdminProjectScope, OrgStructure, ProjectSettings } from "../projects/index.ts";
import type { SyncState } from "../sync/index.ts";
import type { PhotoStorage } from "../visits/index.ts";
import { exportRoutes } from "./export-routes.ts";
import { ReportExports } from "./exports.ts";
import { lastPricePage, type SyncLastPriceRow } from "./last-prices.ts";
import { enqueue, enqueueAccountChanged } from "./outbox.ts";
import { photoRoutes } from "./photo-routes.ts";
import { PhotoReport } from "./photos.ts";
import { adminRoutes } from "./routes.ts";
import { REPORT_LIMITS, type ReportLimits, ReportsService } from "./service.ts";

export type { SyncLastPriceRow } from "./last-prices.ts";
export type { ReportEvent } from "./outbox.ts";

/**
 * Mart events (ADR-0062 п. 7–8): every writer of a working table the marts are built from calls
 * `enqueue` in its own transaction, after its write.
 */
export const reportsOutbox = { enqueue, enqueueAccountChanged };

/**
 * Stream `last_prices` of the mobile pull (ADR-0068), inside the caller's snapshot transaction with
 * the project context.
 */
export interface SyncLastPrices {
  /**
   * Up to `limit` last prices of `outletIds` with a number above `afterSeq`, in its order, removed
   * ones included; only of visits on `from` (`YYYY-MM-DD`) or later.
   */
  page(
    tx: Transaction,
    outletIds: readonly string[],
    from: string,
    afterSeq: number,
    limit: number,
  ): Promise<SyncLastPriceRow[]>;
}

export const syncLastPrices: SyncLastPrices = { page: lastPricePage };

export interface ReportsOptions {
  /** sfa_app pool: reports run with the tenant and project of the request. */
  appDb: AppDatabase;
  auth: Auth;
  /** The tenant and the user's role in a project of the admin app (`adminScope` of `projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** A supervisor's subtree (`orgStructure` of `projects`, Г6). */
  org: Pick<OrgStructure, "subtree">;
  /** Published config versions (`configDocuments` of `config`): the questions of the catalog. */
  configs: Pick<ConfigDocuments, "currentVersion" | "find">;
  /** Attributes of outlets and SKU (`reportAttributes` of `catalog`). */
  attributes: ReportAttributes;
  /**
   * Time zone, cancellation reasons, the questions of standard reports, «Hide staff names from
   * the client» and whether orders are on (`projectSettings` of `projects`).
   */
  settings: Pick<
    ProjectSettings,
    | "timezone"
    | "cancelReasons"
    | "reportParams"
    | "setReportParams"
    | "hideStaffNames"
    | "setHideStaffNames"
    | "orders"
  >;
  /** The last pull of users (`syncState` of `sync`). */
  sync: SyncState;
  /**
   * Photo storage (the one of `visits`): links of the photo report and of exports; unset — the
   * links are empty and exports answer 503.
   */
  storage: PhotoStorage | undefined;
  /** The export of the order list (`exports` of `orders`, task O.10). */
  orders: OrderExports;
  /** Clock; tests move it. */
  now?: () => Date;
  /** RFC-5 limits; tests make them small. */
  limits?: ReportLimits;
}

export interface Reports {
  /**
   * `/projects/{projectId}/report-fields`, `…/reports`, `…/report-settings`,
   * `…/reports/{reportId}/run`, `…/report-runs`, `…/photo-report`, `…/exports` (task 5.9).
   */
  adminRoutes: FastifyPluginAsyncZod;
}

export function createReports(options: ReportsOptions): Reports {
  const service = new ReportsService({
    appDb: options.appDb,
    adminScope: options.adminScope,
    org: options.org,
    configs: options.configs,
    attributes: options.attributes,
    settings: options.settings,
    sync: options.sync,
    now: options.now ?? (() => new Date()),
    limits: options.limits ?? REPORT_LIMITS,
  });
  const photos = new PhotoReport({
    service,
    appDb: options.appDb,
    storage: options.storage,
    now: options.now ?? (() => new Date()),
  });
  const exports = new ReportExports({
    service,
    appDb: options.appDb,
    storage: options.storage,
    orders: options.orders,
    now: options.now ?? (() => new Date()),
  });
  const reports = adminRoutes(service, options.auth);
  const photoReport = photoRoutes(photos, options.auth);
  const exportFiles = exportRoutes(exports, options.auth, options.orders.filter);
  return {
    adminRoutes: async (app) => {
      await app.register(reports);
      await app.register(photoReport);
      await app.register(exportFiles);
    },
  };
}
