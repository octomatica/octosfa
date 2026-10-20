// Module `catalog`: outlets and their assignments (task 1.5); SKU, SKU lists and the assortment of
// outlets (task 2.5); SKU of a visit snapshot for visit acceptance (task 2.7).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { Catalog as CheckCatalog } from "@sfa/config";
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth } from "../auth/index.ts";
import type { ProjectLookup } from "../projects/index.ts";
import { type CatalogAccess, catalogAccess } from "./access.ts";
import { ProductRepository } from "./product-repository.ts";
import { productRoutes } from "./product-routes.ts";
import { ProductService } from "./product-service.ts";
import { publicationCatalog } from "./publication-catalog.ts";
import { CatalogRepository } from "./repository.ts";
import { adminRoutes } from "./routes.ts";
import { CatalogService } from "./service.ts";
import { outletPage, outletScope, type SyncOutletRow } from "./sync-outlets.ts";
import {
  assortmentPage,
  listIdsByKeys,
  productListPage,
  productPage,
  type SyncAssortmentRow,
  type SyncProductListRow,
  type SyncProductRow,
} from "./sync-products.ts";
import {
  describeOutlets,
  findOutlet,
  type OutletSummary,
  type VisitOutlet,
  wasAssigned,
} from "./visit-outlets.ts";
import { findPlannedVisit } from "./visit-plans.ts";
import { describeProducts, existingProducts, type ProductSummary } from "./visit-products.ts";

export type { CatalogAccess, CatalogAccessDecision } from "./access.ts";
export { MATRIX_COLUMNS, STATIC_LIST_COLUMNS } from "./list-rows.ts";
export { OUTLET_COLUMNS } from "./outlet-rows.ts";
export { PRODUCT_COLUMNS } from "./product-rows.ts";
export type { SyncOutletRow } from "./sync-outlets.ts";
export type { SyncAssortmentRow, SyncProductListRow, SyncProductRow } from "./sync-products.ts";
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
 * The plan a received visit belongs to (ADR-0036 п. 1, ADR-0039 п. 6), read inside the transaction
 * of visit acceptance. The caller holds the shared `change_seq` lock of the project, so that the
 * plan cannot change until the visit is committed.
 */
export interface VisitPlans {
  /** The active planned visit of the user, outlet and local date; `undefined` — unplanned. */
  find(
    tx: Transaction,
    userId: string,
    outletId: string,
    date: string,
  ): Promise<string | undefined>;
}

export const visitPlans: VisitPlans = { find: findPlannedVisit };
/**
 * Stream `outlets` of the mobile pull (ADR-0019 п. 3, 5), inside the caller's snapshot transaction
 * with project context.
 */
export interface SyncOutlets {
  /**
   * Up to `limit` outlets with an active assignment of the user and `change_seq` above `afterSeq`,
   * in `change_seq` order, deactivated ones included.
   */
  page(tx: Transaction, userId: string, afterSeq: number, limit: number): Promise<SyncOutletRow[]>;
  /** Fingerprint of the user's scope: greatest `change_seq` of their assignments; 0 — none. */
  scope(tx: Transaction, userId: string): Promise<number>;
}

export const syncOutlets: SyncOutlets = { page: outletPage, scope: outletScope };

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
   * Assortment rows of `matrix` lists among `listIds` for outlets with an active assignment of the user,
   * deactivated rows included.
   */
  assortment(
    tx: Transaction,
    projectId: string,
    userId: string,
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
