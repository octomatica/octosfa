// What the SKU streams of the mobile pull (`sync`, ADR-0031) need from the catalog, read inside its
// snapshot transaction of the sfa_app pool with the project context: RLS hides other projects'
// rows, the explicit project filter is the first line.
import {
  and,
  asc,
  assignment,
  eq,
  gt,
  inArray,
  outletAssortment,
  product,
  productList,
  sql,
  type Transaction,
} from "@sfa/db";

/** A SKU of stream `products` (ADR-0031 п. 2) with its `change_seq`. */
export interface SyncProductRow {
  id: string;
  externalCode: string;
  name: string;
  brand: string | null;
  category: string | null;
  /** Values of the extra fields by attribute key (ADR-0026 п. 2). */
  attributes: Record<string, string>;
  /** Weight of one unit, kg, decimal string (RFC-7 «Данные»): order weight; 0 — unknown. */
  weightKg: string;
  /** VAT rate of the SKU, %, decimal string; empty — the project's rate (ADR-0127 п. 5). */
  vatRate: string | null;
  active: boolean;
  changeSeq: number;
}

/** A list of stream `product_lists` with its members (ADR-0031 п. 3). */
export interface SyncProductListRow {
  id: string;
  key: string;
  name: string;
  kind: "static" | "matrix";
  active: boolean;
  /** `static`: SKU of the active items, ordered by id; `matrix`: always empty. */
  productIds: string[];
  /** The greatest `change_seq` of the list and of its items. */
  changeSeq: number;
}

/** A row of stream `outlet_assortment` (ADR-0031 п. 4) with its `change_seq`. */
export interface SyncAssortmentRow {
  id: string;
  listId: string;
  outletId: string;
  productId: string;
  active: boolean;
  changeSeq: number;
}

/**
 * Up to `limit` SKU of the project, active and deactivated, with `change_seq` above `afterSeq`, in
 * `change_seq` order.
 */
export async function productPage(
  tx: Transaction,
  projectId: string,
  afterSeq: number,
  limit: number,
): Promise<SyncProductRow[]> {
  const rows = await tx
    .select({
      id: product.id,
      externalCode: product.externalCode,
      name: product.name,
      brand: product.brand,
      category: product.category,
      attributes: product.attributes,
      weightKg: product.weightKg,
      vatRate: product.vatRate,
      active: product.active,
      changeSeq: product.changeSeq,
    })
    .from(product)
    .where(and(eq(product.projectId, projectId), gt(product.changeSeq, afterSeq)))
    .orderBy(asc(product.changeSeq))
    .limit(limit);
  return rows.map((r) => ({ ...r, attributes: r.attributes as Record<string, string> }));
}

/** Ids of the project's lists with one of `keys`, sorted; keys of no list are skipped. */
export async function listIdsByKeys(
  tx: Transaction,
  projectId: string,
  keys: readonly string[],
): Promise<string[]> {
  if (keys.length === 0) return [];
  const rows = await tx
    .select({ id: productList.id })
    .from(productList)
    .where(and(eq(productList.projectId, projectId), inArray(productList.key, [...keys])))
    .orderBy(asc(productList.id));
  return rows.map((r) => r.id);
}

/**
 * Up to `limit` lists among `listIds` whose own `change_seq` or that of any of their items is
 * above `afterSeq`, in the order of that greatest number. Numbers never repeat across lists: each
 * is the number of the list itself or of one of its own items.
 */
export async function productListPage(
  tx: Transaction,
  projectId: string,
  listIds: readonly string[],
  afterSeq: number,
  limit: number,
): Promise<SyncProductListRow[]> {
  if (listIds.length === 0) return [];
  // Spelled out with table names: drizzle leaves columns of a one-table select unqualified, and
  // `id` inside the subqueries would then be the item's.
  const itemsSeq = sql`(SELECT max(i.change_seq) FROM product_list_item i
    WHERE i.project_id = ${projectId} AND i.list_id = product_list.id)`;
  const seq = sql<string>`greatest(product_list.change_seq, coalesce(${itemsSeq}, 0))`;
  const rows = await tx
    .select({
      id: productList.id,
      key: productList.key,
      name: productList.name,
      kind: productList.kind,
      active: productList.active,
      productIds: sql<string[]>`CASE WHEN product_list.kind = 'static' THEN coalesce(
        (SELECT array_agg(i.product_id ORDER BY i.product_id) FROM product_list_item i
          WHERE i.project_id = ${projectId} AND i.list_id = product_list.id AND i.active), '{}')
        ELSE '{}' END`,
      changeSeq: seq,
    })
    .from(productList)
    .where(
      and(
        eq(productList.projectId, projectId),
        inArray(productList.id, [...listIds]),
        sql`${seq} > ${afterSeq}`,
      ),
    )
    .orderBy(asc(seq))
    .limit(limit);
  return rows.map((r) => ({ ...r, changeSeq: Number(r.changeSeq) }));
}

/**
 * Up to `limit` assortment rows of lists among `listIds` for outlets of the user's scope (an
 * active assignment or one of `planOutletIds`, ADR-0041 п. 3), with `change_seq` above `afterSeq`, in `change_seq` order; deactivated rows included.
 * Only lists of kind `matrix` have an assortment (ADR-0030 п. 5); the kind is checked anyway.
 */
export async function assortmentPage(
  tx: Transaction,
  projectId: string,
  userId: string,
  planOutletIds: readonly string[],
  listIds: readonly string[],
  afterSeq: number,
  limit: number,
): Promise<SyncAssortmentRow[]> {
  if (listIds.length === 0) return [];
  return tx
    .select({
      id: outletAssortment.id,
      listId: outletAssortment.listId,
      outletId: outletAssortment.outletId,
      productId: outletAssortment.productId,
      active: outletAssortment.active,
      changeSeq: outletAssortment.changeSeq,
    })
    .from(outletAssortment)
    .where(
      and(
        eq(outletAssortment.projectId, projectId),
        inArray(outletAssortment.listId, [...listIds]),
        gt(outletAssortment.changeSeq, afterSeq),
        sql`EXISTS (SELECT 1 FROM ${productList} WHERE ${productList.id} = ${outletAssortment.listId}
          AND ${productList.projectId} = ${projectId} AND ${productList.kind} = 'matrix')`,
        sql`(EXISTS (SELECT 1 FROM ${assignment} WHERE ${assignment.outletId} = ${outletAssortment.outletId}
          AND ${assignment.projectId} = ${projectId} AND ${assignment.userId} = ${userId}
          AND ${assignment.active}) OR ${
            planOutletIds.length === 0
              ? sql`false`
              : inArray(outletAssortment.outletId, [...planOutletIds])
          })`,
      ),
    )
    .orderBy(asc(outletAssortment.changeSeq))
    .limit(limit);
}
