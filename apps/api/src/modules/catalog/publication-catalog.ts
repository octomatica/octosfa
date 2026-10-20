// Names of the project catalog for the publication checks of `config` (task 2.8, ADR-0026 п. 3,
// ADR-0028 п. 7), read inside its transaction of the sfa_app pool with the project context.
import type { Catalog } from "@sfa/config";
import {
  and,
  asc,
  eq,
  outletAttribute,
  productAttribute,
  productList,
  type Transaction,
} from "@sfa/db";

/** Keys of the active extra attributes of outlets and SKU and of the active product lists. */
export async function publicationCatalog(tx: Transaction, projectId: string): Promise<Catalog> {
  // One after another: the queries share the connection of the transaction.
  const outletAttributes = await tx
    .select({ key: outletAttribute.key })
    .from(outletAttribute)
    .where(and(eq(outletAttribute.projectId, projectId), eq(outletAttribute.active, true)))
    .orderBy(asc(outletAttribute.key));
  const productAttributes = await tx
    .select({ key: productAttribute.key })
    .from(productAttribute)
    .where(and(eq(productAttribute.projectId, projectId), eq(productAttribute.active, true)))
    .orderBy(asc(productAttribute.key));
  const productLists = await tx
    .select({ key: productList.key })
    .from(productList)
    .where(and(eq(productList.projectId, projectId), eq(productList.active, true)))
    .orderBy(asc(productList.key));
  return {
    outletAttributes: outletAttributes.map((r) => r.key),
    productAttributes: productAttributes.map((r) => r.key),
    productLists: productLists.map((r) => r.key),
  };
}
