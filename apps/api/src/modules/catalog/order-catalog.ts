// What the directories of field orders (`orders`, task O.4, ADR-0130) need from the catalog, inside
// their transaction of the sfa_app pool with the project context: SKU and outlets by code for the
// import files, and pages of SKU or outlets among the ids of a directory for the admin lists.
import { and, asc, inArray, or, outlet, product, type SQL, sql, type Transaction } from "@sfa/db";

/** A SKU or an outlet as a directory of orders names it. */
export interface CatalogRef {
  id: string;
  externalCode: string;
  name: string;
}

export interface RefPageQuery {
  /** Part of the code or the name, any case. */
  search?: string | undefined;
  offset: number;
  limit: number;
}

const CHUNK = 500;

type Source = typeof product | typeof outlet;

async function byCode(
  tx: Transaction,
  table: Source,
  codes: readonly string[],
): Promise<Map<string, CatalogRef>> {
  const unique = [...new Set(codes)];
  const found = new Map<string, CatalogRef>();
  for (let i = 0; i < unique.length; i += CHUNK) {
    const rows = await tx
      .select({ id: table.id, externalCode: table.externalCode, name: table.name })
      .from(table)
      .where(inArray(table.externalCode, unique.slice(i, i + CHUNK)));
    for (const row of rows) found.set(row.externalCode, row);
  }
  return found;
}

const like = (search: string) => `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Up to `limit` of the rows of `table` among `ids`, by code, with the total; deactivated ones
 * included. The ids go as one array parameter: a price list holds thousands of SKU.
 */
async function pageOf(
  tx: Transaction,
  table: Source,
  ids: readonly string[],
  query: RefPageQuery,
): Promise<{ total: number; rows: CatalogRef[] }> {
  if (ids.length === 0) return { total: 0, rows: [] };
  const conditions: SQL[] = [sql`${table.id} = ANY(${sql.param([...new Set(ids)])}::uuid[])`];
  const search = query.search?.trim();
  if (search) {
    const pattern = like(search);
    const match = or(
      sql`${table.externalCode} ILIKE ${pattern}`,
      sql`${table.name} ILIKE ${pattern}`,
    );
    if (match) conditions.push(match);
  }
  const where = and(...conditions);
  const rows = await tx
    .select({ id: table.id, externalCode: table.externalCode, name: table.name })
    .from(table)
    .where(where)
    .orderBy(asc(table.externalCode), asc(table.id))
    .offset(query.offset)
    .limit(query.limit);
  const [count] = await tx.select({ total: sql<number>`count(*)::int` }).from(table).where(where);
  return { total: count?.total ?? 0, rows };
}

export const productsByCode = (tx: Transaction, codes: readonly string[]) =>
  byCode(tx, product, codes);
export const outletsByCode = (tx: Transaction, codes: readonly string[]) =>
  byCode(tx, outlet, codes);
export const productRefPage = (tx: Transaction, ids: readonly string[], query: RefPageQuery) =>
  pageOf(tx, product, ids, query);
export const outletRefPage = (tx: Transaction, ids: readonly string[], query: RefPageQuery) =>
  pageOf(tx, outlet, ids, query);

async function describe(
  tx: Transaction,
  table: Source,
  ids: readonly string[],
): Promise<Map<string, CatalogRef>> {
  const unique = [...new Set(ids)];
  const found = new Map<string, CatalogRef>();
  for (let i = 0; i < unique.length; i += CHUNK) {
    const rows = await tx
      .select({ id: table.id, externalCode: table.externalCode, name: table.name })
      .from(table)
      .where(inArray(table.id, unique.slice(i, i + CHUNK)));
    for (const row of rows) found.set(row.id, row);
  }
  return found;
}

/**
 * Orders of the admin list and their export (`orders`, task O.10, ADR-0136 п. 4): a condition «the
 * outlet `id` has `search` in its code or name», as SQL over the caller's column. The export query
 * is frozen by the API and run by the worker, so the outlet is matched inside the query, not by ids.
 */
export function outletMatchSql(id: SQL, search: string): SQL {
  const pattern = like(search.trim());
  return sql`EXISTS (SELECT 1 FROM ${outlet} WHERE ${outlet.id} = ${id}
    AND (${outlet.externalCode} ILIKE ${pattern} OR ${outlet.name} ILIKE ${pattern}))`;
}

/** Code and name of the outlet or SKU `id` as scalar subqueries, for a frozen export query. */
function refSql(table: Source, id: SQL): { code: SQL; name: SQL } {
  return {
    code: sql`(SELECT ${table.externalCode} FROM ${table} WHERE ${table.id} = ${id})`,
    name: sql`(SELECT ${table.name} FROM ${table} WHERE ${table.id} = ${id})`,
  };
}

export const outletRefSql = (id: SQL) => refSql(outlet, id);
export const productRefSql = (id: SQL) => refSql(product, id);

export const describeProductRefs = (tx: Transaction, ids: readonly string[]) =>
  describe(tx, product, ids);
export const describeOutletRefs = (tx: Transaction, ids: readonly string[]) =>
  describe(tx, outlet, ids);

/** What pricing an order line needs of its SKU (`orders`, task O.7, spec §11). */
export interface OrderProduct {
  id: string;
  /** false — deactivated: no longer in the catalog of the phone. */
  active: boolean;
  /** Weight of one unit, kg, decimal string (0 — unknown). */
  weightKg: string;
  /** VAT rate of the SKU, %, decimal string; `null` — the rate of the project. */
  vatRate: string | null;
}

/** SKU of the project among `ids` by id, deactivated ones included. */
export async function orderProducts(
  tx: Transaction,
  ids: readonly string[],
): Promise<Map<string, OrderProduct>> {
  const unique = [...new Set(ids)];
  const found = new Map<string, OrderProduct>();
  for (let i = 0; i < unique.length; i += CHUNK) {
    const rows = await tx
      .select({
        id: product.id,
        active: product.active,
        weightKg: product.weightKg,
        vatRate: product.vatRate,
      })
      .from(product)
      .where(inArray(product.id, unique.slice(i, i + CHUNK)));
    for (const row of rows) found.set(row.id, row);
  }
  return found;
}
