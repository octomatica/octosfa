// Tables `product`, `product_attribute`, `product_list`, `product_list_item`, `product_list_rule` and
// `outlet_assortment` of one project (task 2.5, ADR-0030), through the sfa_app pool with the tenant
// and project of the request: RLS hides the rows of other projects and tenants (ADR-0001).
import {
  type AppDatabase,
  and,
  eq,
  inArray,
  lockChangeSeq,
  outlet,
  outletAssortment,
  outletAttribute,
  product,
  productAttribute,
  productList,
  productListItem,
  productListRule,
  type SQL,
  sql,
  type Transaction,
} from "@sfa/db";
import { reportsOutbox } from "../reports/index.ts";
import { type AssortmentChange, recomputeAssortment } from "./assortment.ts";
import type { MatrixRule } from "./list-rows.ts";
import type { ProductValues } from "./product-rows.ts";
import type { ProjectContext } from "./repository.ts";

export type ListKind = "static" | "matrix";

export interface StoredProduct extends ProductValues {
  id: string;
  externalCode: string;
}

export interface ProductFilter {
  /** Part of the code or name, ignoring case. */
  search?: string | undefined;
  brand?: string | undefined;
  category?: string | undefined;
  offset: number;
  limit: number;
}

export interface ProductPageRows {
  total: number;
  rows: StoredProduct[];
  /** Every brand and category of the project, for the filters. */
  brands: string[];
  categories: string[];
}

export interface StoredList {
  id: string;
  key: string;
  name: string;
  kind: ListKind;
  active: boolean;
  /** Active SKU of a `static` list, rules of a `matrix` one. */
  size: number;
}

export type ListEntry =
  | { kind: "static"; product: StoredProduct }
  | {
      kind: "matrix";
      outlet: { id: string; externalCode: string; name: string } | null;
      outletMatch: Record<string, string>;
      product: StoredProduct;
    };

export interface OutletAssortmentList {
  list: Omit<StoredList, "size">;
  products: StoredProduct[];
}

const productColumns = {
  id: product.id,
  externalCode: product.externalCode,
  name: product.name,
  brand: product.brand,
  category: product.category,
  weightKg: product.weightKg,
  vatRate: product.vatRate,
  attributes: product.attributes,
  active: product.active,
};

const asProduct = (row: Omit<StoredProduct, "attributes"> & { attributes: unknown }) =>
  ({ ...row, attributes: row.attributes as Record<string, string> }) as StoredProduct;

const listColumns = {
  id: productList.id,
  key: productList.key,
  name: productList.name,
  kind: productList.kind,
  active: productList.active,
};

/** `%`, `_` and `\` of the search text match themselves. */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const CHUNK = 500;

/**
 * What a new import of a `static` list changes in its items (ADR-0030 п. 3): SKU of the file become
 * active items, items missing from the file are deactivated, the rest stay untouched.
 */
export function diffItems(
  stored: readonly { productId: string; active: boolean }[],
  productIds: readonly string[],
): { insert: string[]; activate: string[]; deactivate: string[] } {
  const wanted = new Set(productIds);
  const byProduct = new Map(stored.map((s) => [s.productId, s.active]));
  return {
    insert: productIds.filter((id) => !byProduct.has(id)),
    activate: productIds.filter((id) => byProduct.get(id) === false),
    deactivate: stored.filter((s) => s.active && !wanted.has(s.productId)).map((s) => s.productId),
  };
}

export class ProductRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  /** One transaction under the project context: an import is all of its rows or none. */
  transaction<T>(ctx: ProjectContext, fn: (tx: ProductTransaction) => Promise<T>): Promise<T> {
    return this.db.withContext(ctx, (tx) => fn(new ProductTransaction(tx, ctx)));
  }

  async products(ctx: ProjectContext, filter: ProductFilter): Promise<ProductPageRows> {
    return this.db.withContext(ctx, async (tx) => {
      const conditions: SQL[] = [];
      const search = filter.search?.trim();
      if (search) {
        const pattern = likePattern(search);
        conditions.push(
          sql`(${product.externalCode} ILIKE ${pattern} OR ${product.name} ILIKE ${pattern})`,
        );
      }
      if (filter.brand) conditions.push(eq(product.brand, filter.brand));
      if (filter.category) conditions.push(eq(product.category, filter.category));
      const where = conditions.length > 0 ? and(...conditions) : undefined;
      const [count] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(product)
        .where(where);
      const rows = await tx
        .select(productColumns)
        .from(product)
        .where(where)
        .orderBy(product.externalCode, product.id)
        .offset(filter.offset)
        .limit(filter.limit);
      const brands = await tx
        .selectDistinct({ value: product.brand })
        .from(product)
        .where(sql`${product.brand} IS NOT NULL`)
        .orderBy(product.brand);
      const categories = await tx
        .selectDistinct({ value: product.category })
        .from(product)
        .where(sql`${product.category} IS NOT NULL`)
        .orderBy(product.category);
      return {
        total: count?.total ?? 0,
        rows: rows.map(asProduct),
        brands: brands.map((b) => b.value as string),
        categories: categories.map((c) => c.value as string),
      };
    });
  }

  lists(ctx: ProjectContext): Promise<StoredList[]> {
    return this.db.withContext(ctx, async (tx) => {
      const rows = await tx
        .select({
          ...listColumns,
          // Raw names: inside a subquery drizzle writes columns without their table.
          size: sql<number>`CASE product_list.kind
            WHEN 'static' THEN (SELECT count(*) FROM product_list_item i
              WHERE i.list_id = product_list.id AND i.active)
            ELSE (SELECT count(*) FROM product_list_rule r
              WHERE r.list_id = product_list.id) END::int`,
        })
        .from(productList)
        .orderBy(productList.key);
      return rows;
    });
  }

  list(ctx: ProjectContext, listId: string): Promise<StoredList | undefined> {
    return this.lists(ctx).then((all) => all.find((l) => l.id === listId));
  }

  /** A new list; `"taken"` if the project already has a list with this key. */
  createList(
    ctx: ProjectContext,
    values: { key: string; name: string; kind: ListKind },
  ): Promise<StoredList | "taken"> {
    return this.db.withContext(ctx, async (tx) => {
      await lockChangeSeq(tx, ctx.projectId);
      const [row] = await tx
        .insert(productList)
        .values({ tenantId: ctx.tenantId, projectId: ctx.projectId, ...values })
        .onConflictDoNothing({ target: [productList.projectId, productList.key] })
        .returning(listColumns);
      return row ? { ...row, size: 0 } : "taken";
    });
  }

  /** Active items of a `static` list or the rules of a `matrix` one, by SKU code. */
  entries(
    ctx: ProjectContext,
    list: { id: string; kind: ListKind },
    page: { offset: number; limit: number },
  ): Promise<{ total: number; entries: ListEntry[] }> {
    return this.db.withContext(ctx, async (tx) => {
      if (list.kind === "static") {
        const where = and(eq(productListItem.listId, list.id), eq(productListItem.active, true));
        const [count] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(productListItem)
          .where(where);
        const rows = await tx
          .select(productColumns)
          .from(productListItem)
          .innerJoin(product, eq(product.id, productListItem.productId))
          .where(where)
          .orderBy(product.externalCode, product.id)
          .offset(page.offset)
          .limit(page.limit);
        return {
          total: count?.total ?? 0,
          entries: rows.map((r) => ({ kind: "static" as const, product: asProduct(r) })),
        };
      }
      const where = eq(productListRule.listId, list.id);
      const [count] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(productListRule)
        .where(where);
      const rows = await tx
        .select({
          product: productColumns,
          outletId: outlet.id,
          outletCode: outlet.externalCode,
          outletName: outlet.name,
          outletMatch: productListRule.outletMatch,
        })
        .from(productListRule)
        .innerJoin(product, eq(product.id, productListRule.productId))
        .leftJoin(outlet, eq(outlet.id, productListRule.outletId))
        .where(where)
        .orderBy(
          sql`${outlet.externalCode} NULLS FIRST`,
          sql`${productListRule.outletMatch}::text COLLATE "C"`,
          product.externalCode,
          productListRule.id,
        )
        .offset(page.offset)
        .limit(page.limit);
      return {
        total: count?.total ?? 0,
        entries: rows.map((r) => ({
          kind: "matrix" as const,
          outlet:
            r.outletId && r.outletCode && r.outletName
              ? { id: r.outletId, externalCode: r.outletCode, name: r.outletName }
              : null,
          outletMatch: r.outletMatch as Record<string, string>,
          product: asProduct(r.product),
        })),
      };
    });
  }

  /**
   * Assortment of the outlet in every active list (ADR-0030 п. 5): the active SKU of a `static`
   * list, the stored assortment of a `matrix` one. `undefined` if the outlet is not in the project.
   */
  assortment(ctx: ProjectContext, outletId: string): Promise<OutletAssortmentList[] | undefined> {
    return this.db.withContext(ctx, async (tx) => {
      const [found] = await tx
        .select({ active: outlet.active })
        .from(outlet)
        .where(eq(outlet.id, outletId));
      if (!found) return undefined;
      const lists = await tx
        .select(listColumns)
        .from(productList)
        .where(eq(productList.active, true))
        .orderBy(productList.key);
      const fromItems = await tx
        .select({ listId: productListItem.listId, product: productColumns })
        .from(productListItem)
        .innerJoin(product, eq(product.id, productListItem.productId))
        .where(and(eq(productListItem.active, true), eq(product.active, true)))
        .orderBy(product.externalCode);
      const fromMatrix = await tx
        .select({ listId: outletAssortment.listId, product: productColumns })
        .from(outletAssortment)
        .innerJoin(product, eq(product.id, outletAssortment.productId))
        .where(and(eq(outletAssortment.outletId, outletId), eq(outletAssortment.active, true)))
        .orderBy(product.externalCode);
      // An inactive outlet has no assortment (ADR-0030 п. 5), static lists included.
      return lists.map((list) => ({
        list,
        products: (!found.active ? [] : list.kind === "static" ? fromItems : fromMatrix)
          .filter((r) => r.listId === list.id)
          .map((r) => asProduct(r.product)),
      }));
    });
  }
}

/** Writes of one import of SKU or of a list, inside its transaction. */
export class ProductTransaction {
  private readonly tx: Transaction;
  private readonly ctx: ProjectContext;

  constructor(tx: Transaction, ctx: ProjectContext) {
    this.tx = tx;
    this.ctx = ctx;
  }

  /**
   * The first action of an import: the `change_seq` lock of the project (ADR-0019 п. 1). Imports
   * of SKU, lists and outlets of one project run one after another, so the assortment is computed
   * from a settled state.
   */
  async lockProject(): Promise<void> {
    await lockChangeSeq(this.tx, this.ctx.projectId);
  }

  async productsByCode(codes: readonly string[]): Promise<Map<string, StoredProduct>> {
    const found = new Map<string, StoredProduct>();
    for (let i = 0; i < codes.length; i += CHUNK) {
      const rows = await this.tx
        .select(productColumns)
        .from(product)
        .where(inArray(product.externalCode, codes.slice(i, i + CHUNK)));
      for (const row of rows) found.set(row.externalCode, asProduct(row));
    }
    return found;
  }

  async insertProducts(rows: { externalCode: string; values: ProductValues }[]): Promise<void> {
    for (let i = 0; i < rows.length; i += CHUNK) {
      await this.tx.insert(product).values(
        rows.slice(i, i + CHUNK).map(({ externalCode, values }) => ({
          tenantId: this.ctx.tenantId,
          projectId: this.ctx.projectId,
          externalCode,
          ...values,
        })),
      );
    }
  }

  /** Tells the marts the SKU of the project changed (ADR-0062 п. 8). */
  productsChanged(): Promise<void> {
    return reportsOutbox.enqueue(this.tx, { kind: "product_changed" });
  }

  async updateProduct(id: string, values: ProductValues): Promise<void> {
    await this.tx
      .update(product)
      .set({ ...values, updatedAt: sql`now()` })
      .where(eq(product.id, id));
  }

  /** Descriptions of the extra columns; one that was deactivated becomes active again. */
  async upsertAttributes(attributes: readonly { key: string; name: string }[]): Promise<void> {
    if (attributes.length === 0) return;
    await this.tx
      .insert(productAttribute)
      .values(
        attributes.map((a) => ({
          tenantId: this.ctx.tenantId,
          projectId: this.ctx.projectId,
          ...a,
        })),
      )
      .onConflictDoUpdate({
        target: [productAttribute.projectId, productAttribute.key],
        set: { active: true, updatedAt: sql`now()` },
        setWhere: sql`NOT ${productAttribute.active}`,
      });
  }

  /** The list, locked against a concurrent import of the same list; `undefined` if none. */
  async list(listId: string): Promise<{ id: string; kind: ListKind } | undefined> {
    const [row] = await this.tx
      .select({ id: productList.id, kind: productList.kind })
      .from(productList)
      .where(eq(productList.id, listId))
      .for("update");
    return row;
  }

  /** Ids of every SKU of the project by code. */
  async productCodes(): Promise<Map<string, string>> {
    const rows = await this.tx.select({ id: product.id, code: product.externalCode }).from(product);
    return new Map(rows.map((r) => [r.code, r.id]));
  }

  /** Ids of every outlet of the project by code. */
  async outletCodes(): Promise<Map<string, string>> {
    const rows = await this.tx.select({ id: outlet.id, code: outlet.externalCode }).from(outlet);
    return new Map(rows.map((r) => [r.code, r.id]));
  }

  /** Keys of the active extra attributes of the outlets (ADR-0026 п. 1). */
  async outletAttributeKeys(): Promise<Set<string>> {
    const rows = await this.tx
      .select({ key: outletAttribute.key })
      .from(outletAttribute)
      .where(eq(outletAttribute.active, true));
    return new Set(rows.map((r) => r.key));
  }

  /** Makes `productIds` the active items of a `static` list (ADR-0030 п. 3). */
  async replaceItems(
    listId: string,
    productIds: readonly string[],
  ): Promise<{ added: number; removed: number }> {
    const stored = await this.tx
      .select({ productId: productListItem.productId, active: productListItem.active })
      .from(productListItem)
      .where(eq(productListItem.listId, listId));
    const diff = diffItems(stored, productIds);
    for (let i = 0; i < diff.insert.length; i += CHUNK) {
      await this.tx.insert(productListItem).values(
        diff.insert.slice(i, i + CHUNK).map((productId) => ({
          tenantId: this.ctx.tenantId,
          projectId: this.ctx.projectId,
          listId,
          productId,
        })),
      );
    }
    for (const [ids, active] of [
      [diff.activate, true],
      [diff.deactivate, false],
    ] as const) {
      for (let i = 0; i < ids.length; i += CHUNK) {
        await this.tx
          .update(productListItem)
          .set({ active, updatedAt: sql`now()` })
          .where(
            and(
              eq(productListItem.listId, listId),
              inArray(productListItem.productId, ids.slice(i, i + CHUNK)),
            ),
          );
      }
    }
    return { added: diff.insert.length + diff.activate.length, removed: diff.deactivate.length };
  }

  /** Replaces every rule of a `matrix` list (ADR-0030 п. 4) and recomputes its assortment. */
  async replaceRules(listId: string, rules: readonly MatrixRule[]): Promise<AssortmentChange> {
    await this.tx.delete(productListRule).where(eq(productListRule.listId, listId));
    for (let i = 0; i < rules.length; i += CHUNK) {
      await this.tx.insert(productListRule).values(
        rules.slice(i, i + CHUNK).map((r) => ({
          tenantId: this.ctx.tenantId,
          projectId: this.ctx.projectId,
          listId,
          productId: r.productId,
          outletId: r.outletId,
          outletMatch: r.outletMatch,
        })),
      );
    }
    return recomputeAssortment(this.tx, this.ctx, listId);
  }

  /** Recomputes the assortment of every `matrix` list of the project (ADR-0030 п. 6). */
  recomputeAssortment(): Promise<AssortmentChange> {
    return recomputeAssortment(this.tx, this.ctx);
  }
}
