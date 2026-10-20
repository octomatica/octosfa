// What visit acceptance (`visits`, ADR-0027 п. 2) needs to know about SKU, read inside its
// transaction of the sfa_app pool with the project context: RLS hides SKU of other projects.
import { inArray, product, type Transaction } from "@sfa/db";

/**
 * SKU of the project among `ids`, active or deactivated: a snapshot made before the deactivation
 * still names it. `ids` are lower-case UUIDs.
 */
export async function existingProducts(
  tx: Transaction,
  ids: readonly string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await tx
    .select({ id: product.id })
    .from(product)
    .where(inArray(product.id, [...new Set(ids)]));
  return new Set(rows.map((r) => r.id));
}

/** What the card of a visit shows about a SKU (task 2.14). */
export interface ProductSummary {
  id: string;
  externalCode: string;
  name: string;
}

/** SKU of the project among `ids`, deactivated ones included: the card shows what was answered. */
export async function describeProducts(
  tx: Transaction,
  ids: readonly string[],
): Promise<ProductSummary[]> {
  if (ids.length === 0) return [];
  return tx
    .select({ id: product.id, externalCode: product.externalCode, name: product.name })
    .from(product)
    .where(inArray(product.id, [...new Set(ids)]));
}
