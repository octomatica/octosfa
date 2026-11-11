// The body of the webhook for one order (ADR-0134 п. 5, contracts/order-webhook.schema.json): the
// order, its lines and the records of the directories it points to, read in the transaction of
// the attempt with the context of its project. Names are the current ones; the codes
// (`external_code`) are the keys of the client's system.
import type { OrderWebhook, WebhookOrderLine, WebhookRef } from "@sfa/config";
import { sql, type Transaction } from "@sfa/db";

interface HeaderRow {
  id: string;
  number: number;
  project_id: string;
  status: "accepted";
  accepted_at: Date;
  created_on_device_at: Date;
  visit_id: string | null;
  user_id: string;
  user_name: string;
  delivery_date: string;
  delivery_method: "shipment" | "pickup" | null;
  promo_participation: boolean;
  discount_percent: string | null;
  comment: string | null;
  currency: string;
  line_count: number;
  total_quantity: number;
  total_sum: string;
  total_vat: string;
  total_weight_kg: string;
  device_total_sum: string | null;
  prices_changed: boolean;
  [ref: string]: unknown;
}

const REFS = ["outlet", "contract", "counterparty", "warehouse", "price_list", "promo"] as const;

const refOf = (row: Record<string, unknown>, name: string): WebhookRef | null =>
  row[`${name}_id`] === null
    ? null
    : {
        id: row[`${name}_id`] as string,
        external_code: row[`${name}_code`] as string,
        name: row[`${name}_name`] as string,
      };

const at = (value: Date | string) => new Date(value).toISOString();

/** The body for `orderId`; `undefined` — not visible in the context (another project). */
export async function orderBody(
  tx: Transaction,
  orderId: string,
  sentAt: Date,
): Promise<OrderWebhook | undefined> {
  const header = await tx.execute<HeaderRow>(sql`
    SELECT o.id, o.number, o.project_id, o.status, o.accepted_at, o.created_on_device_at,
           o.visit_id, o.user_id, u.name AS user_name, o.delivery_date::text AS delivery_date,
           o.delivery_method, o.promo_participation, o.discount_percent::text AS discount_percent,
           o.comment, o.currency, o.line_count, o.total_quantity,
           o.total_sum::text AS total_sum, o.total_vat::text AS total_vat,
           o.total_weight_kg::text AS total_weight_kg,
           o.device_total_sum::text AS device_total_sum, o.prices_changed,
           ot.id AS outlet_id, ot.external_code AS outlet_code, ot.name AS outlet_name,
           c.id AS contract_id, c.external_code AS contract_code, c.name AS contract_name,
           k.id AS counterparty_id, k.external_code AS counterparty_code,
           k.name AS counterparty_name,
           w.id AS warehouse_id, w.external_code AS warehouse_code, w.name AS warehouse_name,
           p.id AS price_list_id, p.external_code AS price_list_code, p.name AS price_list_name,
           pr.id AS promo_id, pr.external_code AS promo_code, pr.name AS promo_name
      FROM sales_order o
      JOIN "user" u ON u.id = o.user_id
      JOIN outlet ot ON ot.id = o.outlet_id
      JOIN contract c ON c.id = o.contract_id
      JOIN counterparty k ON k.id = c.counterparty_id
      JOIN warehouse w ON w.id = o.warehouse_id
      JOIN price_list p ON p.id = o.price_list_id
      LEFT JOIN promo pr ON pr.id = o.promo_id
     WHERE o.id = ${orderId} AND o.project_id = sfa_current_project_id()`);
  const row = header.rows[0];
  if (!row) return undefined;
  const lines = await tx.execute<Record<string, unknown>>(sql`
    SELECT l.position, l.quantity, l.discount_percent::text AS discount_percent,
           l.unit_price::text AS unit_price,
           l.discounted_unit_price::text AS discounted_unit_price, l.line_sum::text AS line_sum,
           l.vat_rate::text AS vat_rate, l.vat::text AS vat, l.weight_kg::text AS weight_kg,
           s.id AS product_id, s.external_code AS product_code, s.name AS product_name,
           p.id AS price_list_id, p.external_code AS price_list_code, p.name AS price_list_name
      FROM sales_order_line l
      JOIN product s ON s.id = l.product_id
      JOIN price_list p ON p.id = l.price_list_id
     WHERE l.order_id = ${orderId}
     ORDER BY l.position`);
  const refs = Object.fromEntries(REFS.map((name) => [name, refOf(row, name)])) as Record<
    (typeof REFS)[number],
    WebhookRef | null
  >;
  return {
    event: "order.accepted",
    sent_at: sentAt.toISOString(),
    order: {
      id: row.id,
      number: row.number,
      project_id: row.project_id,
      status: row.status,
      accepted_at: at(row.accepted_at),
      created_on_device_at: at(row.created_on_device_at),
      visit_id: row.visit_id,
      user: { id: row.user_id, name: row.user_name },
      outlet: refs.outlet as WebhookRef,
      contract: refs.contract as WebhookRef,
      counterparty: refs.counterparty as WebhookRef,
      warehouse: refs.warehouse as WebhookRef,
      price_list: refs.price_list as WebhookRef,
      delivery_date: row.delivery_date,
      delivery_method: row.delivery_method,
      promo: refs.promo,
      promo_participation: row.promo_participation,
      discount_percent: row.discount_percent,
      comment: row.comment,
      currency: row.currency,
      line_count: row.line_count,
      total_quantity: row.total_quantity,
      total_sum: row.total_sum,
      total_vat: row.total_vat,
      total_weight_kg: row.total_weight_kg,
      device_total_sum: row.device_total_sum,
      prices_changed: row.prices_changed,
      lines: lines.rows.map(
        (l): WebhookOrderLine => ({
          position: l.position as number,
          product: refOf(l, "product") as WebhookRef,
          quantity: l.quantity as number,
          price_list: refOf(l, "price_list") as WebhookRef,
          discount_percent: l.discount_percent as string | null,
          unit_price: l.unit_price as string,
          discounted_unit_price: l.discounted_unit_price as string,
          sum: l.line_sum as string,
          vat_rate: l.vat_rate as string,
          vat: l.vat as string,
          weight_kg: l.weight_kg as string,
        }),
      ) as OrderWebhook["order"]["lines"],
    },
  };
}
