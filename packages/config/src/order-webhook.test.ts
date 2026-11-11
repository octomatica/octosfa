import { describe, expect, test } from "vitest";
import { orderWebhookSchema } from "./index.ts";

const ref = (code: string) => ({
  id: "0a000000-0000-4000-8000-000000000001",
  external_code: code,
  name: `Name ${code}`,
});

const body = {
  event: "order.accepted",
  sent_at: "2026-11-11T08:00:00.000Z",
  order: {
    id: "0a000000-0000-4000-8000-0000000000aa",
    number: 7,
    project_id: "0a000000-0000-4000-8000-000000000002",
    status: "accepted",
    accepted_at: "2026-11-11T07:59:00.000Z",
    created_on_device_at: "2026-11-11T07:00:00.000Z",
    visit_id: null,
    user: { id: "0a000000-0000-4000-8000-000000000003", name: "Merch" },
    outlet: ref("O1"),
    contract: ref("C1"),
    counterparty: ref("K1"),
    warehouse: ref("W1"),
    price_list: ref("P1"),
    delivery_date: "2026-11-12",
    delivery_method: null,
    promo: null,
    promo_participation: false,
    discount_percent: null,
    comment: null,
    currency: "EUR",
    line_count: 1,
    total_quantity: 3,
    total_sum: "300.0000",
    total_vat: "54.1000",
    total_weight_kg: "1.500",
    device_total_sum: "300.0000",
    prices_changed: false,
    lines: [
      {
        position: 0,
        product: ref("S1"),
        quantity: 3,
        price_list: ref("P1"),
        discount_percent: null,
        unit_price: "100.0000",
        discounted_unit_price: "100.0000",
        sum: "300.0000",
        vat_rate: "22.00",
        vat: "54.1000",
        weight_kg: "1.500",
      },
    ],
  },
};

describe("order webhook contract (contracts/order-webhook.schema.json)", () => {
  test("accepts a whole body", () => {
    expect(orderWebhookSchema.safeParse(body).success).toBe(true);
    const withPromo = {
      ...body,
      order: { ...body.order, promo: ref("PR"), delivery_method: "pickup" },
    };
    expect(orderWebhookSchema.safeParse(withPromo).success).toBe(true);
  });

  test.each([
    ["another event", { ...body, event: "order.changed" }],
    ["an unknown field", { ...body, extra: 1 }],
    ["money as a number", { ...body, order: { ...body.order, total_sum: 300 } }],
    ["no lines", { ...body, order: { ...body.order, lines: [] } }],
    ["an unknown way of delivery", { ...body, order: { ...body.order, delivery_method: "drone" } }],
    ["a lowercase currency", { ...body, order: { ...body.order, currency: "eur" } }],
  ])("refuses %s", (_, value) => {
    expect(orderWebhookSchema.safeParse(value).success).toBe(false);
  });
});
