// Writes of the directory imports (task O.4, ADR-0130 п. 3–4), inside the import transaction with
// the project context, after `lockChangeSeq`. Table and column names are constants of this module,
// values are always parameters. A row that matches the stored one is not written at all: every
// write moves its `change_seq` and sends it to the devices again (RFC-1).
import { type SQL, sql, type Transaction } from "@sfa/db";

/** Rows of one statement: well inside the 65 535 parameters of a query. */
const CHUNK = 1000;

export type Value = string | number | boolean | null;

export interface UpsertTarget {
  table: string;
  /** Columns of the unique key, in the order of the constraint. */
  conflict: readonly string[];
  /** Predicate of a partial unique index the key is. */
  conflictWhere?: SQL;
}

const ident = (name: string): SQL => sql`${sql.identifier(name)}`;
const list = (items: SQL[]) => sql.join(items, sql`, `);

/**
 * Inserts the rows or updates the stored row with the same key where a value differs. Every row
 * has the same columns: the key, `tenant_id` and `project_id`, and the values to write. Resolves
 * with the ids of the rows written and whether each was inserted.
 */
export async function upsert(
  tx: Transaction,
  target: UpsertTarget,
  rows: readonly Record<string, Value>[],
): Promise<{ id: string; inserted: boolean }[]> {
  const [first] = rows;
  if (!first) return [];
  const columns = Object.keys(first);
  const updated = columns.filter(
    (c) => c !== "tenant_id" && c !== "project_id" && !target.conflict.includes(c),
  );
  const table = ident(target.table);
  const written: { id: string; inserted: boolean }[] = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const values = rows
      .slice(i, i + CHUNK)
      .map((row) => sql`(${list(columns.map((c) => sql`${row[c] ?? null}`))})`);
    const onConflict = sql`ON CONFLICT (${list(target.conflict.map(ident))})${
      target.conflictWhere ? sql` WHERE ${target.conflictWhere}` : sql``
    }`;
    const action =
      updated.length === 0
        ? sql`DO NOTHING`
        : sql`DO UPDATE SET ${list([
            ...updated.map((c) => sql`${ident(c)} = EXCLUDED.${ident(c)}`),
            sql`updated_at = now()`,
          ])} WHERE (${list(updated.map((c) => sql`${table}.${ident(c)}`))}) IS DISTINCT FROM (${list(
            updated.map((c) => sql`EXCLUDED.${ident(c)}`),
          )})`;
    const result = await tx.execute<{ id: string; inserted: boolean }>(
      sql`INSERT INTO ${table} (${list(columns.map(ident))}) VALUES ${list(values)}
          ${onConflict} ${action}
          RETURNING id, (xmax = 0) AS inserted`,
    );
    written.push(...result.rows);
  }
  return written;
}

/**
 * Upserts rows that may leave some columns out: a column missing from a row keeps the stored value
 * and takes the default of the table in a new row. Rows go by the set of their columns.
 */
export async function upsertSparse(
  tx: Transaction,
  target: UpsertTarget,
  rows: readonly Record<string, Value | undefined>[],
): Promise<{ id: string; inserted: boolean }[]> {
  const groups = new Map<string, Record<string, Value>[]>();
  for (const row of rows) {
    const dense = Object.fromEntries(
      Object.entries(row).filter((e): e is [string, Value] => e[1] !== undefined),
    );
    const key = Object.keys(dense).sort().join(",");
    groups.set(key, [...(groups.get(key) ?? []), dense]);
  }
  const written: { id: string; inserted: boolean }[] = [];
  for (const group of groups.values()) written.push(...(await upsert(tx, target, group)));
  return written;
}

/** Ids of the rows of a directory with `external_code` among `codes`, by code. */
export async function idsByCode(
  tx: Transaction,
  table: string,
  codes: readonly string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(codes)];
  if (unique.length === 0) return new Map();
  const result = await tx.execute<{ id: string; external_code: string }>(
    sql`SELECT id, external_code FROM ${ident(table)} WHERE external_code = ANY(${sql.param(unique)}::text[])`,
  );
  return new Map(result.rows.map((r) => [r.external_code, r.id]));
}

/**
 * Full import of values by their owner (ADR-0130 п. 4, spec R-DATA-5): the active rows of the
 * owners among `owners` whose pair «owner × SKU» is not among `kept` are deactivated. Resolves
 * with the number of rows deactivated.
 */
export async function deactivateMissing(
  tx: Transaction,
  target: { table: string; owner: string },
  owners: readonly string[],
  kept: readonly { owner: string; productId: string }[],
): Promise<number> {
  if (owners.length === 0) return 0;
  const table = ident(target.table);
  const owner = ident(target.owner);
  const result = await tx.execute<{ id: string }>(
    sql`UPDATE ${table} SET active = false, updated_at = now()
        WHERE active AND ${owner} = ANY(${sql.param([...new Set(owners)])}::uuid[])
          AND NOT EXISTS (
            SELECT 1 FROM unnest(${sql.param(kept.map((k) => k.owner))}::uuid[], ${sql.param(
              kept.map((k) => k.productId),
            )}::uuid[]) AS k(owner_id, product_id)
            WHERE k.owner_id = ${table}.${owner} AND k.product_id = ${table}.product_id
          )
        RETURNING id`,
  );
  return result.rows.length;
}
