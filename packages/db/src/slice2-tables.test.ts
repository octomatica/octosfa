// Tables of slice 2 (task 2.4): S2-D1 `change_seq` of SKU, lists, list items and the assortment
// under the project lock; keys that keep rows inside their project; checks of SKU attributes,
// matrix rules and the draft. Isolation and grants are covered table by table in isolation.test.ts
// and platform.test.ts.
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import {
  A,
  A_ROWS,
  A2,
  A2_OUTLET,
  B,
  migratedDatabase,
  ownerQuery,
  rejectionCode,
} from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import { lockChangeSeq } from "./change-seq.ts";
import type { SessionContext } from "./context.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
afterAll(() => app.close());

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: A.user };

/** Rows of project A in gate/seed.sql. */
const ROWS = {
  product: "0a000000-0000-4000-8000-000000000041",
  staticList: "0a000000-0000-4000-8000-000000000043",
  matrixList: "0a000000-0000-4000-8000-000000000048",
  item: "0a000000-0000-4000-8000-000000000044",
  assortment: "0a000000-0000-4000-8000-000000000046",
  draft: "0a000000-0000-4000-8000-000000000047",
};
const A2_PRODUCT = "0a000000-0000-4000-8000-000000000051";
const A2_LIST = "0a000000-0000-4000-8000-000000000053";

let code = 0;
const nextCode = () => {
  code += 1;
  return `T-${code}`;
};

/** Inserts a row of project A under sfa_app and returns its id and change_seq. */
async function insertA(statement: ReturnType<typeof sql>) {
  const rows = await app.withContext(ctxA, (tx) =>
    tx.execute<{ id: string; change_seq: string }>(statement),
  );
  const row = rows.rows[0];
  if (!row) throw new Error("no row");
  return { id: row.id, seq: Number(row.change_seq) };
}
const newProduct = () =>
  insertA(sql`INSERT INTO product (tenant_id, project_id, external_code, name)
    VALUES (${A.tenant}, ${A.project}, ${nextCode()}, 'Test SKU') RETURNING id, change_seq`);
const newList = (kind: "static" | "matrix" = "static") =>
  insertA(sql`INSERT INTO product_list (tenant_id, project_id, key, name, kind)
    VALUES (${A.tenant}, ${A.project}, ${nextCode()}, 'Test list', ${kind}) RETURNING id, change_seq`);

const SYNCED = ["product", "product_list", "product_list_item", "outlet_assortment"] as const;
type Synced = (typeof SYNCED)[number];
/**
 * Order directories (task O.2, ADR-0128 п. 2). Accepted orders have their own trigger function
 * (orders-tables.test.ts); lines go with their order.
 */
const ORDER_SYNCED = [
  "contract",
  "contract_price_rule",
  "counterparty",
  "outlet_closed_day",
  "price_list",
  "product_group",
  "product_group_member",
  "product_price",
  "promo",
  "promo_outlet",
  "stock",
  "warehouse",
];
const seqOf = async (table: Synced, id: string) =>
  Number(
    (await q<{ s: string }>(`SELECT change_seq AS s FROM ${table} WHERE id = $1`, [id]))[0]?.s,
  );

describe("S2-D1: change_seq of the synchronisable tables", () => {
  test("SKU, lists, list items and the assortment carry change_seq with the trigger", async () => {
    const rows = await q<{ table: string }>(
      `SELECT c.relname AS table FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        WHERE NOT t.tgisinternal AND t.tgfoid = 'sfa_set_change_seq'::regproc ORDER BY 1`,
    );
    expect(rows.map((r) => r.table)).toEqual(
      // visit_plan: slice 3 (slice3-tables.test.ts); visit_task: slice 4 (slice4-tables.test.ts);
      // rpt.last_price: task 5.12 (slice5-tables.test.ts); orders: task O.2 (orders-tables.test.ts).
      [
        "assignment",
        "last_price",
        "outlet",
        "visit_plan",
        "visit_task",
        ...ORDER_SYNCED,
        ...SYNCED,
      ].sort((x, y) => x.localeCompare(y)),
    );
  });

  test("every insert takes the next value of the shared sequence", async () => {
    const product = await newProduct();
    const list = await newList();
    const item =
      await insertA(sql`INSERT INTO product_list_item (tenant_id, project_id, list_id, product_id)
      VALUES (${A.tenant}, ${A.project}, ${list.id}, ${product.id}) RETURNING id, change_seq`);
    const assortment = await insertA(sql`INSERT INTO outlet_assortment
        (tenant_id, project_id, list_id, outlet_id, product_id)
      VALUES (${A.tenant}, ${A.project}, ${list.id}, ${A_ROWS.outlet}, ${product.id})
      RETURNING id, change_seq`);
    expect(list.seq).toBeGreaterThan(product.seq);
    expect(item.seq).toBeGreaterThan(list.seq);
    expect(assortment.seq).toBeGreaterThan(item.seq);
  });

  test.each([
    ["product", ROWS.product, sql`brand = 'Brand Z'`],
    ["product_list", ROWS.staticList, sql`name = 'Core renamed'`],
    ["product_list_item", ROWS.item, sql`active = false`],
    ["outlet_assortment", ROWS.assortment, sql`active = false`],
  ] as const)(
    "%s: a changing update grows it, an unchanged one keeps it",
    async (table, id, set) => {
      const before = await seqOf(table, id);
      const name = sql.identifier(table);
      await app.withContext(ctxA, (tx) =>
        tx.execute(sql`UPDATE ${name} SET ${set}, updated_at = now() WHERE id = ${id}`),
      );
      const after = await seqOf(table, id);
      expect(after).toBeGreaterThan(before);
      await app.withContext(ctxA, (tx) =>
        tx.execute(
          sql`UPDATE ${name} SET ${set}, updated_at = now(), change_seq = 1 WHERE id = ${id}`,
        ),
      );
      expect(await seqOf(table, id)).toBe(after);
    },
  );

  test("writes wait for the change_seq lock of their project only", async () => {
    const pool = createAppDatabase({ connectionString: db.appUrl, max: 3 });
    try {
      let release = () => {};
      const held = new Promise<void>((r) => {
        release = r;
      });
      let locked = () => {};
      const isLocked = new Promise<void>((r) => {
        locked = r;
      });
      const writer = pool.withContext(ctxA, async (tx) => {
        await lockChangeSeq(tx, A.project);
        locked();
        await held;
      });
      await isLocked;
      const settled = async (p: Promise<unknown>, ms: number) =>
        Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);
      const sameProject = pool.withContext(ctxA, (tx) =>
        tx.execute(
          sql`UPDATE outlet_assortment SET active = NOT active WHERE id = ${ROWS.assortment}`,
        ),
      );
      expect(await settled(sameProject, 300)).toBe(false);
      const ctxA2 = { tenantId: A2.tenant, projectId: A2.project, userId: A2.user };
      const otherProject = pool.withContext(ctxA2, (tx) =>
        tx.execute(sql`INSERT INTO product (tenant_id, project_id, external_code, name)
          VALUES (${A2.tenant}, ${A2.project}, ${nextCode()}, 'Other')`),
      );
      expect(await settled(otherProject, 2_000)).toBe(true);
      release();
      await writer;
      await sameProject;
    } finally {
      await pool.close();
    }
  });
});

describe("keys keep rows inside their project", () => {
  test("SKU code and list key are unique within a project, not across projects", async () => {
    expect(
      await rejectionCode(
        q(
          `INSERT INTO product (tenant_id, project_id, external_code, name) VALUES ($1, $2, 'SKU-1', 'Dup')`,
          [A.tenant, A.project],
        ),
      ),
    ).toBe("23505");
    expect(
      await rejectionCode(
        q(
          `INSERT INTO product_list (tenant_id, project_id, key, name, kind) VALUES ($1, $2, 'core', 'Dup', 'matrix')`,
          [A.tenant, A.project],
        ),
      ),
    ).toBe("23505");
    const [row] = await q<{ products: number; lists: number }>(
      `SELECT (SELECT count(*)::int FROM product WHERE external_code = 'SKU-1') AS products,
              (SELECT count(*)::int FROM product_list WHERE key = 'core') AS lists`,
    );
    expect(row).toEqual({ products: 3, lists: 3 });
  });

  test("a SKU appears once per list and once per list and outlet", async () => {
    expect(
      await rejectionCode(
        q(
          `INSERT INTO product_list_item (tenant_id, project_id, list_id, product_id) VALUES ($1, $2, $3, $4)`,
          [A.tenant, A.project, ROWS.staticList, ROWS.product],
        ),
      ),
    ).toBe("23505");
    expect(
      await rejectionCode(
        q(
          `INSERT INTO outlet_assortment (tenant_id, project_id, list_id, outlet_id, product_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [A.tenant, A.project, ROWS.matrixList, A_ROWS.outlet, ROWS.product],
        ),
      ),
    ).toBe("23505");
  });

  test.each([
    [
      "list item → SKU of another project",
      `INSERT INTO product_list_item (tenant_id, project_id, list_id, product_id) VALUES ($1, $2, $3, $4)`,
      [A.tenant, A.project, ROWS.staticList, A2_PRODUCT],
    ],
    [
      "list item → list of another project",
      `INSERT INTO product_list_item (tenant_id, project_id, list_id, product_id) VALUES ($1, $2, $3, $4)`,
      [A.tenant, A.project, A2_LIST, ROWS.product],
    ],
    [
      "rule → outlet of another project",
      `INSERT INTO product_list_rule (tenant_id, project_id, list_id, product_id, outlet_id) VALUES ($1, $2, $3, $4, $5)`,
      [A.tenant, A.project, ROWS.matrixList, ROWS.product, A2_OUTLET],
    ],
    [
      "rule → SKU of another project",
      `INSERT INTO product_list_rule (tenant_id, project_id, list_id, product_id) VALUES ($1, $2, $3, $4)`,
      [A.tenant, A.project, ROWS.matrixList, A2_PRODUCT],
    ],
    [
      "assortment → outlet of another project",
      `INSERT INTO outlet_assortment (tenant_id, project_id, list_id, outlet_id, product_id) VALUES ($1, $2, $3, $4, $5)`,
      [A.tenant, A.project, ROWS.matrixList, A2_OUTLET, ROWS.product],
    ],
    [
      "assortment → SKU of another project",
      `INSERT INTO outlet_assortment (tenant_id, project_id, list_id, outlet_id, product_id) VALUES ($1, $2, $3, $4, $5)`,
      [A.tenant, A.project, ROWS.matrixList, A_ROWS.outlet, A2_PRODUCT],
    ],
    [
      "answer → SKU of another project (ADR-0027)",
      `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, product_id, value)
       VALUES ($1, $2, $3, '2026-10-16', 'facings', $4, '1')`,
      [A.tenant, A.project, A_ROWS.visit, A2_PRODUCT],
    ],
    [
      "photo → SKU of another project (ADR-0027)",
      `INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, question_key, product_id,
                          storage_key, taken_at, source)
       VALUES (gen_random_uuid(), $1, $2, $3, '2026-10-16', 'shelf_photo', $4, 'k', now(), 'camera')`,
      [A.tenant, A.project, A_ROWS.visit, A2_PRODUCT],
    ],
  ])("%s is rejected", async (_name, text, params) => {
    expect(await rejectionCode(q(text, params))).toBe("23503");
  });

  test("one answer per question and SKU of a visit; without SKU once per question (ADR-0027)", async () => {
    const insert = (key: string, product: string | null) =>
      q(
        `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, product_id, value)
         VALUES ($1, $2, $3, '2026-10-16', $4, $5, 'true')`,
        [A.tenant, A.project, A_ROWS.visit, key, product],
      );
    // gate/seed.sql: on_shelf for ROWS.product, planogram_ok without SKU.
    expect(await rejectionCode(insert("on_shelf", ROWS.product))).toBe("23505");
    expect(await rejectionCode(insert("planogram_ok", null))).toBe("23505");
    const other = await newProduct();
    await insert("on_shelf", other.id);
    await insert("facings", null);
    const rows = await q<{ n: string }>(
      `SELECT count(*) AS n FROM answer WHERE visit_id = $1 AND question_key = 'on_shelf'`,
      [A_ROWS.visit],
    );
    expect(Number(rows[0]?.n)).toBe(2);
  });

  test("a draft cannot point to a project of another tenant", async () => {
    const [project] = await q<{ id: string }>(
      `INSERT INTO project (tenant_id, name, timezone) VALUES ($1, 'Draftless', 'UTC') RETURNING id`,
      [B.tenant],
    );
    const insert = q(
      `INSERT INTO config_draft (tenant_id, project_id, document, saved_by) VALUES ($1, $2, '{}', $3)`,
      [A.tenant, project?.id, A.user],
    );
    expect(await rejectionCode(insert)).toBe("23503");
  });
});

describe("checks", () => {
  test.each([
    ["not an object", `'[]'`],
    ["a number value", `'{"volume": 1}'`],
    ["a boolean value", `'{"diet": true}'`],
    ["a null value", `'{"volume": null}'`],
    ["an array of strings", `'{"volume": ["1L"]}'`],
    ["an empty array", `'{"volume": []}'`],
  ])("SKU attributes as %s are rejected (ADR-0026: strings)", async (_name, value) => {
    const insert = q(
      `INSERT INTO product (tenant_id, project_id, external_code, name, attributes)
       VALUES ($1, $2, $3, 'Bad', ${value}::jsonb)`,
      [A.tenant, A.project, nextCode()],
    );
    expect(await rejectionCode(insert)).toBe("23514");
  });

  test("a matrix rule is a concrete outlet or string equalities on outlet fields", async () => {
    const rule = (outlet: string | null, match: string) =>
      app.withContext(ctxA, (tx) =>
        tx.execute(sql`INSERT INTO product_list_rule
            (tenant_id, project_id, list_id, product_id, outlet_id, outlet_match)
          VALUES (${A.tenant}, ${A.project}, ${ROWS.matrixList}, ${ROWS.product}, ${outlet},
                  ${match}::jsonb)`),
      );
    await rule(A_ROWS.outlet, "{}");
    await rule(null, '{"chain": "Biedronka", "format": "hyper"}');
    await rule(null, "{}");
    expect(await rejectionCode(rule(A_ROWS.outlet, '{"chain": "Biedronka"}'))).toBe("23514");
    expect(await rejectionCode(rule(null, '{"format": 1}'))).toBe("23514");
    expect(await rejectionCode(rule(null, '{"format": ["hyper"]}'))).toBe("23514");
    expect(await rejectionCode(rule(null, '{"format": []}'))).toBe("23514");
    expect(await rejectionCode(rule(null, '["hyper"]'))).toBe("23514");
  });

  test("a repeated matrix import replaces the rules of the list", async () => {
    const deleted = await app.withContext(ctxA, (tx) =>
      tx.execute(sql`DELETE FROM product_list_rule WHERE list_id = ${ROWS.matrixList}`),
    );
    expect(deleted.rowCount).toBeGreaterThan(0);
    const [left] = await q<{ n: number }>(`SELECT count(*)::int AS n FROM product_list_rule`);
    expect(left?.n).toBe(2);
  });

  test("the list kind is static or matrix", async () => {
    const insert = q(
      `INSERT INTO product_list (tenant_id, project_id, key, name, kind) VALUES ($1, $2, $3, 'X', 'smart')`,
      [A.tenant, A.project, nextCode()],
    );
    expect(await rejectionCode(insert)).toBe("22P02");
  });
});

describe("config_draft", () => {
  test("one draft per project; sfa_app overwrites it with the next revision", async () => {
    const second = app.withContext(ctxA, (tx) =>
      tx.execute(sql`INSERT INTO config_draft (tenant_id, project_id, document, saved_by)
        VALUES (${A.tenant}, ${A.project}, '{}', ${A.user})`),
    );
    expect(await rejectionCode(second)).toBe("23505");
    const saved = await app.withContext(ctxA, (tx) =>
      tx.execute<{ revision: number }>(sql`UPDATE config_draft
          SET document = '{"schema_version": 1, "templates": [{"key": "std"}]}',
              revision = revision + 1, saved_by = ${A.user}, saved_at = now()
        WHERE project_id = ${A.project} AND revision = 3 RETURNING revision`),
    );
    expect(saved.rows).toEqual([{ revision: 4 }]);
    const stale = await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE config_draft SET revision = revision + 1
        WHERE project_id = ${A.project} AND revision = 3`),
    );
    expect(stale.rowCount).toBe(0);
  });

  test("the revision is positive, the document an object; sfa_app cannot delete the draft", async () => {
    for (const set of [sql`revision = 0`, sql`document = '[]'`]) {
      const update = app.withContext(ctxA, (tx) =>
        tx.execute(sql`UPDATE config_draft SET ${set} WHERE id = ${ROWS.draft}`),
      );
      expect(await rejectionCode(update)).toBe("23514");
    }
    const del = app.withContext(ctxA, (tx) =>
      tx.execute(sql`DELETE FROM config_draft WHERE id = ${ROWS.draft}`),
    );
    expect(await rejectionCode(del)).toBe("42501");
  });
});

test("tenant B rows stay untouched by the tests above", async () => {
  const [row] = await q<Record<string, number>>(
    `SELECT ${[
      "product",
      "product_attribute",
      "product_list",
      "product_list_item",
      "product_list_rule",
      "outlet_assortment",
      "config_draft",
    ]
      .map((t) => `(SELECT count(*)::int FROM ${t} WHERE tenant_id = $1) AS ${t}`)
      .join(", ")}`,
    [B.tenant],
  );
  expect(row).toEqual({
    product: 1,
    product_attribute: 1,
    product_list: 2,
    product_list_item: 1,
    product_list_rule: 1,
    outlet_assortment: 1,
    config_draft: 1,
  });
});
