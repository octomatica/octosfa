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

/**
 * Keys of the SKU lists the current published version of the project refers to by
 * `repeat.product_list` (ADR-0031 п. 1), sorted and without repeats; nothing published — none.
 * Throws if the project is not visible in the transaction's context (a bug of the caller).
 */
export async function currentProductLists(tx: Transaction, projectId: string): Promise<string[]> {
  const id = await currentConfigVersion.get(tx, projectId);
  if (id === undefined) throw new Error(`project ${projectId} not visible in its context`);
  if (id === null) return [];
  const [row] = await tx
    .select({ document: configVersion.document })
    .from(configVersion)
    .where(eq(configVersion.id, id));
  if (!row) throw new Error(`current config version of project ${projectId} not visible`);
  return productListKeys(row.document);
}

/**
 * Keys of the templates of the current published version of the project, sorted; `null` — nothing
 * is published. A plan rule may name only one of them (ADR-0039 п. 3).
 * Throws if the project is not visible in the transaction's context (a bug of the caller).
 */
export async function currentTemplateKeys(
  tx: Transaction,
  projectId: string,
): Promise<string[] | null> {
  const id = await currentConfigVersion.get(tx, projectId);
  if (id === undefined) throw new Error(`project ${projectId} not visible in its context`);
  if (id === null) return null;
  const [row] = await tx
    .select({ document: configVersion.document })
    .from(configVersion)
    .where(eq(configVersion.id, id));
  if (!row) throw new Error(`current config version of project ${projectId} not visible`);
  return templateKeys(row.document);
}

/** Keys of the templates of a published document, sorted; anything off the schema is skipped. */
export function templateKeys(document: unknown): string[] {
  const templates = (document as { templates?: unknown } | null)?.templates;
  const keys = new Set<string>();
  for (const template of Array.isArray(templates) ? templates : []) {
    const key = (template as { key?: unknown } | null)?.key;
    if (typeof key === "string") keys.add(key);
  }
  return [...keys].sort();
}

/**
 * Keys of `repeat.product_list` of every block of every template, sorted and without repeats. The
 * document passed the publication checks; anything off the schema is skipped, not an error.
 */
export function productListKeys(document: unknown): string[] {
  const keys = new Set<string>();
  const templates = (document as { templates?: unknown } | null)?.templates;
  for (const template of Array.isArray(templates) ? templates : []) {
    const blocks = (template as { blocks?: unknown } | null)?.blocks;
    for (const block of Array.isArray(blocks) ? blocks : []) {
      const repeat = (block as { repeat?: { mode?: unknown; product_list?: unknown } } | null)
        ?.repeat;
      if (repeat?.mode === "per_product" && typeof repeat.product_list === "string") {
        keys.add(repeat.product_list);
      }
    }
  }
  return [...keys].sort();
}

/**
 * ISO 4217 code of the currency of the current published version (RFC-2 `currency`); `null` —
 * nothing is published. An accepted order keeps it (ADR-0128 п. 3). The document passed the schema
 * at publication, so the field is read as is. Throws if the project is not visible in the context.
 */
export async function currentCurrency(tx: Transaction, projectId: string): Promise<string | null> {
  const id = await currentConfigVersion.get(tx, projectId);
  if (id === undefined) throw new Error(`project ${projectId} not visible in its context`);
  if (id === null) return null;
  const [row] = await tx
    .select({ document: configVersion.document })
    .from(configVersion)
    .where(eq(configVersion.id, id));
  if (!row) throw new Error(`current config version of project ${projectId} not visible`);
  const currency = (row.document as { currency?: unknown } | null)?.currency;
  return typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? currency : null;
}
