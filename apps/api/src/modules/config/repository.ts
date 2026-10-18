// Table `config_version` through the sfa_app pool, inside a transaction with the project's
// context: RLS hides the versions of other projects and tenants (ADR-0001).
import { and, configVersion, desc, eq, type Transaction } from "@sfa/db";

export interface VersionRow {
  id: string;
  version: number;
  publishedAt: Date;
  publishedBy: string;
}

const versionColumns = {
  id: configVersion.id,
  version: configVersion.version,
  publishedAt: configVersion.publishedAt,
  publishedBy: configVersion.publishedBy,
};

/** Versions of the project, newest first. */
export function listVersions(tx: Transaction, projectId: string): Promise<VersionRow[]> {
  return tx
    .select(versionColumns)
    .from(configVersion)
    .where(eq(configVersion.projectId, projectId))
    .orderBy(desc(configVersion.version));
}

export async function getVersion(
  tx: Transaction,
  projectId: string,
  version: number,
): Promise<(VersionRow & { document: unknown }) | undefined> {
  const [row] = await tx
    .select({ ...versionColumns, document: configVersion.document })
    .from(configVersion)
    .where(and(eq(configVersion.projectId, projectId), eq(configVersion.version, version)));
  return row;
}

/** Documents of every version of the project: the history a new version is checked against. */
export function allDocuments(
  tx: Transaction,
  projectId: string,
): Promise<{ version: number; document: unknown }[]> {
  return tx
    .select({ version: configVersion.version, document: configVersion.document })
    .from(configVersion)
    .where(eq(configVersion.projectId, projectId));
}

export async function insertVersion(
  tx: Transaction,
  values: {
    tenantId: string;
    projectId: string;
    version: number;
    document: unknown;
    publishedAt: Date;
    publishedBy: string;
  },
): Promise<VersionRow> {
  const [row] = await tx.insert(configVersion).values(values).returning(versionColumns);
  if (!row) throw new Error("config_version insert returned no row");
  return row;
}
