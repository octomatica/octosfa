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
