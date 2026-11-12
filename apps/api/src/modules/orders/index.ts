// Module `orders`: field orders (RFC-7, ADR-0127). Task O.4: the directories of orders — import
// files and the lists of the admin (ADR-0130). Task O.5: the API key of a project and the batches
// of its connector under `/api/connector/v1` (ADR-0133). Task O.6: the order streams of the mobile
// pull (`syncOrders`, ADR-0131). Task O.7: accepting an order from the phone, `PUT /orders/{uuid}`
// (ADR-0132). Task O.8: the connector of orders, its webhook secret and «Повторить передачу»
// (ADR-0134); the hand-over itself is the worker's. Task O.9: «Заказы» of the project settings,
// `…/order-settings` (ADR-0135). Task O.10: the orders in the admin — the list, the card and the
// plan of their export to Excel, queued by `reports` (ADR-0136). Task O.16: the event of the
// report marts on acceptance and the orders of a visit for its card (`visitOrders`, ADR-0140).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase, ConnectorSecretKeys } from "@sfa/db";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ApiKeyActor } from "../access-log/index.ts";
import type { Auth, CurrentUser } from "../auth/index.ts";
import type { OrderCatalog, VisitOutlets } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { SyncPlans } from "../plans/index.ts";
import type { AdminProjectScope, OrgStructure, ProjectSettings } from "../projects/index.ts";
import { OrderAcceptService } from "./accept-service.ts";
import { type OrderExports, OrdersAdmin } from "./admin.ts";
import { orderAdminRoutes } from "./admin-routes.ts";
import { CONNECTOR_LIMITS, ConnectorAuth, type ConnectorLimits } from "./connector.ts";
import { connectorRoutes } from "./connector-routes.ts";
import { mobileRoutes } from "./mobile-routes.ts";
import { OrderConnectorService } from "./order-connector.ts";
import { orderConnectorRoutes } from "./order-connector-routes.ts";
import { adminRoutes } from "./routes.ts";
import { DirectoryService } from "./service.ts";

export { ORDER_REJECTION_CODES, type OrderRejectionCode } from "./accept.ts";
export type { OrderExportPlan, OrderExports, OrderFilter, OrdersFailure } from "./admin.ts";
export type { ConnectorLimits } from "./connector.ts";
export { ORDER_MAX_LINES } from "./mobile-routes.ts";
export { DIRECTORY_COLUMNS, ORDER_DIRECTORIES, type OrderDirectory } from "./rows.ts";
export {
  type KeyedAfter,
  ORDER_SYNC_DAYS,
  ordersSince,
  type SyncContract,
  type SyncContractPriceRule,
  type SyncNamedRow,
  type SyncOrderFinalLine,
  type SyncOrderLine,
  type SyncOrderRow,
  type SyncOrders,
  type SyncOutletOrderDataRow,
  type SyncPriceRow,
  type SyncProductGroupRow,
  type SyncPromo,
  type SyncStockRow,
  syncOrders,
} from "./sync.ts";
export { type VisitOrder, type VisitOrders, visitOrders } from "./visit-orders.ts";

export interface OrdersOptions {
  /** sfa_app pool: everything runs with the tenant and project of the request. */
  appDb: AppDatabase;
  auth: Auth;
  /** The tenant and the user's role in a project of the admin app (`adminScope` of `projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** SKU and outlets by code and id, SKU for pricing (`orderCatalog` of `catalog`). */
  catalog: OrderCatalog;
  /** `actAsApiKey` of `access-log`: requests of connectors are journaled (ADR-0133 п. 5). */
  accessLog: { actAsApiKey(request: FastifyRequest, key: ApiKeyActor): void };
  /** Requests per API key; 60 a minute by default (ADR-0133 п. 6). */
  connectorLimits?: ConnectorLimits | undefined;
  /** «Заказы» of the project and the order counter (`projectSettings` of `projects`). */
  settings: Pick<
    ProjectSettings,
    | "orderAcceptSettings"
    | "nextOrderNumber"
    | "orders"
    | "setOrders"
    | "timezone"
    | "hideStaffNames"
  >;
  /** The outlet of an order and whether it is or was the user's (`visitOutlets` of `catalog`). */
  outlets: Pick<VisitOutlets, "find" | "wasAssigned">;
  /** Outlets of the user's plan window (`syncPlans` of `plans`). */
  plans: Pick<SyncPlans, "windowStart" | "outletIds">;
  /** Currency of the current configuration (`configDocuments` of `config`). */
  configs: Pick<ConfigDocuments, "currentCurrency">;
  /**
   * Subtree of a supervisor for «Повторить передачу» and the order list, names of the staff
   * (`orgStructure` of `projects`).
   */
  org: Pick<OrgStructure, "subtree" | "members" | "memberNameSql">;
  /** `CONNECTOR_SECRET_KEY` (ADR-0134 п. 2); undefined — webhook secrets cannot be issued (503). */
  connectorKeys?: ConnectorSecretKeys | undefined;
  /** Clock of «today» of the project (tests move it). */
  now?: (() => Date) | undefined;
}

export interface Orders {
  /**
   * `/projects/{projectId}/order-directories…`, `…/api-key`, `…/order-settings`,
   * `…/order-connector…`, `…/orders/{orderId}/retry-transfer`, `…/orders` and `…/orders/{orderId}`
   * under the admin prefix.
   */
  adminRoutes: FastifyPluginAsyncZod;
  /** `PUT /projects/{projectId}/orders/{uuid}` under the mobile prefix. */
  mobileRoutes: FastifyPluginAsyncZod;
  /** `/projects/{projectId}/directories/{directory}` under the connector prefix. */
  connectorRoutes: FastifyPluginAsyncZod;
  /** The export of the order list to Excel, for `POST …/exports` of `reports` (task O.10). */
  exports: OrderExports;
}

export function createOrders(options: OrdersOptions): Orders {
  const service = new DirectoryService({
    appDb: options.appDb,
    adminScope: options.adminScope,
    catalog: options.catalog,
    settings: options.settings,
  });
  const accept = new OrderAcceptService({
    appDb: options.appDb,
    settings: options.settings,
    catalog: options.catalog,
    outlets: options.outlets,
    plans: options.plans,
    configs: options.configs,
    now: options.now ?? (() => new Date()),
  });
  const connector = new ConnectorAuth({
    appDb: options.appDb,
    now: options.now ?? (() => new Date()),
    limits: options.connectorLimits ?? CONNECTOR_LIMITS,
    actAsApiKey: (request, key) => options.accessLog.actAsApiKey(request, key),
  });
  const connectorSettings = new OrderConnectorService({
    appDb: options.appDb,
    adminScope: options.adminScope,
    org: options.org,
    keys: options.connectorKeys,
  });
  const ordersAdmin = new OrdersAdmin({
    appDb: options.appDb,
    adminScope: options.adminScope,
    org: options.org,
    settings: options.settings,
    catalog: options.catalog,
    now: options.now ?? (() => new Date()),
  });
  const admin = adminRoutes(service, options.auth);
  const ordersList = orderAdminRoutes(ordersAdmin, options.auth);
  const connectorAdmin = orderConnectorRoutes(connectorSettings, options.auth);
  return {
    adminRoutes: async (app, opts) => {
      await admin(app, opts);
      await connectorAdmin(app, opts);
      await ordersList(app, opts);
    },
    mobileRoutes: mobileRoutes(accept, options.auth),
    connectorRoutes: connectorRoutes(service, connector),
    exports: ordersAdmin,
  };
}
