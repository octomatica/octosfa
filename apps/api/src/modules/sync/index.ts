// Module `sync`: mobile pull and config download (task 1.6, RFC-1 «Синхронизация вниз», ADR-0019;
// SKU streams and project settings, task 2.6, ADR-0031; stream `plans`, the plan outlets in the
// scope and the cancellation reasons in the settings, task 3.3, ADR-0041; stream `tasks`, task 4.6,
// ADR-0054);
// the device clock header of mobile requests (RFC-1 «Время»); the minimum app version (task 3.8,
// ADR-0044); the supervisor's scope, stream `team` and `team_status` (task 4.8, ADR-0056); stream
// `last_prices` (task 5.12, ADR-0068); the order streams and settings (task O.6, ADR-0131). Outbox
// push is the visits module.
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase, SQL } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth } from "../auth/index.ts";
import type { SyncOutlets, SyncProducts, VisitOutlets } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { SyncOrders } from "../orders/index.ts";
import type { SyncPlans } from "../plans/index.ts";
import type { OrgStructure, ProjectSettings } from "../projects/index.ts";
import type { SyncLastPrices } from "../reports/index.ts";
import type { SyncTasks } from "../tasks/index.ts";
import type { TeamVisits } from "../visits/index.ts";
import { NO_MINIMUM_APP_VERSION } from "./app-version.ts";
import { lastPullAtOf } from "./repository.ts";
import { mobileRoutes } from "./routes.ts";

/**
 * The task record of stream `tasks`, also the answer of `PUT`/`PATCH /tasks` (`tasks`); the order
 * record of stream `orders`, also the answer of `PUT /orders/{uuid}` (`orders`, O.7).
 */
export { SyncOrder, SyncTask, syncOrderRecord, syncTaskRecord } from "./routes.ts";

import { SyncService } from "./service.ts";

export {
  APP_VERSION_HEADER,
  AppUpdateRequired,
  type ClientVersion,
  isAppVersion,
  isOutdated,
  MIN_APP_VERSION_HEADER,
  NO_MINIMUM_APP_VERSION,
  parseAppVersion,
  SCHEMA_VERSION_HEADER,
} from "./app-version.ts";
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
  /** Streams `products`, `product_lists`, `outlet_assortment` (`syncProducts` of `catalog`). */
  products: SyncProducts;
  /** Published config versions (`configDocuments` of the `config` module). */
  configs: ConfigDocuments;
  /** Stream `plans` and the plan outlets of the scope (`syncPlans` of the `plans` module). */
  plans: SyncPlans;
  /** Stream `tasks` (`syncTasks` of the `tasks` module, ADR-0054 п. 6). */
  tasks: SyncTasks;
  /** A supervisor's subtree and the names of its members (`orgStructure` of `projects`). */
  org: Pick<OrgStructure, "subtree" | "members">;
  /** The team's visits today for `team_status` (`teamVisits` of `visits`). */
  visits: TeamVisits;
  /** Names of the outlets of the team's last visits (`visitOutlets` of `catalog`). */
  outletNames: Pick<VisitOutlets, "describe">;
  /** Project settings for devices (`projectSettings` of the `projects` module). */
  settings: Pick<ProjectSettings, "mobileSettings">;
  /** Stream `last_prices` (`syncLastPrices` of the `reports` module, ADR-0068). */
  lastPrices: SyncLastPrices;
  /** The order streams (`syncOrders` of the `orders` module, ADR-0131). */
  orders: SyncOrders;
  /**
   * Oldest app version served pull and config (ADR-0044) — `versions()` of the `releases` module,
   * the same value as the header `X-Min-App-Version`; unset — `0.0.0`, no minimum.
   */
  minAppVersion?: (() => Promise<string>) | undefined;
  /** Clock of the device-time skew and of the plan window; tests move it. */
  now?: () => Date;
}

export interface Sync {
  /** `POST /projects/{projectId}/sync/pull`, `GET /projects/{projectId}/config/{version}`. */
  mobileRoutes: FastifyPluginAsyncZod;
}

export function createSync(options: SyncOptions): Sync {
  const now = options.now ?? (() => new Date());
  const service = new SyncService({
    appDb: options.appDb,
    outlets: options.outlets,
    products: options.products,
    configs: options.configs,
    plans: options.plans,
    tasks: options.tasks,
    org: options.org,
    visits: options.visits,
    outletNames: options.outletNames,
    settings: options.settings,
    lastPrices: options.lastPrices,
    orders: options.orders,
    now,
  });
  return {
    mobileRoutes: mobileRoutes(
      service,
      options.auth,
      now,
      options.minAppVersion ?? (async () => NO_MINIMUM_APP_VERSION),
    ),
  };
}

/** What reports read of the sync state of users (ADR-0065 п. 3). */
export interface SyncState {
  /**
   * The last pull of the user in the column `userId`, a correlated subquery for a query with the
   * project context; `NULL` — never pulled.
   */
  lastPullAt(userId: SQL): SQL;
}

export const syncState: SyncState = { lastPullAt: lastPullAtOf };
