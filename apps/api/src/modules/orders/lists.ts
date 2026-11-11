// Lists of the directories of field orders for the admin (task O.4, ADR-0130 п. 6), inside a
// transaction with the project context: RLS hides other projects. SKU and outlets come from the
// catalog by id (`orderCatalog`), never from its tables.
import {
  and,
  asc,
  contract,
  contractPriceRule,
  counterparty,
  desc,
  eq,
  gte,
  or,
  outletClosedDay,
  priceList,
  productGroup,
  productGroupMember,
  productPrice,
  promo,
  promoOutlet,
  type SQL,
  sql,
  stock,
  type Transaction,
  warehouse,
} from "@sfa/db";
import type { CatalogRef, OrderCatalog } from "../catalog/index.ts";

export interface Ref {
  id: string;
  externalCode: string;
  name: string;
}

export interface PageQuery {
  /** Part of the code or the name, any case. */
  search?: string | undefined;
  /** Only active (`true`) or only deactivated (`false`) rows; absent — both. */
  active?: boolean | undefined;
  offset: number;
  limit: number;
}

const missing = (id: string): Ref => ({ id, externalCode: "", name: "" });

const like = (search: string) => `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

type Entity =
  | typeof productGroup
  | typeof priceList
  | typeof warehouse
  | typeof counterparty
  | typeof contract
  | typeof promo;

function entityWhere(table: Entity, query: Omit<PageQuery, "offset" | "limit">): SQL | undefined {
  const conditions: (SQL | undefined)[] = [];
  const search = query.search?.trim();
  if (search) {
    const pattern = like(search);
    conditions.push(
      or(sql`${table.externalCode} ILIKE ${pattern}`, sql`${table.name} ILIKE ${pattern}`),
    );
  }
  if (query.active !== undefined) conditions.push(eq(table.active, query.active));
  return and(...conditions);
}

/** Active rows of a child table by owner: `owner` — the column, `ids` — the owners. */
async function activeCounts(
  tx: Transaction,
  table: string,
  owner: string,
  ids: readonly string[],
): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const result = await tx.execute<{ owner: string; n: number }>(
    sql`SELECT ${sql.identifier(owner)} AS owner, count(*)::int AS n FROM ${sql.identifier(table)}
        WHERE active AND ${sql.identifier(owner)} = ANY(${sql.param([...ids])}::uuid[])
        GROUP BY 1`,
  );
  return new Map(result.rows.map((r) => [r.owner, r.n]));
}

export interface GroupRow extends Ref {
  parentId: string | null;
  sortIndex: number | null;
  active: boolean;
  /** Active SKU of the group. */
  products: number;
}

/** Every group of the project, the tree in one list: siblings by sort index, then by name. */
export async function groups(tx: Transaction, query: { active?: boolean | undefined }) {
  const rows = await tx
    .select({
      id: productGroup.id,
      externalCode: productGroup.externalCode,
      name: productGroup.name,
      parentId: productGroup.parentId,
      sortIndex: productGroup.sortIndex,
      active: productGroup.active,
    })
    .from(productGroup)
    .where(entityWhere(productGroup, query))
    .orderBy(sql`${productGroup.sortIndex} ASC NULLS LAST`, asc(productGroup.name));
  const counts = await activeCounts(
    tx,
    "product_group_member",
    "group_id",
    rows.map((r) => r.id),
  );
  return rows.map((r): GroupRow => ({ ...r, products: counts.get(r.id) ?? 0 }));
}

export interface OwnedRow<T> {
  /** The SKU or outlet of the row. */
  ref: CatalogRef;
  value: T;
}

/**
 * A page of the rows of an owner (group, price list, warehouse, promo) by the code of their SKU or
 * outlet; `undefined` — no such owner in the project.
 */
async function ownedPage<T>(
  tx: Transaction,
  read: {
    owner: () => Promise<boolean>;
    rows: () => Promise<({ refId: string } & T)[]>;
    page: OrderCatalog["productPage"];
  },
  query: PageQuery,
): Promise<{ total: number; rows: OwnedRow<T>[] } | undefined> {
  if (!(await read.owner())) return undefined;
  const all = await read.rows();
  const byRef = new Map(all.map((r) => [r.refId, r]));
  const page = await read.page(tx, [...byRef.keys()], query);
  return {
    total: page.total,
    rows: page.rows.flatMap((ref) => {
      const row = byRef.get(ref.id);
      if (!row) return [];
      const { refId: _, ...value } = row;
      return [{ ref, value: value as T }];
    }),
  };
}

const exists = async (tx: Transaction, table: Entity, id: string) =>
  (await tx.select({ id: table.id }).from(table).where(eq(table.id, id))).length > 0;

const activeIs = (column: Parameters<typeof eq>[0], value: boolean | undefined) =>
  value === undefined ? undefined : eq(column, value);

export function groupProducts(
  tx: Transaction,
  catalog: OrderCatalog,
  groupId: string,
  query: PageQuery,
) {
  return ownedPage<{ active: boolean }>(
    tx,
    {
      owner: () => exists(tx, productGroup, groupId),
      rows: () =>
        tx
          .select({ refId: productGroupMember.productId, active: productGroupMember.active })
          .from(productGroupMember)
          .where(
            and(
              eq(productGroupMember.groupId, groupId),
              activeIs(productGroupMember.active, query.active),
            ),
          ),
      page: catalog.productPage,
    },
    query,
  );
}

export function prices(
  tx: Transaction,
  catalog: OrderCatalog,
  priceListId: string,
  query: PageQuery,
) {
  return ownedPage<{ price: string; active: boolean; updatedAt: Date }>(
    tx,
    {
      owner: () => exists(tx, priceList, priceListId),
      rows: () =>
        tx
          .select({
            refId: productPrice.productId,
            price: productPrice.price,
            active: productPrice.active,
            updatedAt: productPrice.updatedAt,
          })
          .from(productPrice)
          .where(
            and(
              eq(productPrice.priceListId, priceListId),
              activeIs(productPrice.active, query.active),
            ),
          ),
      page: catalog.productPage,
    },
    query,
  );
}

export function stockOf(
  tx: Transaction,
  catalog: OrderCatalog,
  warehouseId: string,
  query: PageQuery,
) {
  return ownedPage<{ quantity: number; active: boolean; updatedAt: Date }>(
    tx,
    {
      owner: () => exists(tx, warehouse, warehouseId),
      rows: () =>
        tx
          .select({
            refId: stock.productId,
            quantity: stock.quantity,
            active: stock.active,
            updatedAt: stock.updatedAt,
          })
          .from(stock)
          .where(and(eq(stock.warehouseId, warehouseId), activeIs(stock.active, query.active))),
      page: catalog.productPage,
    },
    query,
  );
}

export function promoOutlets(
  tx: Transaction,
  catalog: OrderCatalog,
  promoId: string,
  query: PageQuery,
) {
  return ownedPage<{ active: boolean }>(
    tx,
    {
      owner: () => exists(tx, promo, promoId),
      rows: () =>
        tx
          .select({ refId: promoOutlet.outletId, active: promoOutlet.active })
          .from(promoOutlet)
          .where(and(eq(promoOutlet.promoId, promoId), activeIs(promoOutlet.active, query.active))),
      page: catalog.outletPage,
    },
    query,
  );
}

export interface CountedRow extends Ref {
  active: boolean;
  /** Active rows of the entity: prices of a price list, stock of a warehouse. */
  count: number;
}

/** Every price list or warehouse of the project by code, with its active prices or stock. */
export async function ownersWithCounts(
  tx: Transaction,
  kind: "price_list" | "warehouse",
  query: { active?: boolean | undefined; search?: string | undefined },
): Promise<CountedRow[]> {
  const table = kind === "price_list" ? priceList : warehouse;
  const rows = await tx
    .select({
      id: table.id,
      externalCode: table.externalCode,
      name: table.name,
      active: table.active,
    })
    .from(table)
    .where(entityWhere(table, query))
    .orderBy(asc(table.externalCode));
  const counts =
    kind === "price_list"
      ? await activeCounts(
          tx,
          "product_price",
          "price_list_id",
          rows.map((r) => r.id),
        )
      : await activeCounts(
          tx,
          "stock",
          "warehouse_id",
          rows.map((r) => r.id),
        );
  return rows.map((r) => ({ ...r, count: counts.get(r.id) ?? 0 }));
}

async function entityPage<T extends Entity>(
  tx: Transaction,
  table: T,
  query: PageQuery,
  extra: SQL | undefined,
) {
  const where = and(entityWhere(table, query), extra);
  const rows = await tx
    .select()
    .from(table as Entity)
    .where(where)
    .orderBy(asc(table.externalCode))
    .offset(query.offset)
    .limit(query.limit);
  const [count] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(table as Entity)
    .where(where);
  return { total: count?.total ?? 0, rows: rows as T["$inferSelect"][] };
}

/** Counterparties by code, with their active contracts. */
export async function counterparties(tx: Transaction, query: PageQuery) {
  const page = await entityPage(tx, counterparty, query, undefined);
  const counts = await activeCounts(
    tx,
    "contract",
    "counterparty_id",
    page.rows.map((r) => r.id),
  );
  return {
    total: page.total,
    rows: page.rows.map((r) => ({
      id: r.id,
      externalCode: r.externalCode,
      name: r.name,
      active: r.active,
      count: counts.get(r.id) ?? 0,
    })),
  };
}

export interface ContractRow extends Ref {
  active: boolean;
  outlet: Ref;
  counterparty: Ref;
  priceList: Ref;
  warehouse: Ref | null;
  /** Active individual prices. */
  rules: number;
}

async function refsOf(tx: Transaction, table: Entity, ids: readonly (string | null)[]) {
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  if (unique.length === 0) return new Map<string, Ref>();
  const rows = await tx
    .select({ id: table.id, externalCode: table.externalCode, name: table.name })
    .from(table)
    .where(sql`${table.id} = ANY(${sql.param(unique)}::uuid[])`);
  return new Map(rows.map((r) => [r.id, r]));
}

/** Contracts by code, filtered by outlet or counterparty. */
export async function contracts(
  tx: Transaction,
  catalog: OrderCatalog,
  query: PageQuery & { outletId?: string | undefined; counterpartyId?: string | undefined },
) {
  const page = await entityPage(
    tx,
    contract,
    query,
    and(
      query.outletId ? eq(contract.outletId, query.outletId) : undefined,
      query.counterpartyId ? eq(contract.counterpartyId, query.counterpartyId) : undefined,
    ),
  );
  const rows = page.rows;
  const outlets = await catalog.describeOutlets(
    tx,
    rows.map((r) => r.outletId),
  );
  const parties = await refsOf(
    tx,
    counterparty,
    rows.map((r) => r.counterpartyId),
  );
  const lists = await refsOf(
    tx,
    priceList,
    rows.map((r) => r.priceListId),
  );
  const stores = await refsOf(
    tx,
    warehouse,
    rows.map((r) => r.warehouseId),
  );
  const counts = await activeCounts(
    tx,
    "contract_price_rule",
    "contract_id",
    rows.map((r) => r.id),
  );
  return {
    total: page.total,
    rows: rows.map(
      (r): ContractRow => ({
        id: r.id,
        externalCode: r.externalCode,
        name: r.name,
        active: r.active,
        outlet: outlets.get(r.outletId) ?? missing(r.outletId),
        counterparty: parties.get(r.counterpartyId) ?? missing(r.counterpartyId),
        priceList: lists.get(r.priceListId) ?? missing(r.priceListId),
        warehouse: r.warehouseId ? (stores.get(r.warehouseId) ?? missing(r.warehouseId)) : null,
        rules: counts.get(r.id) ?? 0,
      }),
    ),
  };
}

export interface RuleRow {
  id: string;
  product: Ref | null;
  group: Ref | null;
  priceList: Ref;
  active: boolean;
}

/** Individual prices of a contract; `undefined` — no such contract in the project. */
export async function contractRules(
  tx: Transaction,
  catalog: OrderCatalog,
  contractId: string,
): Promise<RuleRow[] | undefined> {
  if (!(await exists(tx, contract, contractId))) return undefined;
  const rows = await tx
    .select()
    .from(contractPriceRule)
    .where(eq(contractPriceRule.contractId, contractId))
    .orderBy(
      sql`${contractPriceRule.productId} IS NULL`,
      asc(contractPriceRule.createdAt),
      asc(contractPriceRule.id),
    );
  const products = await catalog.describeProducts(
    tx,
    rows.flatMap((r) => (r.productId ? [r.productId] : [])),
  );
  const groupRefs = await refsOf(
    tx,
    productGroup,
    rows.map((r) => r.groupId),
  );
  const lists = await refsOf(
    tx,
    priceList,
    rows.map((r) => r.priceListId),
  );
  return rows.map((r) => ({
    id: r.id,
    product: r.productId ? (products.get(r.productId) ?? missing(r.productId)) : null,
    group: r.groupId ? (groupRefs.get(r.groupId) ?? missing(r.groupId)) : null,
    priceList: lists.get(r.priceListId) ?? missing(r.priceListId),
    active: r.active,
  }));
}

/** Promos by start, latest first, with their active outlets. */
export async function promos(tx: Transaction, query: PageQuery) {
  const where = entityWhere(promo, query);
  const rows = await tx
    .select()
    .from(promo)
    .where(where)
    .orderBy(desc(promo.startsOn), asc(promo.externalCode))
    .offset(query.offset)
    .limit(query.limit);
  const [count] = await tx.select({ total: sql<number>`count(*)::int` }).from(promo).where(where);
  const counts = await activeCounts(
    tx,
    "promo_outlet",
    "promo_id",
    rows.map((r) => r.id),
  );
  return {
    total: count?.total ?? 0,
    rows: rows.map((r) => ({
      id: r.id,
      externalCode: r.externalCode,
      name: r.name,
      startsOn: r.startsOn,
      endsOn: r.endsOn,
      active: r.active,
      outlets: counts.get(r.id) ?? 0,
    })),
  };
}

/** Days off of outlets by date, filtered by outlet and the first date. */
export async function closedDays(
  tx: Transaction,
  catalog: OrderCatalog,
  query: Omit<PageQuery, "search"> & { outletId?: string | undefined; from?: string | undefined },
) {
  const where = and(
    query.outletId ? eq(outletClosedDay.outletId, query.outletId) : undefined,
    query.from ? gte(outletClosedDay.day, query.from) : undefined,
    query.active === undefined ? undefined : eq(outletClosedDay.active, query.active),
  );
  const rows = await tx
    .select({
      id: outletClosedDay.id,
      outletId: outletClosedDay.outletId,
      day: outletClosedDay.day,
      active: outletClosedDay.active,
    })
    .from(outletClosedDay)
    .where(where)
    .orderBy(asc(outletClosedDay.day), asc(outletClosedDay.id))
    .offset(query.offset)
    .limit(query.limit);
  const [count] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(outletClosedDay)
    .where(where);
  const outlets = await catalog.describeOutlets(
    tx,
    rows.map((r) => r.outletId),
  );
  return {
    total: count?.total ?? 0,
    rows: rows.map((r) => ({
      id: r.id,
      outlet: outlets.get(r.outletId) ?? missing(r.outletId),
      date: r.day,
      active: r.active,
    })),
  };
}
