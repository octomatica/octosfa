// Assortment «list × outlet → SKU» of `matrix` lists (RFC-2 «Ассортиментная матрица», ADR-0030
// п. 5–6): for every active outlet of the project, the active SKU of every rule that matches it. A
// rule matches a concrete outlet (`outlet_id`) or every outlet whose fields contain `outlet_match`:
// the standard fields `city`, `region`, `chain`, `channel` with a value and the extra attributes,
// compared as exact strings (ADR-0024, ADR-0026 п. 1). Computed in SQL: a pilot project has up to
// 3000 outlets and hundreds of SKU per list, too many pairs to carry through the API process.
import { type SQL, sql, type Transaction } from "@sfa/db";

/** The project the assortment is computed in; RLS of the transaction hides other projects. */
export interface AssortmentScope {
  tenantId: string;
  projectId: string;
}

export interface AssortmentChange {
  /** Pairs «outlet → SKU» that entered the assortment (inserted or active again). */
  added: number;
  /** Pairs that left it: deactivated, so devices learn about it through `change_seq` (RFC-1). */
  removed: number;
}

/**
 * Brings the stored assortment to what the rules give now: new pairs are inserted, deactivated ones
 * are switched on again, pairs no rule gives any more are deactivated. Rows that stay as they are
 * are not written, so their `change_seq` does not move. `listId` — one list; otherwise every
 * `matrix` list of the project; an inactive list, SKU or outlet gives nothing. The caller holds
 * the `change_seq` lock of the project (ADR-0019 п. 1).
 *
 * One statement: the wanted pairs are computed once, and the three writes touch different rows
 * (absent, inactive, active ones) of the same snapshot. Rules by attributes are matched against
 * outlets once per distinct `outlet_match` (a matrix «chain × format» has a few dozen of them, but
 * thousands of rules).
 */
export async function recomputeAssortment(
  tx: Transaction,
  scope: AssortmentScope,
  listId?: string,
): Promise<AssortmentChange> {
  // Hash joins whatever the statistics say: right after an import the planner still counts the
  // old (often empty) tables and picks nested loops over hundreds of thousands of pairs.
  const before = await tx.execute<{ previous: string }>(
    sql`SELECT current_setting('enable_nestloop') AS previous,
      set_config('enable_nestloop', 'off', true)`,
  );
  const result = await tx.execute<{ added: number; removed: number }>(recomputeSql(scope, listId));
  const previous = before.rows[0]?.previous ?? "on";
  await tx.execute(sql`SELECT set_config('enable_nestloop', ${previous}, true)`);
  const [row] = result.rows;
  return { added: row?.added ?? 0, removed: row?.removed ?? 0 };
}

/** The statement of {@link recomputeAssortment}. */
function recomputeSql(scope: AssortmentScope, listId: string | undefined): SQL {
  const onlyList = (column: SQL) => (listId === undefined ? sql`` : sql`AND ${column} = ${listId}`);
  return sql`
    WITH fields AS (
      SELECT o.id,
             o.attributes || jsonb_strip_nulls(jsonb_build_object(
               'city', o.city, 'region', o.region, 'chain', o.chain, 'channel', o.channel)) AS f
      FROM outlet o
      WHERE o.active
    ),
    rules AS (
      SELECT r.list_id, r.outlet_id, r.outlet_match, r.product_id
      FROM product_list_rule r
      JOIN product_list l ON l.id = r.list_id AND l.kind = 'matrix' AND l.active
      JOIN product p ON p.id = r.product_id AND p.active
      WHERE true ${onlyList(sql`r.list_id`)}
    ),
    matched AS (
      SELECT m.outlet_match, f.id AS outlet_id
      FROM (SELECT DISTINCT outlet_match FROM rules WHERE outlet_id IS NULL) m
      JOIN fields f ON f.f @> m.outlet_match
    ),
    wanted AS (
      SELECT r.list_id, f.id AS outlet_id, r.product_id
      FROM rules r JOIN fields f ON f.id = r.outlet_id
      UNION
      SELECT r.list_id, m.outlet_id, r.product_id
      FROM rules r JOIN matched m ON r.outlet_id IS NULL AND m.outlet_match = r.outlet_match
    ),
    stored AS (
      SELECT a.id, a.list_id, a.outlet_id, a.product_id, a.active
      FROM outlet_assortment a
      WHERE true ${onlyList(sql`a.list_id`)}
    ),
    inserted AS (
      INSERT INTO outlet_assortment (tenant_id, project_id, list_id, outlet_id, product_id)
      SELECT ${scope.tenantId}, ${scope.projectId}, w.list_id, w.outlet_id, w.product_id
      FROM wanted w
      LEFT JOIN stored s
        ON s.list_id = w.list_id AND s.outlet_id = w.outlet_id AND s.product_id = w.product_id
      WHERE s.id IS NULL
      RETURNING 1
    ),
    activated AS (
      UPDATE outlet_assortment a SET active = true, updated_at = now()
      FROM stored s JOIN wanted w
        ON s.list_id = w.list_id AND s.outlet_id = w.outlet_id AND s.product_id = w.product_id
      WHERE a.id = s.id AND NOT s.active
      RETURNING 1
    ),
    deactivated AS (
      UPDATE outlet_assortment a SET active = false, updated_at = now()
      FROM stored s LEFT JOIN wanted w
        ON s.list_id = w.list_id AND s.outlet_id = w.outlet_id AND s.product_id = w.product_id
      WHERE a.id = s.id AND s.active AND w.list_id IS NULL
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM inserted)::int + (SELECT count(*) FROM activated)::int AS added,
           (SELECT count(*) FROM deactivated)::int AS removed`;
}
