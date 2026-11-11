// Import of a directory file of field orders (task O.4, RFC-7 «Справочники: загрузка», ADR-0130):
// codes of the parsed rows are resolved against the project and the rows are written in one
// transaction after `lockChangeSeq`. A row with an error is skipped, the other rows are written.
// Prices and stock are full by their price list or warehouse; the other directories are a partial
// upsert by key, deactivated by the column `active`.
import { lockChangeSeq, sql, type Transaction } from "@sfa/db";
import { messages } from "../../i18n/index.ts";
import type { OrderCatalog } from "../catalog/index.ts";
import type {
  CellValue,
  OrderDirectory,
  OrderRowError,
  OrderRowErrorCode,
  ParsedFile,
  ParsedRow,
} from "./rows.ts";
import { deactivateMissing, idsByCode, upsertSparse, type Value } from "./writes.ts";

export interface ImportSummary {
  created: number;
  updated: number;
  /** Rows matching the stored row exactly: not written. */
  unchanged: number;
  /** Prices or stock missing from a full import of their price list or warehouse. */
  deactivated: number;
  errors: OrderRowError[];
}

export interface ProjectContext {
  tenantId: string;
  projectId: string;
}

type Written = { id: string; inserted: boolean }[];

const str = (row: ParsedRow, column: string) => row.values[column] as string;
const opt = (row: ParsedRow, column: string): CellValue | null | undefined => row.values[column];

/** Collects the errors of rows and the rows that passed. */
class Resolver {
  readonly errors: OrderRowError[] = [];

  fail(row: ParsedRow, column: string, code: OrderRowErrorCode, message: string): void {
    this.errors.push({ row: row.row, column, code, message });
  }
}

const summary = (written: Written, rows: number, deactivated = 0) => {
  const created = written.filter((w) => w.inserted).length;
  const updated = new Set(written.filter((w) => !w.inserted).map((w) => w.id)).size;
  return { created, updated, unchanged: rows - created - updated, deactivated };
};

/** Header of a column as the file spells it. */
type HeaderOf = (column: string) => string;

export async function importDirectory(
  tx: Transaction,
  ctx: ProjectContext,
  catalog: OrderCatalog,
  directory: OrderDirectory,
  parsed: ParsedFile,
  header: HeaderOf,
): Promise<ImportSummary> {
  await lockChangeSeq(tx, ctx.projectId);
  const r = new Resolver();
  const result = await IMPORTERS[directory]({ tx, ctx, catalog, parsed, r, header });
  const errors = [...parsed.errors, ...r.errors].sort((a, b) => a.row - b.row);
  return { ...result, errors };
}

interface Run {
  tx: Transaction;
  ctx: ProjectContext;
  catalog: OrderCatalog;
  parsed: ParsedFile;
  r: Resolver;
  header: HeaderOf;
}

type Importer = (run: Run) => Promise<Omit<ImportSummary, "errors">>;

const base = (ctx: ProjectContext) => ({ tenant_id: ctx.tenantId, project_id: ctx.projectId });

/** `active` of a row: absent — keep the stored value (true in a new row). */
const active = (row: ParsedRow) => opt(row, "active") as boolean | undefined;

/** Codes of `column` among rows, empty cells left out. */
const codes = (rows: readonly ParsedRow[], column: string) =>
  rows.map((row) => opt(row, column)).filter((v): v is string => typeof v === "string");

/** An entity with code, name and `active`: price lists, warehouses, counterparties. */
const simpleEntity =
  (table: string): Importer =>
  async ({ tx, ctx, parsed }) => {
    const written = await upsertSparse(
      tx,
      { table, conflict: ["project_id", "external_code"] },
      parsed.rows.map((row) => ({
        ...base(ctx),
        external_code: str(row, "external_code"),
        name: str(row, "name"),
        active: active(row),
      })),
    );
    return summary(written, parsed.rows.length);
  };

/**
 * Groups (ADR-0130 п. 5): the parent is another group of the project or of the file; a row that
 * would close a cycle is an error and its group keeps its stored parent.
 */
const productGroups: Importer = async ({ tx, ctx, parsed, r, header }) => {
  const m = messages();
  const stored = await tx.execute<{
    id: string;
    external_code: string;
    parent_code: string | null;
  }>(
    sql`SELECT g.id, g.external_code, p.external_code AS parent_code
        FROM product_group g LEFT JOIN product_group p ON p.id = g.parent_id`,
  );
  const storedParent = new Map(stored.rows.map((g) => [g.external_code, g.parent_code]));
  let accepted = [...parsed.rows];
  const withParent = parsed.present.has("parent_code");

  // Unknown parents and cycles, until no row is refused: a refused new group cannot be a parent.
  for (;;) {
    const known = new Set([
      ...storedParent.keys(),
      ...accepted.map((g) => str(g, "external_code")),
    ]);
    const unknown = accepted.filter((g) => {
      const parent = opt(g, "parent_code");
      return typeof parent === "string" && !known.has(parent);
    });
    for (const g of unknown)
      r.fail(g, header("parent_code"), "unknown_group", m.orders.unknownGroup);
    accepted = accepted.filter((g) => !unknown.includes(g));

    const parentOf = new Map(storedParent);
    if (withParent) {
      for (const g of accepted)
        parentOf.set(str(g, "external_code"), (opt(g, "parent_code") as string | null) ?? null);
    }
    const inCycle = new Set<string>();
    for (const start of parentOf.keys()) {
      const seen = new Set<string>();
      let node: string | null | undefined = start;
      while (node != null && !seen.has(node)) {
        seen.add(node);
        node = parentOf.get(node);
      }
      if (node === start) for (const n of seen) inCycle.add(n);
    }
    // The stored tree has no cycle, so every cycle has an edge the file changes: only those rows
    // are refused, a row repeating its stored parent keeps its other values.
    const cyclic = accepted.filter((g) => {
      const code = str(g, "external_code");
      const parent = opt(g, "parent_code");
      if (!inCycle.has(code) || parent === undefined) return false;
      return !storedParent.has(code) || storedParent.get(code) !== parent;
    });
    for (const g of cyclic) r.fail(g, header("parent_code"), "group_cycle", m.orders.groupCycle);
    accepted = accepted.filter((g) => !cyclic.includes(g));
    if (unknown.length === 0 && cyclic.length === 0) break;
  }

  const written = await upsertSparse(
    tx,
    { table: "product_group", conflict: ["project_id", "external_code"] },
    accepted.map((g) => ({
      ...base(ctx),
      external_code: str(g, "external_code"),
      name: str(g, "name"),
      sort_index: opt(g, "sort_index") as number | null | undefined,
      active: active(g),
    })),
  );
  if (withParent && accepted.length > 0) {
    const ids = await idsByCode(tx, "product_group", [
      ...accepted.map((g) => str(g, "external_code")),
      ...codes(accepted, "parent_code"),
    ]);
    const pairs = accepted.map((g) => {
      const parent = opt(g, "parent_code") as string | null;
      return { id: ids.get(str(g, "external_code")) ?? "", parent: parent && ids.get(parent) };
    });
    const moved = await tx.execute<{ id: string }>(
      sql`UPDATE product_group g SET parent_id = k.parent_id, updated_at = now()
          FROM unnest(${sql.param(pairs.map((p) => p.id))}::uuid[], ${sql.param(
            pairs.map((p) => p.parent ?? null),
          )}::uuid[]) AS k(id, parent_id)
          WHERE g.id = k.id AND g.parent_id IS DISTINCT FROM k.parent_id
          RETURNING g.id`,
    );
    const created = new Set(written.filter((w) => w.inserted).map((w) => w.id));
    for (const { id } of moved.rows) if (!created.has(id)) written.push({ id, inserted: false });
  }
  return summary(written, accepted.length);
};

/** Resolves codes of `column` in the rows through `lookup`; a row with an unknown one fails. */
async function resolve(
  run: Run,
  rows: readonly ParsedRow[],
  column: string,
  lookup: (codes: string[]) => Promise<Map<string, string>>,
  code: OrderRowErrorCode,
  message: string,
): Promise<{ ids: Map<string, string>; rows: ParsedRow[] }> {
  const ids = await lookup(codes(rows, column));
  const ok: ParsedRow[] = [];
  for (const row of rows) {
    const value = opt(row, column);
    if (typeof value === "string" && !ids.has(value))
      run.r.fail(row, run.header(column), code, message);
    else ok.push(row);
  }
  return { ids, rows: ok };
}

const lookups = (run: Run) => {
  const m = messages();
  const own = (table: string) => (c: string[]) => idsByCode(run.tx, table, c);
  const refs = async (read: Promise<Map<string, { id: string }>>) =>
    new Map([...(await read)].map(([k, v]) => [k, v.id]));
  return {
    product: [
      (c: string[]) => refs(run.catalog.productsByCode(run.tx, c)),
      "unknown_product",
      m.orders.unknownProduct,
    ],
    outlet: [
      (c: string[]) => refs(run.catalog.outletsByCode(run.tx, c)),
      "unknown_outlet",
      m.orders.unknownOutlet,
    ],
    group: [own("product_group"), "unknown_group", m.orders.unknownGroup],
    priceList: [own("price_list"), "unknown_price_list", m.orders.unknownPriceList],
    warehouse: [own("warehouse"), "unknown_warehouse", m.orders.unknownWarehouse],
    counterparty: [own("counterparty"), "unknown_counterparty", m.orders.unknownCounterparty],
    contract: [own("contract"), "unknown_contract", m.orders.unknownContract],
    promo: [own("promo"), "unknown_promo", m.orders.unknownPromo],
  } as const satisfies Record<
    string,
    readonly [(c: string[]) => Promise<Map<string, string>>, OrderRowErrorCode, string]
  >;
};

type Ref = keyof ReturnType<typeof lookups>;

/** Resolves every `[column, ref]` in turn; the rows that pass all and the ids by column. */
async function resolveAll(
  run: Run,
  rows: readonly ParsedRow[],
  columns: readonly (readonly [string, Ref])[],
): Promise<{ rows: ParsedRow[]; id: (row: ParsedRow, column: string) => string | null }> {
  const all = lookups(run);
  const ids = new Map<string, Map<string, string>>();
  let current = [...rows];
  for (const [column, ref] of columns) {
    const [lookup, code, message] = all[ref];
    const found = await resolve(run, current, column, lookup, code, message);
    ids.set(column, found.ids);
    current = found.rows;
  }
  return {
    rows: current,
    id: (row, column) => {
      const value = opt(row, column);
      return typeof value === "string" ? (ids.get(column)?.get(value) ?? null) : null;
    },
  };
}

/** A link «entity × entity» with `active`: group members, promo outlets. */
const link =
  (
    table: string,
    left: readonly [string, Ref, string],
    right: readonly [string, Ref, string],
  ): Importer =>
  async (run) => {
    const { rows, id } = await resolveAll(run, run.parsed.rows, [
      [left[0], left[1]],
      [right[0], right[1]],
    ]);
    const written = await upsertSparse(
      run.tx,
      { table, conflict: [left[2], right[2]] },
      rows.map((row) => ({
        ...base(run.ctx),
        [left[2]]: id(row, left[0]),
        [right[2]]: id(row, right[0]),
        active: active(row),
      })),
    );
    return summary(written, rows.length);
  };

/**
 * Prices or stock: full by owner (ADR-0130 п. 4). The pairs of the file stay active, the other
 * active pairs of every owner named in the file are deactivated, except a pair of a row with an
 * error: its value in the file is unknown, so the stored one is kept.
 */
const fullByOwner =
  (
    table: "product_price" | "stock",
    ownerColumn: string,
    ownerRef: Ref,
    ownerField: string,
    valueColumn: string,
  ): Importer =>
  async (run) => {
    const { tx, ctx, parsed } = run;
    const failedBefore = run.r.errors.length;
    const { rows, id } = await resolveAll(run, parsed.rows, [
      [ownerColumn, ownerRef],
      ["product_code", "product"],
    ]);
    const refused = new Set(run.r.errors.slice(failedBefore).map((e) => e.row));
    const held = [...parsed.failed, ...parsed.rows.filter((row) => refused.has(row.row))];
    const owners = new Set(rows.map((row) => id(row, ownerColumn) ?? ""));
    const written = await upsertSparse(
      tx,
      { table, conflict: [ownerField, "product_id"] },
      rows.map((row) => ({
        ...base(ctx),
        [ownerField]: id(row, ownerColumn),
        product_id: id(row, "product_code"),
        [valueColumn]: opt(row, valueColumn) as Value,
        active: true,
      })),
    );
    // Held rows name their pair by code; a code unknown to the project names nothing to keep.
    const heldIds = await resolveQuietly(run, held, ownerColumn, ownerRef);
    // An owner only in rows with errors is not imported in full: one typo must not empty its
    // whole price list or warehouse.
    const kept = [
      ...rows.map((row) => ({
        owner: id(row, ownerColumn) ?? "",
        productId: id(row, "product_code") ?? "",
      })),
      ...held
        .map((row) => ({
          owner: heldIds.id(row, ownerColumn),
          productId: heldIds.id(row, "product_code"),
        }))
        .filter((k): k is { owner: string; productId: string } => !!k.owner && !!k.productId),
    ];
    const deactivated = await deactivateMissing(
      tx,
      { table, owner: ownerField },
      [...owners],
      kept,
    );
    return summary(written, rows.length, deactivated);
  };

/** Ids of the owner and SKU codes of rows that already failed, without new errors. */
async function resolveQuietly(
  run: Run,
  rows: readonly ParsedRow[],
  ownerColumn: string,
  ownerRef: Ref,
) {
  const quiet: Run = { ...run, r: new Resolver() };
  const all = lookups(quiet);
  const owners = await all[ownerRef][0](codes(rows, ownerColumn));
  const products = await all.product[0](codes(rows, "product_code"));
  return {
    id: (row: ParsedRow, column: string) => {
      const value = opt(row, column);
      if (typeof value !== "string") return null;
      return (column === ownerColumn ? owners : products).get(value) ?? null;
    },
  };
}

/** Contracts (ADR-0128 п. 1): one outlet each; the outlet of a stored contract never changes. */
const contracts: Importer = async (run) => {
  const { tx, ctx, parsed } = run;
  const { rows, id } = await resolveAll(run, parsed.rows, [
    ["outlet_code", "outlet"],
    ["counterparty_code", "counterparty"],
    ["price_list_code", "priceList"],
    ["warehouse_code", "warehouse"],
  ]);
  const stored = await tx.execute<{ external_code: string; outlet_id: string }>(
    sql`SELECT external_code, outlet_id FROM contract
        WHERE external_code = ANY(${sql.param(rows.map((row) => str(row, "external_code")))}::text[])`,
  );
  const outletOf = new Map(stored.rows.map((c) => [c.external_code, c.outlet_id]));
  const accepted = rows.filter((row) => {
    const before = outletOf.get(str(row, "external_code"));
    if (before === undefined || before === id(row, "outlet_code")) return true;
    run.r.fail(row, run.header("outlet_code"), "outlet_changed", messages().orders.outletChanged);
    return false;
  });
  const written = await upsertSparse(
    tx,
    { table: "contract", conflict: ["project_id", "external_code"] },
    accepted.map((row) => ({
      ...base(ctx),
      external_code: str(row, "external_code"),
      name: str(row, "name"),
      outlet_id: id(row, "outlet_code"),
      counterparty_id: id(row, "counterparty_code"),
      price_list_id: id(row, "price_list_code"),
      warehouse_id: parsed.present.has("warehouse_code") ? id(row, "warehouse_code") : undefined,
      active: active(row),
    })),
  );
  return summary(written, accepted.length);
};

/** Individual prices of a contract: a SKU or a group → price list, one rule per pair. */
const contractPriceRules: Importer = async (run) => {
  const { tx, ctx, parsed } = run;
  const { rows, id } = await resolveAll(run, parsed.rows, [
    ["contract_code", "contract"],
    ["product_code", "product"],
    ["group_code", "group"],
    ["price_list_code", "priceList"],
  ]);
  const values = (row: ParsedRow) => ({
    ...base(ctx),
    contract_id: id(row, "contract_code"),
    price_list_id: id(row, "price_list_code"),
    active: active(row),
  });
  const bySku = rows.filter((row) => typeof opt(row, "product_code") === "string");
  const byGroup = rows.filter((row) => typeof opt(row, "group_code") === "string");
  const written = [
    ...(await upsertSparse(
      tx,
      {
        table: "contract_price_rule",
        conflict: ["contract_id", "product_id"],
        conflictWhere: sql`product_id IS NOT NULL`,
      },
      bySku.map((row) => ({ ...values(row), product_id: id(row, "product_code") })),
    )),
    ...(await upsertSparse(
      tx,
      {
        table: "contract_price_rule",
        conflict: ["contract_id", "group_id"],
        conflictWhere: sql`group_id IS NOT NULL`,
      },
      byGroup.map((row) => ({ ...values(row), group_id: id(row, "group_code") })),
    )),
  ];
  return summary(written, rows.length);
};

const promos: Importer = async ({ tx, ctx, parsed }) => {
  const written = await upsertSparse(
    tx,
    { table: "promo", conflict: ["project_id", "external_code"] },
    parsed.rows.map((row) => ({
      ...base(ctx),
      external_code: str(row, "external_code"),
      name: str(row, "name"),
      starts_on: str(row, "starts_on"),
      ends_on: str(row, "ends_on"),
      active: active(row),
    })),
  );
  return summary(written, parsed.rows.length);
};

const closedDays: Importer = async (run) => {
  const { rows, id } = await resolveAll(run, run.parsed.rows, [["outlet_code", "outlet"]]);
  const written = await upsertSparse(
    run.tx,
    { table: "outlet_closed_day", conflict: ["outlet_id", "day"] },
    rows.map((row) => ({
      ...base(run.ctx),
      outlet_id: id(row, "outlet_code"),
      day: str(row, "date"),
      active: active(row),
    })),
  );
  return summary(written, rows.length);
};

const IMPORTERS: Record<OrderDirectory, Importer> = {
  "product-groups": productGroups,
  "product-group-members": link(
    "product_group_member",
    ["group_code", "group", "group_id"],
    ["product_code", "product", "product_id"],
  ),
  "price-lists": simpleEntity("price_list"),
  prices: fullByOwner("product_price", "price_list_code", "priceList", "price_list_id", "price"),
  warehouses: simpleEntity("warehouse"),
  stock: fullByOwner("stock", "warehouse_code", "warehouse", "warehouse_id", "quantity"),
  counterparties: simpleEntity("counterparty"),
  contracts,
  "contract-price-rules": contractPriceRules,
  promos,
  "promo-outlets": link(
    "promo_outlet",
    ["promo_code", "promo", "promo_id"],
    ["outlet_code", "outlet", "outlet_id"],
  ),
  "closed-days": closedDays,
};
