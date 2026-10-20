// Tables `config_version` and `config_draft` through the sfa_app pool, inside a transaction with the
// project's context: RLS hides the versions and drafts of other projects and tenants (ADR-0001).
import { and, configDraft, configVersion, desc, eq, type Transaction } from "@sfa/db";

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

/** The version with row id `id` and its document (the current version of a project). */
export async function getVersionById(
  tx: Transaction,
  id: string,
): Promise<(VersionRow & { document: unknown }) | undefined> {
  const [row] = await tx
    .select({ ...versionColumns, document: configVersion.document })
    .from(configVersion)
    .where(eq(configVersion.id, id));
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

export interface DraftRow {
  document: unknown;
  revision: number;
  savedAt: Date;
  savedBy: string;
}

const draftColumns = {
  document: configDraft.document,
  revision: configDraft.revision,
  savedAt: configDraft.savedAt,
  savedBy: configDraft.savedBy,
};

/** The draft of the project; `undefined` — nobody has saved it yet (ADR-0028 п. 2). */
export async function getDraft(tx: Transaction, projectId: string): Promise<DraftRow | undefined> {
  const [row] = await tx
    .select(draftColumns)
    .from(configDraft)
    .where(eq(configDraft.projectId, projectId));
  return row;
}

/**
 * Writes the draft of the project with `revision`: creates the row on the first save. The caller
 * holds the lock of the project row and has checked the revision.
 */
export async function writeDraft(
  tx: Transaction,
  values: {
    tenantId: string;
    projectId: string;
    document: unknown;
    revision: number;
    savedAt: Date;
    savedBy: string;
  },
): Promise<DraftRow> {
  const { tenantId, projectId, ...change } = values;
  const [row] = await tx
    .insert(configDraft)
    .values(values)
    .onConflictDoUpdate({ target: configDraft.projectId, set: change })
    .returning(draftColumns);
  if (!row) throw new Error("config_draft upsert returned no row");
  return row;
}
