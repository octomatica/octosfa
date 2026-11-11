// HTTP of the orders in the admin (`/api/admin/v1`, task O.10, RFC-7 «Админка», ADR-0136): the list
// of a project with filters and the card of an order. «Повторить передачу» is the route of O.8
// (order-connector-routes.ts); the export to Excel is `POST …/exports` with `kind: orders`.
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import {
  type DirectoryRef,
  datesInOrder,
  type OrderCard,
  OrderFilterFields,
  type OrderListItem,
  type OrdersAdmin,
  type OrdersFailure,
} from "./admin.ts";

const FAILURES = (
  m: Messages,
): Record<OrdersFailure, [status: number, error: string, message: string]> => ({
  not_found: [404, "Not Found", m.common.notFound],
  forbidden: [403, "Forbidden", m.common.notForRole],
  invalid_cursor: [400, "Bad Request", `querystring/cursor ${m.common.notCursor}`],
  hidden_filter: [400, "Bad Request", `querystring/user_id: ${m.common.namesHidden}`],
});

function sendFailure(reply: FastifyReply, reason: OrdersFailure) {
  const [status, error, message] = FAILURES(messages())[reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const ProjectParams = z.object({ projectId: z.uuid() });
const OrderParams = ProjectParams.extend({ orderId: z.uuid() });

const OrderListQuery = z
  .object({
    ...OrderFilterFields,
    /** `next_cursor` of the previous page; the filters must stay the same. */
    cursor: z.string().min(1).max(500).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .refine(datesInOrder, { path: ["to"], error: () => messages().common.toBeforeFrom });

const OrderRef = z
  .object({ id: z.uuid(), external_code: z.string(), name: z.string() })
  .meta({ id: "OrderRef" });

const OrderPerson = z.object({ id: z.uuid(), name: z.string() }).meta({ id: "OrderPerson" });

const OrderTransfer = z
  .object({
    /** `null` — nothing to send: the connector was «None» when the order came. */
    status: z.enum(["pending", "sent", "failed"]).nullable(),
    attempts: z.number().int(),
    /** Short English text of the last failure (ADR-0134 п. 6). */
    error: z.string().nullable(),
    transferred_at: z.iso.datetime().nullable(),
    /** When the worker tries next; `null` — nothing scheduled. */
    next_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "OrderTransfer" });

const summaryShape = {
  id: z.uuid(),
  /** Number of the order in the project. */
  number: z.number().int(),
  accepted_at: z.iso.datetime(),
  delivery_date: z.iso.date(),
  /** Who sent it; «Staff member» while names are hidden from the observer. */
  author: OrderPerson,
  outlet: OrderRef,
  line_count: z.number().int(),
  total_quantity: z.number().int(),
  /** Server sums, decimal strings with a point. */
  total_sum: z.string(),
  total_vat: z.string(),
  currency: z.string(),
  /** Total the staff member saw on the phone. */
  device_total_sum: z.string().nullable(),
  /** «Prices changed»: the server total differs from the phone's (RFC-7, O-6). */
  prices_changed: z.boolean(),
  transfer: OrderTransfer,
};

const OrderSummary = z.object(summaryShape).meta({ id: "OrderSummary" });

const OrderListPage = z
  .object({ orders: z.array(OrderSummary), next_cursor: z.string().nullable() })
  .meta({ id: "OrderListPage" });

const OrderLine = z
  .object({
    /** Place in the order as sent, from 0. */
    position: z.number().int(),
    product: OrderRef,
    quantity: z.number().int(),
    price_list: OrderRef,
    discount_percent: z.string().nullable(),
    unit_price: z.string(),
    discounted_unit_price: z.string(),
    line_sum: z.string(),
    vat_rate: z.string(),
    vat: z.string(),
    weight_kg: z.string(),
  })
  .meta({ id: "OrderLine" });

const OrderFinalLine = z
  .object({
    position: z.number().int(),
    product: OrderRef,
    /** 0 — confirmed as not shipped. */
    quantity: z.number().int(),
    discount_percent: z.string().nullable(),
    unit_price: z.string(),
    line_sum: z.string(),
    vat: z.string(),
    weight_kg: z.string(),
  })
  .meta({ id: "OrderFinalLine" });

const OrderCardSchema = z
  .object({
    ...summaryShape,
    status: z.enum(["accepted"]),
    created_on_device_at: z.iso.datetime(),
    visit_id: z.uuid().nullable(),
    contract: OrderRef,
    counterparty: OrderRef.nullable(),
    warehouse: OrderRef,
    price_list: OrderRef,
    delivery_method: z.enum(["shipment", "pickup"]).nullable(),
    promo: OrderRef.nullable(),
    promo_participation: z.boolean(),
    discount_percent: z.string().nullable(),
    comment: z.string().nullable(),
    total_weight_kg: z.string(),
    lines: z.array(OrderLine),
    /** «Final lines» from the accounting system; empty until a connector returns them. */
    final_lines: z.array(OrderFinalLine),
    final_lines_at: z.iso.datetime().nullable(),
    /** The user may press «Retry transfer»: their role, and the connector is the webhook. */
    can_retry: z.boolean(),
  })
  .meta({ id: "OrderCard" });

const iso = (d: Date | null) => (d === null ? null : d.toISOString());
const ref = (r: DirectoryRef) => ({ id: r.id, external_code: r.externalCode, name: r.name });

const summary = (o: OrderListItem): z.infer<typeof OrderSummary> => ({
  id: o.id,
  number: o.number,
  accepted_at: o.acceptedAt.toISOString(),
  delivery_date: o.deliveryDate,
  author: o.author,
  outlet: ref(o.outlet),
  line_count: o.lineCount,
  total_quantity: o.totalQuantity,
  total_sum: o.totalSum,
  total_vat: o.totalVat,
  currency: o.currency,
  device_total_sum: o.deviceTotalSum,
  prices_changed: o.pricesChanged,
  transfer: {
    status: o.transfer.status,
    attempts: o.transfer.attempts,
    error: o.transfer.error,
    transferred_at: iso(o.transfer.transferredAt),
    next_at: iso(o.transfer.nextAt),
  },
});

const card = (o: OrderCard): z.infer<typeof OrderCardSchema> => ({
  ...summary(o),
  status: o.status,
  created_on_device_at: o.createdOnDeviceAt.toISOString(),
  visit_id: o.visitId,
  contract: ref(o.contract),
  counterparty: o.counterparty && ref(o.counterparty),
  warehouse: ref(o.warehouse),
  price_list: ref(o.priceList),
  delivery_method: o.deliveryMethod,
  promo: o.promo && ref(o.promo),
  promo_participation: o.promoParticipation,
  discount_percent: o.discountPercent,
  comment: o.comment,
  total_weight_kg: o.totalWeightKg,
  lines: o.lines.map((l) => ({
    position: l.position,
    product: ref(l.product),
    quantity: l.quantity,
    price_list: ref(l.priceList),
    discount_percent: l.discountPercent,
    unit_price: l.unitPrice,
    discounted_unit_price: l.discountedUnitPrice,
    line_sum: l.lineSum,
    vat_rate: l.vatRate,
    vat: l.vat,
    weight_kg: l.weightKg,
  })),
  final_lines: o.finalLines.map((l) => ({
    position: l.position,
    product: ref(l.product),
    quantity: l.quantity,
    discount_percent: l.discountPercent,
    unit_price: l.unitPrice,
    line_sum: l.lineSum,
    vat: l.vat,
    weight_kg: l.weightKg,
  })),
  final_lines_at: iso(o.finalLinesAt),
  can_retry: o.canRetry,
});

const RIGHTS =
  "Platform admin and the Project admin — every order of the project; a supervisor — the orders of their current subtree (another one is 404); the client observer — every order, read only, with «Staff member» for names when the project hides them (then `user_id` is 400). A project the user does not see — 404.";

export function orderAdminRoutes(service: OrdersAdmin, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    const common = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };

    app.get(
      "/projects/:projectId/orders",
      {
        preHandler: signedIn,
        schema: {
          summary: "Accepted orders of a project, newest first, a page at a time (task O.10)",
          description: RIGHTS,
          params: ProjectParams,
          querystring: OrderListQuery,
          response: { 200: OrderListPage, 400: ErrorResponse, ...common },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const result = await service.list(currentUser(request), request.params.projectId, {
          from: q.from,
          to: q.to,
          outlet: q.outlet,
          userId: q.user_id,
          transfer: q.transfer_status,
          cursor: q.cursor,
          limit: q.limit,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        return { orders: result.value.orders.map(summary), next_cursor: result.value.nextCursor };
      },
    );

    app.get(
      "/projects/:projectId/orders/:orderId",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "The card of an order: header, lines, final lines, sums, «prices changed» and the transfer (task O.10)",
          description: RIGHTS,
          params: OrderParams,
          response: { 200: OrderCardSchema, ...common },
        },
      },
      async (request, reply) => {
        const { projectId, orderId } = request.params;
        const result = await service.get(currentUser(request), projectId, orderId);
        if (!result.ok) return sendFailure(reply, result.reason);
        return card(result.value);
      },
    );
  };
}
