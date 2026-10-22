// Attributes of outlets and SKU for the field catalog of reports (`reports`, ADR-0064 п. 1), read
// inside its transaction of the sfa_app pool with the project context.
import { asc, eq, outletAttribute, productAttribute, type Transaction } from "@sfa/db";

export interface ReportAttribute {
  key: string;
  name: string;
  active: boolean;
}

/** Every extra attribute of the project's outlets and SKU, deactivated ones included, by key. */
export async function reportAttributes(
  tx: Transaction,
  projectId: string,
): Promise<{ outlet: ReportAttribute[]; product: ReportAttribute[] }> {
  // One after another: the queries share the connection of the transaction.
  const outlet = await tx
    .select({
      key: outletAttribute.key,
      name: outletAttribute.name,
      active: outletAttribute.active,
    })
    .from(outletAttribute)
    .where(eq(outletAttribute.projectId, projectId))
    .orderBy(asc(outletAttribute.key));
  const product = await tx
    .select({
      key: productAttribute.key,
      name: productAttribute.name,
      active: productAttribute.active,
    })
    .from(productAttribute)
    .where(eq(productAttribute.projectId, projectId))
    .orderBy(asc(productAttribute.key));
  return { outlet, product };
}
