// Published documents for other modules (visit acceptance, ADR-0017), read inside their
// transaction of the sfa_app pool with the project context: RLS hides other projects' versions.
import { and, configVersion, eq, type Transaction } from "@sfa/db";

/** The document of a published version of the project; `undefined` if there is no such version. */
export async function findDocument(
  tx: Transaction,
  projectId: string,
  version: number,
): Promise<unknown> {
  const [row] = await tx
    .select({ document: configVersion.document })
    .from(configVersion)
    .where(and(eq(configVersion.projectId, projectId), eq(configVersion.version, version)));
  return row?.document;
}
