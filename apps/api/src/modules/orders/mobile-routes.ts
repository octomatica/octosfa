// HTTP of `orders` under the mobile prefix (`/api/mobile/v1`): accepting an order (task O.7, RFC-7
// «Приём заказа на сервере», ADR-0132).
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import { SyncOrder, syncOrderRecord } from "../sync/index.ts";
import { ORDER_REJECTION_CODES } from "./accept.ts";
import type { OrderAcceptService } from "./accept-service.ts";

/** Lines of one order at most: the catalog of a project is a few thousand SKU. */
export const ORDER_MAX_LINES = 1000;

/** Money as a decimal string, as the phone computes it (ADR-0129 п. 1). */
const AMOUNT = z.string().regex(/^\d{1,14}(\.\d{1,4})?$/);

/** A discount as typed: 0–99 in steps of 0.5, `.` or `,`; checked by the server (spec §11.3). */
const DISCOUNT = z.string().max(10);

const OrderParams = z.object({ projectId: z.uuid(), orderId: z.uuid() });

const OrderLineUpload = z
  .object({
    product_id: z.uuid(),
    /** Whole units; 0 or less is refused with a line error (422). */
    quantity: z.number().int().min(-1_000_000).max(1_000_000),
    /** The price list of the line (spec §8); the price comes from the server. */
    price_list_id: z.uuid(),
    /** Line discount, %; missing, empty or 0 — none; ignored while discounts are off. */
    discount_percent: DISCOUNT.nullish(),
  })
  .meta({ id: "OrderLineUpload" });

const OrderUpload = z
  .object({
    outlet_id: z.uuid(),
    /** The visit the order was made from, if any (scenario O-7); not checked, it may come later. */
    visit_id: z.uuid().nullish(),
    contract_id: z.uuid(),
    /** Ignored while the warehouse is locked and the contract has one (spec §4 `allowStockEdit`). */
    warehouse_id: z.uuid(),
    /** Ignored while the price list is locked: the contract's (spec §4 `allowPriceTypeEdit`). */
    price_list_id: z.uuid(),
    /** `YYYY-MM-DD`: from tomorrow to +365 days by the project's time zone, not a day off. */
    delivery_date: z.string().max(10),
    /** Required while delivery methods are on, ignored while off. */
    delivery_method: z.enum(["shipment", "pickup"]).nullish(),
    /** Yes/no «participates in a promotion» (spec §12.1); ignored while promos are on. */
    promo_participation: z.boolean().optional(),
    /** A promo of the outlet; ignored while promos are off. */
    promo_id: z.uuid().nullish(),
    /** Order discount, %; ignored while discounts are off. */
    discount_percent: DISCOUNT.nullish(),
    /** Trimmed; blank — none; at most 1000 characters. */
    comment: z.string().max(10_000).nullish(),
    /** When the draft was created on the device, RFC 3339 with an offset. */
    created_on_device_at: z.iso.datetime({ offset: true }),
    /** The total the staff member saw; a different total of the server marks «prices changed». */
    device_total_sum: AMOUNT.nullish(),
    /** In the order shown to the staff member. Prices and sums are not sent (spec §11.6). */
    lines: z.array(OrderLineUpload).min(1).max(ORDER_MAX_LINES),
  })
  .meta({ id: "OrderUpload" });

const OrderFieldError = z
  .object({
    /** Field of the order or of its line: `delivery_date`, `price_list_id`, `quantity`… */
    field: z.string(),
    /** Index of the line in `lines` as sent; `null` — a field of the order. */
    line: z.number().int().nullable(),
    /**
     * Why: `unknown`, `not_assigned`, `inactive`, `not_future`, `too_late`, `invalid`, `closed`,
     * `required`, `too_long`, `not_configured`, `duplicate`, `not_positive`, `no_price`, `too_large`;
     * new reasons may come, show an unknown one as a generic error.
     */
    code: z.string(),
  })
  .meta({ id: "OrderFieldError" });

/**
 * 422 of `PUT /orders/{uuid}` (RFC-7, spec §12.2): the order is refused for good. `code` names the
 * message: `delivery_date_not_future`, `delivery_date_closed`, `contract_inactive`, `no_price` or
 * `validation` for everything else; `errors` lists every reason by field and line. Fix the draft
 * and send it as a new order with a new UUID.
 */
const OrderRejected = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(ORDER_REJECTION_CODES),
    errors: z.array(OrderFieldError),
  })
  .meta({ id: "OrderRejected" });

/**
 * 409 of `PUT /orders/{uuid}`: the UUID is an order with another body, of another user or of
 * another project. Refused for good.
 */
const OrderConflict = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(["conflict"]),
  })
  .meta({ id: "OrderConflict" });

/**
 * 403 of `PUT /orders/{uuid}`. With `code: orders_not_allowed` — orders are off in the project or
 * the user may not create them (ADR-0127 п. 3): this order is refused for good, the session goes
 * on. Without `code` — no access to the project at all, as on every mobile route.
 */
const OrderForbidden = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(["orders_not_allowed"]).optional(),
  })
  .meta({ id: "OrderForbidden" });

export function mobileRoutes(service: OrderAcceptService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    // Orders in the queue leave before the data is cleared (RFC-7 «Выход пользователя»): an
    // upload-only token of a deactivated user is accepted, as for visits (ADR-0038).
    const outbox = auth.guard("mobile", { outbox: true });

    app.put(
      "/projects/:projectId/orders/:orderId",
      {
        preHandler: outbox,
        schema: {
          summary:
            "Send an order (field worker with «Может создавать заказы», RFC-7); repeating it with the same body is safe. 201 — accepted, 200 — already accepted (the order as it is now)",
          description:
            "The server checks the order and prices it by its own catalog at this moment (spec §11.6): the answer carries the number and the sums of the server; a total other than `device_total_sum` is accepted and marked `prices_changed`. Fields of switches that are off in the project are ignored.",
          params: OrderParams,
          body: OrderUpload,
          response: {
            200: SyncOrder,
            201: SyncOrder,
            400: ErrorResponse,
            401: ErrorResponse,
            403: OrderForbidden,
            409: OrderConflict,
            422: OrderRejected,
          },
        },
      },
      async (request, reply) => {
        const { projectId, orderId } = request.params;
        const b = request.body;
        const lower = (id: string | null | undefined) => id?.toLowerCase() ?? null;
        const result = await service.accept(
          currentUser(request),
          projectId,
          orderId,
          {
            outletId: b.outlet_id.toLowerCase(),
            visitId: lower(b.visit_id),
            contractId: b.contract_id.toLowerCase(),
            warehouseId: b.warehouse_id.toLowerCase(),
            priceListId: b.price_list_id.toLowerCase(),
            deliveryDate: b.delivery_date,
            deliveryMethod: b.delivery_method ?? null,
            promoParticipation: b.promo_participation ?? false,
            promoId: lower(b.promo_id),
            discountPercent: b.discount_percent ?? null,
            comment: b.comment ?? null,
            createdOnDeviceAt: b.created_on_device_at,
            deviceTotalSum: b.device_total_sum ?? null,
            lines: b.lines.map((l) => ({
              productId: l.product_id.toLowerCase(),
              quantity: l.quantity,
              priceListId: l.price_list_id.toLowerCase(),
              discountPercent: l.discount_percent ?? null,
            })),
          },
          request.log,
        );
        if (result.ok) {
          return reply.code(result.created ? 201 : 200).send(syncOrderRecord(result.order));
        }
        switch (result.reason) {
          case "no_access":
            return reply
              .code(403)
              .send({ statusCode: 403, error: "Forbidden", message: "No access to the project" });
          case "orders_not_allowed":
            return reply.code(403).send({
              statusCode: 403,
              error: "Forbidden",
              message: "Orders are off for you in this project",
              code: "orders_not_allowed",
            });
          case "conflict":
            return reply.code(409).send({
              statusCode: 409,
              error: "Conflict",
              message: "The order id is taken by another order",
              code: "conflict",
            });
          case "rejected":
            return reply.code(422).send({
              statusCode: 422,
              error: "Unprocessable Entity",
              message: "The order is rejected",
              code: result.code,
              errors: result.errors,
            });
        }
      },
    );
  };
}
