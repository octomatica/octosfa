// Module `catalog`: outlets and their assignments (task 1.5); SKU, SKU lists and the assortment of
// outlets (task 2.5); SKU of a visit snapshot for visit acceptance (task 2.7).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { Catalog as CheckCatalog } from "@sfa/config";
import type { AppDatabase, SQL, Transaction } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth } from "../auth/index.ts";
import type { ProjectLookup } from "../projects/index.ts";
import { type CatalogAccess, catalogAccess } from "./access.ts";
import {
  type CatalogRef,
  describeOutletRefs,
  describeProductRefs,
  type OrderProduct,
  orderProducts,
  outletMatchSql,
  outletRefPage,
  outletRefSql,
  outletsByCode,
  productRefPage,
  productRefSql,
  productsByCode,
  type RefPageQuery,
} from "./order-catalog.ts";
import {
  assignPlanOutlets,
  type PlanOutlet,
  planOutletsByCode,
  planOutletsById,
} from "./plan-outlets.ts";
import { ProductRepository } from "./product-repository.ts";
import { productRoutes } from "./product-routes.ts";
import { ProductService } from "./product-service.ts";
import { publicationCatalog } from "./publication-catalog.ts";
import {
  type ReportAttribute,
  reportAttributes as readReportAttributes,
} from "./report-attributes.ts";
import { CatalogRepository } from "./repository.ts";
import { adminRoutes } from "./routes.ts";
import { CatalogService } from "./service.ts";
import {
  inactiveOutlets,
  type OutletScopeOf,
  outletIds,
  outletPage,
  outletScope,
  type SyncOutletRow,
} from "./sync-outlets.ts";
import {
  assortmentPage,
  listIdsByKeys,
  productListPage,
  productPage,
  type SyncAssortmentRow,
  type SyncProductListRow,
  type SyncProductRow,
} from "./sync-products.ts";
import { type TaskOutlet, type TaskOutletFilter, taskOutletPage } from "./task-outlets.ts";
import {
  describeOutlets,
  findOutlet,
  type OutletSummary,
  type VisitOutlet,
  wasAssigned,
} from "./visit-outlets.ts";
import { describeProducts, existingProducts, type ProductSummary } from "./visit-products.ts";

export type { CatalogAccess, CatalogAccessDecision } from "./access.ts";
export { importFiles } from "./import-files.ts";
export { MATRIX_COLUMNS, STATIC_LIST_COLUMNS } from "./list-rows.ts";
export type { CatalogRef, OrderProduct, RefPageQuery } from "./order-catalog.ts";
export { OUTLET_COLUMNS } from "./outlet-rows.ts";
export type { PlanOutlet } from "./plan-outlets.ts";
export { PRODUCT_COLUMNS, VAT_RATE } from "./product-rows.ts";
export { decodeFile, importFile, MAX_BASE64, MAX_FILE_BYTES } from "./routes.ts";
export { MAX_TEXT, normaliseHeader, parseBoolean } from "./rows.ts";
export type { OutletScopeOf, SyncOutletRow } from "./sync-outlets.ts";
export type { SyncAssortmentRow, SyncProductListRow, SyncProductRow } from "./sync-products.ts";
export { FileError, type FileFormat, readTable, type Table } from "./table.ts";
export type { TaskOutlet, TaskOutletFilter } from "./task-outlets.ts";
export type { OutletSummary, VisitOutlet } from "./visit-outlets.ts";
export type { ProductSummary } from "./visit-products.ts";

export interface CatalogOptions {
  /** sfa_app pool: everything runs with the tenant and project of the request. */
  appDb: AppDatabase;
  /** Projects and their field workers (public service of `projects`). */
  projects: ProjectLookup;
  auth: Auth;
  /** Access rules; tests replace them to check RLS alone. */
  access?: CatalogAccess | undefined;
}

export interface Catalog {
  /**
   * `/projects/{projectId}/outlets…`, `/field-workers`, `/assignments…`, `/products…`,
   * `/product-lists…` under the admin prefix.
   */
  adminRoutes: FastifyPluginAsyncZod;
}

export function createCatalog(options: CatalogOptions): Catalog {
  const access = options.access ?? catalogAccess;
  const service = new CatalogService({
    repository: new CatalogRepository(options.appDb),
    projects: options.projects,
    access,
  });
  const products = new ProductService({
    repository: new ProductRepository(options.appDb),
    projects: options.projects,
    access,
  });
  const outlets = adminRoutes(service, options.auth);
  const catalog = productRoutes(products, options.auth);
  return {
    adminRoutes: async (app, opts) => {
      await outlets(app, opts);
      await catalog(app, opts);
    },
  };
}

/**
 * Outlets for visit acceptance (ADR-0017) and for reading visits in the admin app (task 1.11),
 * inside the caller's transaction with project context.
 */
export interface VisitOutlets {
  /** The outlet of the project; `undefined` if there is none. */
  find(tx: Transaction, outletId: string): Promise<VisitOutlet | undefined>;
  /** Whether the outlet is or was assigned to the user. */
  wasAssigned(tx: Transaction, outletId: string, userId: string): Promise<boolean>;
  /** Outlets of the project among `ids`, deactivated ones included. */
  describe(tx: Transaction, ids: readonly string[]): Promise<OutletSummary[]>;
}

export const visitOutlets: VisitOutlets = {
  find: findOutlet,
  wasAssigned,
  describe: describeOutlets,
};

/**
 * Outlets a task can be set at in the admin app (`tasks`, task 4.9, ADR-0057 п. 2), inside the
 * caller's transaction with project context.
 */
export interface TaskOutlets {
  /** Up to `limit` active outlets of the project by `filter`, by code. */
  page(tx: Transaction, filter: TaskOutletFilter): Promise<TaskOutlet[]>;
}

export const taskOutlets: TaskOutlets = { page: taskOutletPage };

/**
 * Stream `outlets` of the mobile pull (ADR-0019 п. 3, 5, ADR-0041 п. 3, ADR-0056 п. 3), inside the
 * caller's snapshot transaction with project context. A scope is users and the outlets of their
 * planned visits in the device window (`syncPlans.outletIds` of `plans`): those are in the scope
 * even without an active assignment.
 */
export interface SyncOutlets {
  /**
   * Up to `limit` outlets of `scope` with `change_seq` above `afterSeq`, in `change_seq` order,
   * deactivated ones included; `own` — also in `own`, the scope of the user themself.
   */
  page(
    tx: Transaction,
    scope: OutletScopeOf,
    own: OutletScopeOf,
    afterSeq: number,
    limit: number,
  ): Promise<SyncOutletRow[]>;
  /**
   * What the scope fingerprint is made of: the greatest `change_seq` of the scope users'
   * assignments (0 — none) and the sorted outlets among `planOutletIds` without an active
   * assignment of them.
   */
  scope(tx: Transaction, scope: OutletScopeOf): Promise<{ assignments: number; planned: string[] }>;
  /** The deactivated outlets of the project among `ids`, sorted. */
  inactive(tx: Transaction, ids: readonly string[]): Promise<string[]>;
  /** The outlets of `scope` by the rule of `page`, sorted (stream `last_prices`, ADR-0068). */
  ids(tx: Transaction, scope: OutletScopeOf): Promise<string[]>;
}

export const syncOutlets: SyncOutlets = {
  page: outletPage,
  scope: outletScope,
  inactive: inactiveOutlets,
  ids: outletIds,
};

/**
 * Streams `products`, `product_lists` and `outlet_assortment` of the mobile pull (ADR-0031 п. 2–4),
 * inside the caller's snapshot transaction with project context. Every page is up to `limit`
 * records with a number above `afterSeq`, in the order of that number.
 */
export interface SyncProducts {
  /** SKU of the project, active and deactivated. */
  products(
    tx: Transaction,
    projectId: string,
    afterSeq: number,
    limit: number,
  ): Promise<SyncProductRow[]>;
  /** Ids of the project's lists with one of `keys`, sorted; keys of no list are skipped. */
  listIds(tx: Transaction, projectId: string, keys: readonly string[]): Promise<string[]>;
  /**
   * Lists among `listIds` with their members; the number of a list is the greatest `change_seq` of
   * the list and its items.
   */
  lists(
    tx: Transaction,
    projectId: string,
    listIds: readonly string[],
    afterSeq: number,
    limit: number,
  ): Promise<SyncProductListRow[]>;
  /**
   * Assortment rows of `matrix` lists among `listIds` for outlets of the user's scope (an active
   * assignment or one of `planOutletIds`, as stream `outlets`), deactivated rows included.
   */
  assortment(
    tx: Transaction,
    projectId: string,
    userId: string,
    planOutletIds: readonly string[],
    listIds: readonly string[],
    afterSeq: number,
    limit: number,
  ): Promise<SyncAssortmentRow[]>;
}

export const syncProducts: SyncProducts = {
  products: productPage,
  listIds: listIdsByKeys,
  lists: productListPage,
  assortment: assortmentPage,
};

/**
 * Names of the project catalog for the publication checks of `config` (ADR-0026 п. 3, ADR-0028
 * п. 7), inside the caller's transaction with project context.
 */
export interface ConfigCatalog {
  get(tx: Transaction, projectId: string): Promise<CheckCatalog>;
}

export const configCatalog: ConfigCatalog = { get: publicationCatalog };

export type { ReportAttribute } from "./report-attributes.ts";

/**
 * Extra attributes of outlets and SKU for the field catalog of reports (`reports`, ADR-0065 п. 1),
 * inside the caller's transaction with project context.
 */
export interface ReportAttributes {
  get(
    tx: Transaction,
    projectId: string,
  ): Promise<{ outlet: ReportAttribute[]; product: ReportAttribute[] }>;
}

export const reportAttributes: ReportAttributes = { get: readReportAttributes };

/**
 * SKU for visit acceptance (ADR-0027 п. 2) and the card of a visit (task 2.14), inside the
 * caller's transaction with project context.
 */
export interface VisitProducts {
  /** SKU of the project among `ids` (lower-case UUIDs), deactivated ones included. */
  existing(tx: Transaction, ids: readonly string[]): Promise<Set<string>>;
  /** Code and name of the SKU of the project among `ids`, deactivated ones included. */
  describe(tx: Transaction, ids: readonly string[]): Promise<ProductSummary[]>;
}

export const visitProducts: VisitProducts = {
  existing: existingProducts,
  describe: describeProducts,
};

/**
 * Outlets and assignments for the visit plan (`plans`, task 3.2, ADR-0039), inside the caller's
 * transaction with project context.
 */
export interface PlanOutlets {
  /** Outlets of the project by code, deactivated ones included. */
  byCode(tx: Transaction, codes: readonly string[]): Promise<Map<string, PlanOutlet>>;
  /** Outlets of the project by id, deactivated ones included. */
  byId(tx: Transaction, ids: readonly string[]): Promise<Map<string, PlanOutlet>>;
  /**
   * A plan rule assigns its outlet to its user (ADR-0034 п. 2). The caller holds the `change_seq`
   * lock and has checked the users and that the outlets are active.
   */
  assign(
    tx: Transaction,
    ctx: { tenantId: string; projectId: string },
    pairs: readonly { userId: string; outletId: string }[],
  ): Promise<void>;
}

export const planOutlets: PlanOutlets = {
  byCode: planOutletsByCode,
  byId: planOutletsById,
  assign: assignPlanOutlets,
};

/**
 * SKU and outlets for the directories of field orders (`orders`, task O.4, ADR-0130), inside the
 * caller's transaction with project context; deactivated ones included everywhere.
 */
export interface OrderCatalog {
  /** SKU of the project by code. */
  productsByCode(tx: Transaction, codes: readonly string[]): Promise<Map<string, CatalogRef>>;
  /** Outlets of the project by code. */
  outletsByCode(tx: Transaction, codes: readonly string[]): Promise<Map<string, CatalogRef>>;
  /** SKU of the project among `ids` by id. */
  describeProducts(tx: Transaction, ids: readonly string[]): Promise<Map<string, CatalogRef>>;
  /** Outlets of the project among `ids` by id. */
  describeOutlets(tx: Transaction, ids: readonly string[]): Promise<Map<string, CatalogRef>>;
  /** A page of the SKU among `ids` by code, searched by code or name, with the total. */
  productPage(
    tx: Transaction,
    ids: readonly string[],
    query: RefPageQuery,
  ): Promise<{ total: number; rows: CatalogRef[] }>;
  /** A page of the outlets among `ids` by code, searched by code or name, with the total. */
  outletPage(
    tx: Transaction,
    ids: readonly string[],
    query: RefPageQuery,
  ): Promise<{ total: number; rows: CatalogRef[] }>;
  /** SKU of the project among `ids` with weight and VAT rate, for pricing an order (task O.7). */
  products(tx: Transaction, ids: readonly string[]): Promise<Map<string, OrderProduct>>;
  /**
   * The outlet of column `id` has `search` in its code or name: a condition of the order list and
   * its export (task O.10, ADR-0136 п. 4).
   */
  outletMatch(id: SQL, search: string): SQL;
  /** Code and name of the outlet of column `id`, as SQL of a frozen export query (task O.10). */
  outletColumns(id: SQL): { code: SQL; name: SQL };
  /** Code and name of the SKU of column `id`, as SQL of a frozen export query (task O.10). */
  productColumns(id: SQL): { code: SQL; name: SQL };
}

export const orderCatalog: OrderCatalog = {
  productsByCode,
  outletsByCode,
  describeProducts: describeProductRefs,
  describeOutlets: describeOutletRefs,
  productPage: productRefPage,
  outletPage: outletRefPage,
  products: orderProducts,
  outletMatch: outletMatchSql,
  outletColumns: outletRefSql,
  productColumns: productRefSql,
};
