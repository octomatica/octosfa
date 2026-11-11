// Tables of field orders (task O.2, RFC-7 «Данные», ADR-0128, migration 0046): the «Заказы»
// settings of the project, the flag of a membership, the constraints of directories and orders,
// change_seq, what sfa_app may change, and RLS on another project (O-13, SQL part). Isolation and
// grants are also covered table by table in isolation.test.ts and platform.test.ts, foreign keys in
// schema.test.ts, the erasure list in erasure.test.ts.
import { randomUUID } from "node:crypto";
import { type SQL, sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import {
  A,
  A_ROWS,
  A2,
  A2_OUTLET,
  migratedDatabase,
  ownerQuery,
  rejectionCode,
} from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
afterAll(() => app.close());

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: A.user };
const inA = (statement: SQL) => app.withContext(ctxA, (tx) => tx.execute(statement));

/** Rows of gate/seed.sql in project A (and the same rows of project A2). */
const SEED = {
  product: "0a000000-0000-4000-8000-000000000041",
  group: "0a000000-0000-4000-8000-000000000201",
  priceList: "0a000000-0000-4000-8000-000000000203",
  warehouse: "0a000000-0000-4000-8000-000000000205",
  counterparty: "0a000000-0000-4000-8000-000000000207",
  contract: "0a000000-0000-4000-8000-000000000208",
  promo: "0a000000-0000-4000-8000-00000000020a",
  order: "0a000000-0000-4000-8000-00000000020d",
  line: "0a000000-0000-4000-8000-00000000020e",
  finalLine: "0a000000-0000-4000-8000-00000000020f",
};
const A2_SEED = {
  product: "0a000000-0000-4000-8000-000000000051",
  group: "0a000000-0000-4000-8000-000000000211",
  priceList: "0a000000-0000-4000-8000-000000000213",
  contract: "0a000000-0000-4000-8000-000000000218",
  order: "0a000000-0000-4000-8000-00000000021d",
};

/** A new SKU of project A, so that pair constraints are tested on fresh pairs. */
async function newProduct(): Promise<string> {
  const id = randomUUID();
  await inA(sql`INSERT INTO product (id, tenant_id, project_id, external_code, name)
    VALUES (${id}, ${A.tenant}, ${A.project}, ${`SKU-${id}`}, 'New SKU')`);
  return id;
}

interface OrderValues {
  id?: string;
  number?: number;
  discount?: string | null;
  comment?: string | null;
  currency?: string;
  promoId?: string | null;
  promoParticipation?: boolean;
  transferStatus?: string | null;
  transferError?: string | null;
  visitId?: string | null;
}

let nextNumber = 100;
const insertOrder = (o: OrderValues = {}) =>
  inA(sql`INSERT INTO sales_order (id, tenant_id, project_id, number, user_id, outlet_id, visit_id,
      contract_id, warehouse_id, price_list_id, delivery_date, promo_id, promo_participation,
      discount_percent, comment, currency, line_count, total_quantity, total_sum, total_vat,
      total_weight_kg, content_hash, created_on_device_at, transfer_status, transfer_error)
    VALUES (${o.id ?? randomUUID()}, ${A.tenant}, ${A.project}, ${o.number ?? nextNumber++},
      ${A.user}, ${A_ROWS.outlet}, ${o.visitId ?? null}, ${SEED.contract}, ${SEED.warehouse},
      ${SEED.priceList}, '2026-11-12', ${o.promoId ?? null}, ${o.promoParticipation ?? false},
      ${o.discount ?? null}, ${o.comment ?? null}, ${o.currency ?? "EUR"}, 1, 1, 100, 18.03, 0.5,
      'hash', now(), ${o.transferStatus ?? null}, ${o.transferError ?? null})`);

const changeSeq = async (table: string, id: string) =>
  Number(
    (await q<{ s: string }>(`SELECT change_seq AS s FROM ${table} WHERE id = $1`, [id]))[0]?.s,
  );

describe("«Заказы» settings of the project (RFC-7 «Настройки проекта»)", () => {
  test("a new project has orders off with the defaults of the spec and no VAT rate", async () => {
    const [p] = await q(
      `INSERT INTO project (tenant_id, name, timezone) VALUES ($1, 'Orders', 'Europe/Warsaw')
       RETURNING orders_enabled, order_allow_price_list_edit, order_allow_warehouse_edit,
         order_discount_edit, order_delivery_type_enabled, order_promo_enabled, order_vat_rate,
         order_last_number`,
      [A.tenant],
    );
    expect(p).toEqual({
      orders_enabled: false,
      order_allow_price_list_edit: false,
      order_allow_warehouse_edit: true,
      order_discount_edit: false,
      order_delivery_type_enabled: false,
      order_promo_enabled: false,
      order_vat_rate: null,
      order_last_number: 0,
    });
  });

  test("orders cannot be enabled without a VAT rate (O-1)", async () => {
    expect(
      await rejectionCode(
        inA(sql`UPDATE project SET orders_enabled = true, order_vat_rate = NULL
          WHERE id = ${A.project}`),
      ),
    ).toBe("23514");
  });

  test.each(["-0.01", "100"])("a VAT rate of %s is rejected", async (rate) => {
    expect(
      await rejectionCode(
        inA(sql`UPDATE project SET order_vat_rate = ${rate} WHERE id = ${A.project}`),
      ),
    ).toBe("23514");
  });

  test("sfa_app enables orders with a rate and takes order numbers one by one", async () => {
    await inA(sql`UPDATE project SET orders_enabled = true, order_vat_rate = 22
      WHERE id = ${A.project}`);
    const take = () =>
      inA(sql`UPDATE project SET order_last_number = order_last_number + 1
        WHERE id = ${A.project} RETURNING order_last_number AS n`);
    const first = (await take()).rows[0]?.n as number;
    expect((await take()).rows[0]?.n).toBe(first + 1);
    const [p] = await q(`SELECT order_vat_rate FROM project WHERE id = $1`, [A.project]);
    expect(p?.order_vat_rate).toBe("22.00");
  });
});

describe("new columns of existing tables", () => {
  test("a membership cannot order until the flag is set (ADR-0127 п. 3)", async () => {
    const [m] = await q(`SELECT can_order FROM project_membership WHERE project_id = $1`, [
      A.project,
    ]);
    expect(m?.can_order).toBe(false);
    await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE project_membership SET can_order = true
        WHERE project_id = ${A.project} AND user_id = ${A.user}`),
    );
  });

  test("a SKU weighs 0 kg and has no own VAT rate by default; negative values are rejected", async () => {
    const id = await newProduct();
    const [p] = await q(`SELECT weight_kg, vat_rate FROM product WHERE id = $1`, [id]);
    expect(p).toEqual({ weight_kg: "0.000", vat_rate: null });
    expect(await rejectionCode(inA(sql`UPDATE product SET weight_kg = -1 WHERE id = ${id}`))).toBe(
      "23514",
    );
    expect(await rejectionCode(inA(sql`UPDATE product SET vat_rate = 100 WHERE id = ${id}`))).toBe(
      "23514",
    );
    await inA(sql`UPDATE product SET weight_kg = 0.25, vat_rate = 7 WHERE id = ${id}`);
  });

  test("an outlet has a public name, empty by default", async () => {
    const [o] = await q(`SELECT public_name FROM outlet WHERE id = $1`, [A_ROWS.outlet]);
    expect(o?.public_name).toBeNull();
    await inA(sql`UPDATE outlet SET public_name = 'Shop' WHERE id = ${A_ROWS.outlet}`);
  });
});

describe("directories (RFC-7 «Данные»)", () => {
  test("one price per SKU × price list", async () => {
    const product = await newProduct();
    const price = (value: string) =>
      inA(sql`INSERT INTO product_price (tenant_id, project_id, price_list_id, product_id, price)
        VALUES (${A.tenant}, ${A.project}, ${SEED.priceList}, ${product}, ${value})`);
    await price("10.50");
    expect(await rejectionCode(price("11.00"))).toBe("23505");
  });

  test("a negative price is rejected", async () => {
    const product = await newProduct();
    expect(
      await rejectionCode(
        inA(sql`INSERT INTO product_price (tenant_id, project_id, price_list_id, product_id, price)
          VALUES (${A.tenant}, ${A.project}, ${SEED.priceList}, ${product}, -1)`),
      ),
    ).toBe("23514");
  });

  test("one stock record per SKU × warehouse, whole and not negative", async () => {
    const product = await newProduct();
    const stock = (quantity: number) =>
      inA(sql`INSERT INTO stock (tenant_id, project_id, warehouse_id, product_id, quantity)
        VALUES (${A.tenant}, ${A.project}, ${SEED.warehouse}, ${product}, ${quantity})`);
    expect(await rejectionCode(stock(-1))).toBe("23514");
    await stock(0);
    expect(await rejectionCode(stock(5))).toBe("23505");
  });

  const rule = (productId: string | null, groupId: string | null) =>
    inA(sql`INSERT INTO contract_price_rule (tenant_id, project_id, contract_id, product_id,
        group_id, price_list_id)
      VALUES (${A.tenant}, ${A.project}, ${SEED.contract}, ${productId}, ${groupId},
        ${SEED.priceList})`);

  test("a contract rule names a SKU or a group, not both and not neither", async () => {
    const product = await newProduct();
    expect(await rejectionCode(rule(product, SEED.group))).toBe("23514");
    expect(await rejectionCode(rule(null, null))).toBe("23514");
    await rule(product, null);
  });

  test("one rule per contract × SKU and per contract × group", async () => {
    const product = await newProduct();
    await rule(product, null);
    expect(await rejectionCode(rule(product, null))).toBe("23505");
    // The seed has a rule of the group already.
    expect(await rejectionCode(rule(null, SEED.group))).toBe("23505");
  });

  test("a promo ends on or after its start", async () => {
    const promo = (startsOn: string, endsOn: string) =>
      inA(sql`INSERT INTO promo (tenant_id, project_id, external_code, name, starts_on, ends_on)
        VALUES (${A.tenant}, ${A.project}, ${`PR-${randomUUID()}`}, 'P', ${startsOn}, ${endsOn})`);
    expect(await rejectionCode(promo("2026-11-02", "2026-11-01"))).toBe("23514");
    await promo("2026-11-01", "2026-11-01");
  });

  test("one day off per outlet and date", async () => {
    expect(
      await rejectionCode(
        inA(sql`INSERT INTO outlet_closed_day (tenant_id, project_id, outlet_id, day)
          VALUES (${A.tenant}, ${A.project}, ${A_ROWS.outlet}, '2026-11-15')`),
      ),
    ).toBe("23505");
  });

  test("external codes are unique in the project", async () => {
    expect(
      await rejectionCode(
        inA(sql`INSERT INTO warehouse (tenant_id, project_id, external_code, name)
          VALUES (${A.tenant}, ${A.project}, 'WH-1', 'Second')`),
      ),
    ).toBe("23505");
  });

  test("a group cannot be its own parent; a parent of another project is rejected", async () => {
    expect(
      await rejectionCode(
        inA(sql`UPDATE product_group SET parent_id = id WHERE id = ${SEED.group}`),
      ),
    ).toBe("23514");
    expect(
      await rejectionCode(
        inA(sql`UPDATE product_group SET parent_id = ${A2_SEED.group} WHERE id = ${SEED.group}`),
      ),
    ).toBe("23503");
  });

  test("a contract cannot point to an outlet or a price list of another project", async () => {
    const contract = (outletId: string, priceListId: string) =>
      inA(sql`INSERT INTO contract (tenant_id, project_id, external_code, name, outlet_id,
          counterparty_id, price_list_id)
        VALUES (${A.tenant}, ${A.project}, ${`CT-${randomUUID()}`}, 'C', ${outletId},
          ${SEED.counterparty}, ${priceListId})`);
    expect(await rejectionCode(contract(A2_OUTLET, SEED.priceList))).toBe("23503");
    expect(await rejectionCode(contract(A_ROWS.outlet, A2_SEED.priceList))).toBe("23503");
    await contract(A_ROWS.outlet, SEED.priceList);
  });

  test.each([
    "product_group",
    "product_group_member",
    "price_list",
    "product_price",
    "warehouse",
    "stock",
    "counterparty",
    "contract",
    "contract_price_rule",
    "promo",
    "promo_outlet",
    "outlet_closed_day",
  ])("%s is deactivated, never deleted by sfa_app", async (table) => {
    expect(await rejectionCode(inA(sql`DELETE FROM ${sql.identifier(table)} WHERE false`))).toBe(
      "42501",
    );
  });
});

describe("change_seq of directories and orders (RFC-1)", () => {
  test("a directory row gets a number on insert and a new one when it changes", async () => {
    const id = randomUUID();
    await inA(sql`INSERT INTO price_list (id, tenant_id, project_id, external_code, name)
      VALUES (${id}, ${A.tenant}, ${A.project}, ${`PL-${id}`}, 'Retail')`);
    const inserted = await changeSeq("price_list", id);
    expect(inserted).toBeGreaterThan(0);
    await inA(sql`UPDATE price_list SET updated_at = now() WHERE id = ${id}`);
    expect(await changeSeq("price_list", id)).toBe(inserted);
    await inA(sql`UPDATE price_list SET active = false WHERE id = ${id}`);
    expect(await changeSeq("price_list", id)).toBeGreaterThan(inserted);
  });

  test("a hand-over attempt keeps the order's number: the device does not see it", async () => {
    const before = await changeSeq("sales_order", SEED.order);
    await inA(sql`UPDATE sales_order SET transfer_status = 'failed', transfer_error = 'HTTP 500',
      transfer_attempts = transfer_attempts + 1, updated_at = now() WHERE id = ${SEED.order}`);
    expect(await changeSeq("sales_order", SEED.order)).toBe(before);
    await inA(sql`UPDATE sales_order SET transfer_status = 'pending', transfer_error = NULL
      WHERE id = ${SEED.order}`);
  });

  test("arrival of final lines moves the order's number (stream `orders`)", async () => {
    const before = await changeSeq("sales_order", SEED.order);
    await inA(sql`UPDATE sales_order SET final_lines_at = now() WHERE id = ${SEED.order}`);
    expect(await changeSeq("sales_order", SEED.order)).toBeGreaterThan(before);
  });
});

describe("an accepted order (RFC-7 «Приём заказа на сервере»)", () => {
  test("is inserted with the order of the seed's directories and a fresh number", async () => {
    const id = randomUUID();
    await insertOrder({ id, visitId: randomUUID() });
    const [o] = await q(
      `SELECT status, transfer_status, prices_changed FROM sales_order WHERE id = $1`,
      [id],
    );
    expect(o).toEqual({ status: "accepted", transfer_status: null, prices_changed: false });
  });

  test("a number is unique in the project; project A2 has its own numbers", async () => {
    expect(await rejectionCode(insertOrder({ number: 1 }))).toBe("23505");
    const [n] = await q(`SELECT number FROM sales_order WHERE id = $1`, [A2_SEED.order]);
    expect(n?.number).toBe(1);
  });

  test("the same UUID twice is rejected", async () => {
    expect(await rejectionCode(insertOrder({ id: SEED.order }))).toBe("23505");
  });

  // 100 and more do not fit numeric(3,1) at all (22003).
  test.each(["0", "0.3", "99.5", "-1"])("a discount of %s is rejected", async (d) => {
    expect(await rejectionCode(insertOrder({ discount: d }))).toBe("23514");
  });

  test.each(["0.5", "7.5", "99"])("a discount of %s is accepted", async (d) => {
    await insertOrder({ discount: d });
  });

  test.each([" ", "x".repeat(1001)])("a blank or too long comment is rejected", async (comment) => {
    expect(await rejectionCode(insertOrder({ comment }))).toBe("23514");
  });

  test.each(["eur", "EURO", ""])("currency %j is rejected", async (currency) => {
    expect(await rejectionCode(insertOrder({ currency }))).toBe("23514");
  });

  test("a promo and the yes/no participation are not both set", async () => {
    expect(
      await rejectionCode(insertOrder({ promoId: SEED.promo, promoParticipation: true })),
    ).toBe("23514");
    await insertOrder({ promoId: SEED.promo });
    await insertOrder({ promoParticipation: true });
  });

  test("a transfer error belongs to a failed hand-over only", async () => {
    expect(
      await rejectionCode(insertOrder({ transferStatus: "pending", transferError: "500" })),
    ).toBe("23514");
    await insertOrder({ transferStatus: "failed", transferError: "HTTP 500" });
  });

  test("a sent hand-over needs its time", async () => {
    expect(
      await rejectionCode(
        inA(sql`UPDATE sales_order SET transfer_status = 'sent' WHERE id = ${SEED.order}`),
      ),
    ).toBe("23514");
    await inA(sql`UPDATE sales_order SET transfer_status = 'sent', transferred_at = now(),
      transfer_attempts = transfer_attempts + 1 WHERE id = ${SEED.order}`);
  });

  test.each([
    sql`UPDATE sales_order SET total_sum = 1 WHERE id = ${SEED.order}`,
    sql`UPDATE sales_order SET delivery_date = '2026-12-01' WHERE id = ${SEED.order}`,
    sql`UPDATE sales_order SET user_id = ${A2.user} WHERE id = ${SEED.order}`,
    sql`UPDATE sales_order_line SET quantity = 5 WHERE id = ${SEED.line}`,
    sql`DELETE FROM sales_order WHERE id = ${SEED.order}`,
    sql`DELETE FROM sales_order_line WHERE id = ${SEED.line}`,
    sql`UPDATE sales_order_final_line SET quantity = 1 WHERE id = ${SEED.finalLine}`,
  ])("the content never changes: statement %# is rejected", async (statement) => {
    expect(await rejectionCode(inA(statement))).toBe("42501");
  });

  test("final lines are replaced as a whole", async () => {
    await app.withContext(ctxA, async (tx) => {
      await tx.execute(sql`DELETE FROM sales_order_final_line WHERE order_id = ${SEED.order}`);
      await tx.execute(sql`INSERT INTO sales_order_final_line (tenant_id, project_id, order_id,
          position, product_id, quantity, unit_price, line_sum, vat, weight_kg)
        VALUES (${A.tenant}, ${A.project}, ${SEED.order}, 0, ${SEED.product}, 0, 100, 0, 0, 0)`);
    });
    const rows = await q(`SELECT quantity FROM sales_order_final_line WHERE order_id = $1`, [
      SEED.order,
    ]);
    expect(rows).toEqual([{ quantity: 0 }]);
  });

  test("one line per SKU, with a positive quantity", async () => {
    const line = (position: number, quantity: number) =>
      inA(sql`INSERT INTO sales_order_line (tenant_id, project_id, order_id, position, product_id,
          quantity, price_list_id, unit_price, discounted_unit_price, line_sum, vat_rate, vat,
          weight_kg)
        VALUES (${A.tenant}, ${A.project}, ${SEED.order}, ${position}, ${SEED.product},
          ${quantity}, ${SEED.priceList}, 100, 100, 100, 22, 18.03, 0)`);
    expect(await rejectionCode(line(1, 1))).toBe("23505");
    const product = await newProduct();
    expect(
      await rejectionCode(
        inA(sql`INSERT INTO sales_order_line (tenant_id, project_id, order_id, position, product_id,
            quantity, price_list_id, unit_price, discounted_unit_price, line_sum, vat_rate, vat,
            weight_kg)
          VALUES (${A.tenant}, ${A.project}, ${SEED.order}, 1, ${product}, 0, ${SEED.priceList},
            100, 100, 0, 22, 0, 0)`),
      ),
    ).toBe("23514");
  });

  test("the contract of an order belongs to the order's outlet", async () => {
    const outlet = randomUUID();
    await inA(sql`INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
      VALUES (${outlet}, ${A.tenant}, ${A.project}, ${`OUT-${outlet}`}, 'Other', 'Europe/Warsaw')`);
    expect(
      await rejectionCode(
        inA(sql`INSERT INTO sales_order (id, tenant_id, project_id, number, user_id, outlet_id,
            contract_id, warehouse_id, price_list_id, delivery_date, currency, line_count,
            total_quantity, total_sum, total_vat, total_weight_kg, content_hash,
            created_on_device_at)
          VALUES (${randomUUID()}, ${A.tenant}, ${A.project}, ${nextNumber++}, ${A.user},
            ${outlet}, ${SEED.contract}, ${SEED.warehouse}, ${SEED.priceList},
            '2026-11-12', 'EUR', 1, 1, 1, 0, 0, 'h', now())`),
      ),
    ).toBe("23503");
  });

  test("an order cannot point to a contract of another project (O-13)", async () => {
    expect(
      await rejectionCode(
        inA(sql`INSERT INTO sales_order (id, tenant_id, project_id, number, user_id, outlet_id,
            contract_id, warehouse_id, price_list_id, delivery_date, currency, line_count,
            total_quantity, total_sum, total_vat, total_weight_kg, content_hash,
            created_on_device_at)
          VALUES (${randomUUID()}, ${A.tenant}, ${A.project}, ${nextNumber++}, ${A.user},
            ${A_ROWS.outlet}, ${A2_SEED.contract}, ${SEED.warehouse}, ${SEED.priceList},
            '2026-11-12', 'EUR', 1, 1, 1, 0, 0, 'h', now())`),
      ),
    ).toBe("23503");
  });

  test("project A sees its order and lines, none of project A2 (O-13)", async () => {
    const rows = await inA(
      sql`SELECT id FROM sales_order WHERE id IN (${SEED.order}, ${A2_SEED.order})`,
    );
    expect(rows.rows).toEqual([{ id: SEED.order }]);
    const lines = await inA(sql`SELECT order_id FROM sales_order_line`);
    expect(new Set(lines.rows.map((r) => r.order_id))).toEqual(new Set([SEED.order]));
  });
});

test("erasure deletes a group before its child: the child's parent becomes empty", async () => {
  const parent = randomUUID();
  const child = randomUUID();
  await inA(sql`INSERT INTO product_group (id, tenant_id, project_id, external_code, name)
    VALUES (${parent}, ${A.tenant}, ${A.project}, ${`G-${parent}`}, 'Parent')`);
  await inA(sql`INSERT INTO product_group (id, tenant_id, project_id, external_code, name, parent_id)
    VALUES (${child}, ${A.tenant}, ${A.project}, ${`G-${child}`}, 'Child', ${parent})`);
  await q(`DELETE FROM product_group WHERE id = $1`, [parent]);
  const [row] = await q(`SELECT parent_id FROM product_group WHERE id = $1`, [child]);
  expect(row?.parent_id).toBeNull();
});
