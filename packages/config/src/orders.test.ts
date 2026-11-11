import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  applyContractRules,
  checkDeliveryDate,
  currencyDigits,
  deliveryWindow,
  type OrderContract,
  orderTotals,
  type PriceRule,
  parseDiscount,
  resolvePriceList,
  zonedDate,
} from "./index.ts";

// Shared fixtures (ADR-0129); sfa_config runs the same files.
const fixturesDir = resolve(import.meta.dirname, "../../../contracts/fixtures/orders");

type Fixture = { name: string; check: string } & Record<string, unknown>;
const fixtures = readdirSync(fixturesDir)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(fixturesDir, f), "utf8")) as Fixture);
const of = <T>(check: string) => fixtures.filter((f) => f.check === check) as unknown as T[];

type RuleJson = { product?: string; group?: string; price_list: string };
type PriceListFixture = {
  name: string;
  input: {
    product: string;
    groups: string[];
    base: string | null;
    rules: RuleJson[];
    priced_in: string[];
  };
  expect: { price_list: string | null };
};

const rule = (r: RuleJson): PriceRule => ({
  ...(r.product === undefined ? {} : { product: r.product }),
  ...(r.group === undefined ? {} : { group: r.group }),
  priceList: r.price_list,
});

describe("price list fixtures (spec §8)", () => {
  test.each(of<PriceListFixture>("price_list").map((f) => [f.name, f] as const))("%s", (_, f) => {
    const { input } = f;
    expect(
      resolvePriceList({
        product: input.product,
        groups: input.groups,
        base: input.base,
        rules: input.rules.map(rule),
        pricedIn: input.priced_in,
      }),
    ).toBe(f.expect.price_list);
  });
});

type HeaderJson = {
  contract: string | null;
  price_list: string | null;
  warehouse: string | null;
};
type ContractFixture = {
  name: string;
  input: {
    settings: { allow_price_list_edit: boolean; allow_warehouse_edit: boolean };
    header: HeaderJson;
    contracts: { id: string; active: boolean; price_list: string; warehouse: string | null }[];
    price_lists: string[];
    warehouses: string[];
    select?: string;
  };
  expect: HeaderJson & { notice: string | null };
};

describe("contract fixtures (spec §7.3)", () => {
  test.each(of<ContractFixture>("contract").map((f) => [f.name, f] as const))("%s", (_, f) => {
    const { input } = f;
    const result = applyContractRules({
      settings: {
        allowPriceListEdit: input.settings.allow_price_list_edit,
        allowWarehouseEdit: input.settings.allow_warehouse_edit,
      },
      header: {
        contract: input.header.contract,
        priceList: input.header.price_list,
        warehouse: input.header.warehouse,
      },
      contracts: input.contracts.map(
        (c): OrderContract => ({
          id: c.id,
          active: c.active,
          priceList: c.price_list,
          warehouse: c.warehouse,
        }),
      ),
      priceLists: input.price_lists,
      warehouses: input.warehouses,
      ...(input.select === undefined ? {} : { select: input.select }),
    });
    expect(result).toEqual({
      contract: f.expect.contract,
      priceList: f.expect.price_list,
      warehouse: f.expect.warehouse,
      notice: f.expect.notice,
    });
  });
});

type LineJson = {
  quantity: number;
  price: string | null;
  discount: string | null;
  vat_rate: string | null;
  weight_kg: string;
};
type TotalsFixture = {
  name: string;
  input: { currency: string; vat_rate: string; order_discount: string | null; lines: LineJson[] };
  expect: {
    lines: ({ discounted_unit: string; sum: string; vat: string; weight_kg: string } | null)[];
    line_count: number;
    total_quantity: number;
    total_sum: string;
    total_vat: string;
    total_weight_kg: string;
  };
};

const totalsInput = (input: TotalsFixture["input"]) => ({
  currency: input.currency,
  vatRate: input.vat_rate,
  orderDiscount: input.order_discount,
  lines: input.lines.map((l) => ({
    quantity: l.quantity,
    price: l.price,
    discount: l.discount,
    vatRate: l.vat_rate,
    weightKg: l.weight_kg,
  })),
});

describe("totals fixtures (spec §11)", () => {
  test.each(of<TotalsFixture>("totals").map((f) => [f.name, f] as const))("%s", (_, f) => {
    const { expect: e } = f;
    expect(orderTotals(totalsInput(f.input))).toEqual({
      lines: e.lines.map((l) =>
        l === null
          ? null
          : { discountedUnit: l.discounted_unit, sum: l.sum, vat: l.vat, weightKg: l.weight_kg },
      ),
      lineCount: e.line_count,
      totalQuantity: e.total_quantity,
      totalSum: e.total_sum,
      totalVat: e.total_vat,
      totalWeightKg: e.total_weight_kg,
    });
  });
});

type DiscountFixture = {
  name: string;
  cases: ({ input: string; valid: true; value: string | null } | { input: string; valid: false })[];
};

describe("discount fixtures (spec §11.3)", () => {
  const cases = of<DiscountFixture>("discount").flatMap((f) => f.cases);
  test.each(cases.map((c) => [JSON.stringify(c.input), c] as const))("%s", (_, c) => {
    expect(parseDiscount(c.input)).toEqual(c.valid ? { ok: true, value: c.value } : { ok: false });
  });
});

type DeliveryFixture = {
  name: string;
  input: { now: string; time_zone: string; today: string; closed_days: string[] };
  expect: { earliest: string; latest: string; dates: Record<string, string | null> };
};

describe("delivery date fixtures (spec §7.4)", () => {
  test.each(of<DeliveryFixture>("delivery_date").map((f) => [f.name, f] as const))("%s", (_, f) => {
    const { input } = f;
    expect(zonedDate(new Date(input.now), input.time_zone)).toBe(input.today);
    expect(deliveryWindow(input.today)).toEqual({
      earliest: f.expect.earliest,
      latest: f.expect.latest,
    });
    for (const [date, issue] of Object.entries(f.expect.dates)) {
      expect(checkDeliveryDate(date, input.today, input.closed_days), date).toBe(issue);
    }
  });
});

describe("fixtures", () => {
  test("every fixture has a known check", () => {
    const known = ["price_list", "contract", "totals", "discount", "delivery_date"];
    for (const f of fixtures) expect(known, f.name).toContain(f.check);
  });
});

describe("programming errors", () => {
  const line = { quantity: 1, price: "1", discount: null, vatRate: null, weightKg: "0" };
  const base = { currency: "PLN", vatRate: "23", orderDiscount: null, lines: [line] };

  test.each([
    ["a fractional quantity", { lines: [{ ...line, quantity: 1.5 }] }],
    ["a zero quantity", { lines: [{ ...line, quantity: 0 }] }],
    ["a negative price", { lines: [{ ...line, price: "-1" }] }],
    ["a price in exponent form", { lines: [{ ...line, price: "1e2" }] }],
    ["a weight with a comma", { lines: [{ ...line, weightKg: "0,5" }] }],
    ["a discount over 100", { orderDiscount: "100.5" }],
    ["a malformed VAT rate", { vatRate: "23%" }],
    ["a malformed line VAT rate", { lines: [{ ...line, vatRate: "" }] }],
  ])("totals throw on %s", (_, patch) => {
    expect(() => orderTotals({ ...base, ...patch })).toThrow(RangeError);
  });

  test("a malformed line is rejected even without a price", () => {
    expect(() => orderTotals({ ...base, lines: [{ ...line, price: null, quantity: -1 }] })).toThrow(
      RangeError,
    );
  });

  test.each(["2026-13-01", "2026-11-31", "0050-01-01", "today"])(
    "the window throws on today %s",
    (today) => {
      expect(() => deliveryWindow(today)).toThrow(RangeError);
      expect(() => checkDeliveryDate("2026-11-20", today, [])).toThrow(RangeError);
    },
  );
});

describe("currencyDigits", () => {
  test.each([
    ["PLN", 2],
    ["EUR", 2],
    ["JPY", 0],
    ["KWD", 3],
    ["CLF", 4],
    ["ZZZ", 2],
  ])("%s has %i", (code, digits) => {
    expect(currencyDigits(code)).toBe(digits);
  });
});
