// Published documents for other modules (visit acceptance, ADR-0017; mobile pull and config,
// ADR-0019), read inside their transaction of the sfa_app pool with the project context: RLS hides
// other projects' versions.
import { and, configVersion, eq, type Transaction } from "@sfa/db";
import { currentConfigVersion } from "../projects/index.ts";

/** A published version: the id of its row (strong ETag, the row is immutable) and the document. */
export interface PublishedVersion {
  id: string;
  document: unknown;
}

/** The published version `version` of the project; `undefined` if there is no such version. */
export async function findVersion(
  tx: Transaction,
  projectId: string,
  version: number,
): Promise<PublishedVersion | undefined> {
  const [row] = await tx
    .select({ id: configVersion.id, document: configVersion.document })
    .from(configVersion)
    .where(and(eq(configVersion.projectId, projectId), eq(configVersion.version, version)));
  return row;
}

/** The document of a published version of the project; `undefined` if there is no such version. */
export async function findDocument(
  tx: Transaction,
  projectId: string,
  version: number,
): Promise<unknown> {
  return (await findVersion(tx, projectId, version))?.document;
}

/**
 * Number of the current published version of the project; `null` — nothing is published yet.
 * Throws if the project is not visible in the transaction's context (a bug of the caller).
 */
export async function currentVersion(tx: Transaction, projectId: string): Promise<number | null> {
  const id = await currentConfigVersion.get(tx, projectId);
  if (id === undefined) throw new Error(`project ${projectId} not visible in its context`);
  if (id === null) return null;
  const [row] = await tx
    .select({ version: configVersion.version })
    .from(configVersion)
    .where(eq(configVersion.id, id));
  if (!row) throw new Error(`current config version of project ${projectId} not visible`);
  return row.version;
}
