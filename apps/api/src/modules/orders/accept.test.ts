// Pure checks and pricing of an accepted order (task O.7, ADR-0132): every reason of a rejection,
// the switches that make fields ignored, and the sums against the shared fixtures of O.3
// (`contracts/fixtures/orders/totals-*.json`, ADR-0129) — the server prices as the phone does.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  checkOrder,
  type OrderFacts,
  type OrderInput,
  type OrderSwitches,
  orderContentHash,
  priceKey,
  sameAmount,
} from "./accept.ts";

const P = "p0000000-0000-4000-8000-000000000001";
const VIP = "p0000000-0000-4000-8000-000000000002";
const W = "w0000000-0000-4000-8000-000000000001";
const W2 = "w0000000-0000-4000-8000-000000000002";
const sku = (n: number) => `s0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const switches: OrderSwitches = {
  allowPriceListEdit: true,
  allowWarehouseEdit: true,
  discountEdit: true,
  deliveryTypeEnabled: false,
  promoEnabled: false,
  vatRate: "22",
};

function input(over: Partial<OrderInput> = {}): OrderInput {
  return {
    outletId: "o",
    visitId: null,
    contractId: "k",
    warehouseId: W,
    priceListId: P,
    deliveryDate: "2026-11-12",
    deliveryMethod: null,
    promoParticipation: false,
    promoId: null,
    discountPercent: null,
    comment: null,
    createdOnDeviceAt: "2026-11-11T09:00:00+01:00",
    deviceTotalSum: null,
    lines: [{ productId: sku(1), quantity: 3, priceListId: P, discountPercent: null }],
    ...over,
  };
}

function facts(over: Partial<OrderFacts> = {}): OrderFacts {
  return {
    outletExists: true,
    outletInScope: true,
    contract: { active: true, priceListId: P, warehouseId: W },
    priceLists: new Set([P, VIP]),
    warehouses: new Set([W, W2]),
    products: new Map([
      [sku(1), { active: true, weightKg: "1.25", vatRate: null }],
      [sku(2), { active: true, weightKg: "0", vatRate: "8" }],
      [sku(3), { active: false, weightKg: "0", vatRate: null }],
    ]),
    prices: new Map([
      [priceKey(P, sku(1)), "100.00"],
      [priceKey(VIP, sku(1)), "90.00"],
      [priceKey(P, sku(3)), "5.00"],
    ]),
    closedDays: [],
    promoValid: true,
    today: "2026-11-11",
    currency: "PLN",
    ...over,
  };
}

const errorsOf = (r: ReturnType<typeof checkOrder>) => (r.ok ? [] : r.errors);

describe("checkOrder: rejections", () => {
  test.each([
    ["the outlet is unknown", input(), facts({ outletExists: false }), "outlet_id", "unknown"],
    [
      "the outlet is not the user's",
      input(),
      facts({ outletInScope: false }),
      "outlet_id",
      "not_assigned",
    ],
    [
      "the contract is not of the outlet",
      input(),
      facts({ contract: undefined }),
      "contract_id",
      "unknown",
    ],
    ["an unknown warehouse", input({ warehouseId: "w-gone" }), facts(), "warehouse_id", "unknown"],
    [
      "an unknown price list",
      input({ priceListId: "p-gone" }),
      facts(),
      "price_list_id",
      "unknown",
    ],
    [
      "a delivery date of today",
      input({ deliveryDate: "2026-11-11" }),
      facts(),
      "delivery_date",
      "not_future",
    ],
    [
      "a date beyond 365 days",
      input({ deliveryDate: "2027-11-12" }),
      facts(),
      "delivery_date",
      "too_late",
    ],
    ["not a date", input({ deliveryDate: "2026-02-30" }), facts(), "delivery_date", "invalid"],
    [
      "a day off of the outlet",
      input(),
      facts({ closedDays: ["2026-11-12"] }),
      "delivery_date",
      "closed",
    ],
    [
      "an order discount off the step",
      input({ discountPercent: "7.3" }),
      facts(),
      "discount_percent",
      "invalid",
    ],
    [
      "a comment over 1000 characters",
      input({ comment: "x".repeat(1001) }),
      facts(),
      "comment",
      "too_long",
    ],
    [
      "no published configuration",
      input(),
      facts({ currency: null }),
      "currency",
      "not_configured",
    ],
  ])("%s", (_, i, f, field, code) => {
    const r = checkOrder(i, f, switches);
    expect(r.ok).toBe(false);
    expect(errorsOf(r)).toEqual([{ field, line: null, code }]);
  });

  test.each([
    ["an unknown SKU", { productId: sku(9) }, "product_id", "unknown"],
    ["a deactivated SKU", { productId: sku(3) }, "product_id", "unknown"],
    ["quantity 0", { quantity: 0 }, "quantity", "not_positive"],
    ["a negative quantity", { quantity: -2 }, "quantity", "not_positive"],
    ["an unknown price list of the line", { priceListId: "p-gone" }, "price_list_id", "unknown"],
    ["no price under the line's price list", { productId: sku(2) }, "price_list_id", "no_price"],
    ["a line discount of 99.5", { discountPercent: "99.5" }, "discount_percent", "invalid"],
  ])("a line: %s", (_, line, field, code) => {
    const base = input().lines[0];
    if (!base) throw new Error("no line");
    const r = checkOrder(input({ lines: [{ ...base, ...line }] }), facts(), switches);
    expect(errorsOf(r)).toEqual([{ field, line: 0, code }]);
  });

  test("the same SKU twice is a duplicate of the second line", () => {
    const line = { productId: sku(1), quantity: 1, priceListId: P, discountPercent: null };
    const r = checkOrder(input({ lines: [line, { ...line, quantity: 2 }] }), facts(), switches);
    expect(errorsOf(r)).toEqual([{ field: "product_id", line: 1, code: "duplicate" }]);
  });

  test("a required delivery method and an unknown promo while they are on", () => {
    const r = checkOrder(input({ promoId: "promo" }), facts({ promoValid: false }), {
      ...switches,
      deliveryTypeEnabled: true,
      promoEnabled: true,
    });
    expect(errorsOf(r)).toEqual([
      { field: "delivery_method", line: null, code: "required" },
      { field: "promo_id", line: null, code: "unknown" },
    ]);
  });

  test.each([
    [
      "a day of today names delivery_date_not_future",
      { deliveryDate: "2026-11-11" },
      {},
      "delivery_date_not_future",
    ],
    [
      "a day off names delivery_date_closed",
      {},
      { closedDays: ["2026-11-12"] },
      "delivery_date_closed",
    ],
    [
      "an inactive contract names contract_inactive",
      {},
      { contract: { active: false, priceListId: P, warehouseId: W } },
      "contract_inactive",
    ],
    [
      "a line without a price names no_price",
      { lines: [{ productId: sku(2), quantity: 1, priceListId: P, discountPercent: null }] },
      {},
      "no_price",
    ],
    ["anything else is validation", { warehouseId: "w-gone" }, {}, "validation"],
  ] as [string, Partial<OrderInput>, Partial<OrderFacts>, string][])("%s", (_, i, f, code) => {
    const r = checkOrder(input(i), facts(f), switches);
    expect(r.ok ? undefined : r.code).toBe(code);
  });

  test("the first named code wins and every error is listed", () => {
    const r = checkOrder(
      input({ deliveryDate: "2026-11-11", warehouseId: "w-gone" }),
      facts({ contract: { active: false, priceListId: P, warehouseId: W } }),
      switches,
    );
    expect(r.ok ? undefined : r.code).toBe("delivery_date_not_future");
    expect(errorsOf(r)).toHaveLength(3);
  });
});

describe("checkOrder: switches that are off ignore their fields (spec §4)", () => {
  const off: OrderSwitches = {
    allowPriceListEdit: false,
    allowWarehouseEdit: false,
    discountEdit: false,
    deliveryTypeEnabled: false,
    promoEnabled: false,
    vatRate: "22",
  };

  test("discounts, delivery method and promo are dropped, even when not valid", () => {
    const r = checkOrder(
      input({
        discountPercent: "abc",
        deliveryMethod: "pickup",
        promoId: "promo",
        promoParticipation: true,
        lines: [{ productId: sku(1), quantity: 1, priceListId: P, discountPercent: "200" }],
      }),
      facts({ promoValid: false }),
      off,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.order).toMatchObject({
      discountPercent: null,
      deliveryMethod: null,
      promoId: null,
      promoParticipation: true,
      totalSum: "100.00",
    });
    expect(r.order.lines[0]?.discountPercent).toBeNull();
  });

  test("a locked price list and warehouse come from the contract", () => {
    const r = checkOrder(
      input({ priceListId: VIP, warehouseId: W2 }),
      facts({ contract: { active: true, priceListId: P, warehouseId: W } }),
      off,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.order).toMatchObject({ priceListId: P, warehouseId: W });
  });

  test("a locked warehouse stays as sent when the contract has none", () => {
    const r = checkOrder(
      input({ warehouseId: W2 }),
      facts({ contract: { active: true, priceListId: P, warehouseId: null } }),
      off,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.order.warehouseId).toBe(W2);
  });

  test("with promos on, the promo is kept and the yes/no is false", () => {
    const r = checkOrder(input({ promoId: "promo", promoParticipation: true }), facts(), {
      ...off,
      promoEnabled: true,
    });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.order).toMatchObject({ promoId: "promo", promoParticipation: false });
  });

  test("delivery method is kept while on; the comment is trimmed, blank is none", () => {
    const on = { ...switches, deliveryTypeEnabled: true };
    const kept = checkOrder(input({ deliveryMethod: "pickup", comment: "  ring  " }), facts(), on);
    if (!kept.ok) throw new Error(JSON.stringify(kept.errors));
    expect(kept.order).toMatchObject({ deliveryMethod: "pickup", comment: "ring" });
    const blank = checkOrder(input({ comment: " \n " }), facts(), switches);
    expect(blank.ok && blank.order.comment).toBeNull();
  });
});

describe("checkOrder: prices of the server", () => {
  test("the line keeps its price list; the device total marks prices changed", () => {
    const same = checkOrder(
      input({
        deviceTotalSum: "270",
        lines: [{ productId: sku(1), quantity: 3, priceListId: VIP, discountPercent: null }],
      }),
      facts(),
      switches,
    );
    if (!same.ok) throw new Error(JSON.stringify(same.errors));
    expect(same.order).toMatchObject({ totalSum: "270.00", pricesChanged: false });
    expect(same.order.lines[0]).toMatchObject({ priceListId: VIP, unitPrice: "90.00" });
    const changed = checkOrder(input({ deviceTotalSum: "290.00" }), facts(), switches);
    expect(changed.ok && changed.order.pricesChanged).toBe(true);
    const none = checkOrder(input(), facts(), switches);
    expect(none.ok && none.order.pricesChanged).toBe(false);
  });

  test("the VAT rate of a line is the SKU's or the project's", () => {
    const r = checkOrder(
      input({
        lines: [
          { productId: sku(1), quantity: 1, priceListId: P, discountPercent: null },
          { productId: sku(2), quantity: 1, priceListId: VIP, discountPercent: null },
        ],
      }),
      facts({
        prices: new Map([
          [priceKey(P, sku(1)), "100"],
          [priceKey(VIP, sku(2)), "10"],
        ]),
      }),
      switches,
    );
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.order.lines.map((l) => l.vatRate)).toEqual(["22", "8"]);
    expect(r.order.lines.map((l) => l.position)).toEqual([0, 1]);
  });

  // Shared fixtures of O.3: what the phone computes, the server computes too.
  const dir = resolve(import.meta.dirname, "../../../../../contracts/fixtures/orders");
  interface TotalsFixture {
    name: string;
    input: {
      currency: string;
      vat_rate: string;
      order_discount: string | null;
      lines: {
        quantity: number;
        price: string | null;
        discount: string | null;
        vat_rate: string | null;
        weight_kg: string;
      }[];
    };
    expect: {
      lines: ({ discounted_unit: string; sum: string; vat: string; weight_kg: string } | null)[];
      line_count: number;
      total_quantity: number;
      total_sum: string;
      total_vat: string;
      total_weight_kg: string;
    };
  }
  const totals = readdirSync(dir)
    .filter((f) => f.startsWith("totals-"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as TotalsFixture)
    .filter((f) => f.input.lines.length > 0);

  test.each(totals.map((f) => [f.name, f] as const))("%s", (_, f) => {
    const products = new Map(
      f.input.lines.map((l, i) => [
        sku(i + 1),
        { active: true, weightKg: l.weight_kg, vatRate: l.vat_rate },
      ]),
    );
    const prices = new Map<string, string>();
    f.input.lines.forEach((l, i) => {
      if (l.price !== null) prices.set(priceKey(P, sku(i + 1)), l.price);
    });
    const r = checkOrder(
      input({
        discountPercent: f.input.order_discount,
        lines: f.input.lines.map((l, i) => ({
          productId: sku(i + 1),
          quantity: l.quantity,
          priceListId: P,
          discountPercent: l.discount,
        })),
      }),
      facts({ products, prices, currency: f.input.currency }),
      { ...switches, vatRate: f.input.vat_rate },
    );
    if (f.expect.lines.some((l) => l === null)) {
      // A line the phone shows as «Недоступно» is refused by the server (RFC-7 п. 4).
      expect(r.ok ? undefined : r.code).toBe("no_price");
      return;
    }
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(
      r.order.lines.map((l) => ({
        discounted_unit: l.discountedUnitPrice,
        sum: l.lineSum,
        vat: l.vat,
        weight_kg: l.weightKg,
      })),
    ).toEqual(f.expect.lines);
    expect(r.order).toMatchObject({
      lineCount: f.expect.line_count,
      totalQuantity: f.expect.total_quantity,
      totalSum: f.expect.total_sum,
      totalVat: f.expect.total_vat,
      totalWeightKg: f.expect.total_weight_kg,
      currency: f.input.currency,
    });
  });
});

describe("checkOrder: sums beyond the columns", () => {
  const big = (quantity: number, n = 1) => ({
    productId: sku(n),
    quantity,
    priceListId: P,
    discountPercent: null,
  });

  test("a line whose sum or weight does not fit: quantity too_large at the line", () => {
    const money = checkOrder(
      input({ lines: [big(1_000_000)] }),
      facts({ prices: new Map([[priceKey(P, sku(1)), "10000000000"]]) }),
      switches,
    );
    expect(money).toEqual({
      ok: false,
      code: "validation",
      errors: [{ field: "quantity", line: 0, code: "too_large" }],
    });
    const weight = checkOrder(
      input({ lines: [big(1_000_000)] }),
      facts({ products: new Map([[sku(1), { active: true, weightKg: "1000", vatRate: null }]]) }),
      switches,
    );
    expect(errorsOf(weight)).toEqual([{ field: "quantity", line: 0, code: "too_large" }]);
  });

  test("lines that fit but a total that does not: lines too_large", () => {
    const r = checkOrder(
      input({ lines: [big(1_000_000, 1), big(1_000_000, 2)] }),
      facts({
        prices: new Map([
          [priceKey(P, sku(1)), "60000000"],
          [priceKey(P, sku(2)), "60000000"],
        ]),
      }),
      switches,
    );
    expect(errorsOf(r)).toEqual([{ field: "lines", line: null, code: "too_large" }]);
  });

  test("the largest sum that fits is accepted", () => {
    const r = checkOrder(
      input({ lines: [big(1_000_000)] }),
      facts({ prices: new Map([[priceKey(P, sku(1)), "99999999"]]) }),
      switches,
    );
    expect(r.ok && r.order.totalSum).toBe("99999999000000.00");
  });
});

describe("orderContentHash and sameAmount", () => {
  test("the same order sent at the same instant in another offset has the same hash", () => {
    const a = orderContentHash(input({ createdOnDeviceAt: "2026-11-11T09:00:00+01:00" }));
    expect(orderContentHash(input({ createdOnDeviceAt: "2026-11-11T08:00:00Z" }))).toBe(a);
    expect(orderContentHash(input({ comment: "x" }))).not.toBe(a);
    const line = input().lines[0];
    if (!line) throw new Error("no line");
    expect(orderContentHash(input({ lines: [{ ...line, quantity: 4 }] }))).not.toBe(a);
  });

  test.each([
    ["12.50", "12.5", true],
    ["012.5000", "12.5", true],
    ["12", "12.00", true],
    ["0.50", "0.5", true],
    ["12.51", "12.5", false],
    ["120", "12", false],
  ])("%s = %s: %s", (a, b, same) => {
    expect(sameAmount(a, b)).toBe(same);
  });
});
