// Module `orders`: field orders (RFC-7, ADR-0127). Task O.4: the directories of orders — import
// files and the lists of the admin (ADR-0130). Task O.5: the API key of a project and the batches
// of its connector under `/api/connector/v1` (ADR-0133). Task O.6: the order streams of the mobile
// pull (`syncOrders`, ADR-0131).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase } from "@sfa/db";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { ApiKeyActor } from "../access-log/index.ts";
import type { Auth, CurrentUser } from "../auth/index.ts";
import type { OrderCatalog } from "../catalog/index.ts";
import type { AdminProjectScope } from "../projects/index.ts";
import { CONNECTOR_LIMITS, ConnectorAuth, type ConnectorLimits } from "./connector.ts";
import { connectorRoutes } from "./connector-routes.ts";
import { adminRoutes } from "./routes.ts";
import { DirectoryService } from "./service.ts";

export type { ConnectorLimits } from "./connector.ts";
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

export interface OrdersOptions {
  /** sfa_app pool: everything runs with the tenant and project of the request. */
  appDb: AppDatabase;
  auth: Auth;
  /** The tenant and the user's role in a project of the admin app (`adminScope` of `projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** SKU and outlets by code and id (`orderCatalog` of `catalog`). */
  catalog: OrderCatalog;
  /** `actAsApiKey` of `access-log`: requests of connectors are journaled (ADR-0133 п. 5). */
  accessLog: { actAsApiKey(request: FastifyRequest, key: ApiKeyActor): void };
  /** Requests per API key; 60 a minute by default (ADR-0133 п. 6). */
  connectorLimits?: ConnectorLimits | undefined;
  now?: (() => Date) | undefined;
}

export interface Orders {
  /** `/projects/{projectId}/order-directories…` and `…/api-key` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
  /** `/projects/{projectId}/directories/{directory}` under the connector prefix. */
  connectorRoutes: FastifyPluginAsyncZod;
}

export function createOrders(options: OrdersOptions): Orders {
  const service = new DirectoryService({
    appDb: options.appDb,
    adminScope: options.adminScope,
    catalog: options.catalog,
  });
  const connector = new ConnectorAuth({
    appDb: options.appDb,
    now: options.now ?? (() => new Date()),
    limits: options.connectorLimits ?? CONNECTOR_LIMITS,
    actAsApiKey: (request, key) => options.accessLog.actAsApiKey(request, key),
  });
  return {
    adminRoutes: adminRoutes(service, options.auth),
    connectorRoutes: connectorRoutes(service, connector),
  };
}
