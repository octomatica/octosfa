// Accepting an order from the phone (task O.7, RFC-7 «Приём заказа на сервере», ADR-0132):
// `PUT /projects/{projectId}/orders/{uuid}`, idempotent by the UUID and the hash of the body. One
// transaction of the sfa_app pool with the project context; `lockChangeSeq` first, so acceptances
// of a project and the imports of its directories go one after the other and a repeat of the same
// order waits for the first and finds it. With the webhook connector the order is `pending` and due
// for the worker in the same transaction (task O.8, ADR-0134 п. 3), and so is the event of the
// report marts `order_accepted` (task O.16, ADR-0140 п. 1).
import { zonedDate } from "@sfa/config";
import {
  type AppDatabase,
  and,
  contract,
  eq,
  inArray,
  lockChangeSeq,
  outletClosedDay,
  priceList,
  productPrice,
  promo,
  promoOutlet,
  salesOrder,
  salesOrderLine,
  sql,
  type Transaction,
  warehouse,
} from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { type CurrentUser, mobileContext } from "../auth/index.ts";
import type { OrderCatalog, VisitOutlets } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { SyncPlans } from "../plans/index.ts";
import type { ProjectSettings } from "../projects/index.ts";
import { reportsOutbox } from "../reports/index.ts";
import {
  checkOrder,
  type OrderFacts,
  type OrderFieldError,
  type OrderInput,
  type OrderRejectionCode,
  orderContentHash,
  type PricedOrder,
  priceKey,
} from "./accept.ts";
import { transferOnAccept } from "./order-connector.ts";
import { findOrder, type SyncOrderRow } from "./sync.ts";

export interface OrderAcceptDeps {
  appDb: AppDatabase;
  settings: Pick<ProjectSettings, "orderAcceptSettings" | "nextOrderNumber">;
  catalog: Pick<OrderCatalog, "products">;
  outlets: Pick<VisitOutlets, "find" | "wasAssigned">;
  plans: Pick<SyncPlans, "windowStart" | "outletIds">;
  configs: Pick<ConfigDocuments, "currentCurrency">;
  now(): Date;
}

export type AcceptResult =
  | { ok: true; created: boolean; order: SyncOrderRow }
  /** Not a mobile member of the project: 403 without a code, as every mobile route. */
  | { ok: false; reason: "no_access" }
  /** Orders are off in the project, or the user may not create them (ADR-0127 п. 3). */
  | { ok: false; reason: "orders_not_allowed" }
  /** The UUID is an order of another body, another user or another project. */
  | { ok: false; reason: "conflict" }
  | { ok: false; reason: "rejected"; code: OrderRejectionCode; errors: OrderFieldError[] };

/** The UUID is taken by an order of another project, invisible under RLS: roll back the number. */
class TakenElsewhere extends Error {}

const project = sql`sfa_current_project_id()`;

export class OrderAcceptService {
  private readonly deps: OrderAcceptDeps;

  constructor(deps: OrderAcceptDeps) {
    this.deps = deps;
  }

  async accept(
    user: CurrentUser,
    projectId: string,
    orderId: string,
    input: OrderInput,
    log: FastifyBaseLogger,
  ): Promise<AcceptResult> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return { ok: false, reason: "no_access" };
    const id = orderId.toLowerCase();
    const hash = orderContentHash(input);
    let result: AcceptResult;
    try {
      result = await this.deps.appDb.withContext(ctx, async (tx): Promise<AcceptResult> => {
        await lockChangeSeq(tx, projectId);
        const [existing] = await tx
          .select({ userId: salesOrder.userId, contentHash: salesOrder.contentHash })
          .from(salesOrder)
          .where(and(sql`${salesOrder.projectId} = ${project}`, eq(salesOrder.id, id)));
        if (existing) {
          if (existing.userId !== ctx.userId || existing.contentHash !== hash) {
            return { ok: false, reason: "conflict" };
          }
          const order = await findOrder(tx, id);
          if (!order) throw new Error(`order ${id} vanished`);
          return { ok: true, created: false, order };
        }
        const settings = await this.deps.settings.orderAcceptSettings(tx, projectId, ctx.userId);
        if (!settings) throw new Error(`project ${projectId} not visible in its context`);
        if (!settings.canOrder || settings.vatRate === null) {
          return { ok: false, reason: "orders_not_allowed" };
        }
        const now = this.deps.now();
        const facts = await this.facts(tx, projectId, ctx.userId, input, settings.timezone, now);
        const checked = checkOrder(input, facts, { ...settings, vatRate: settings.vatRate });
        if (!checked.ok) {
          return { ok: false, reason: "rejected", code: checked.code, errors: checked.errors };
        }
        const number = await this.deps.settings.nextOrderNumber(tx, projectId);
        // The hand-over is scheduled in the same transaction (ADR-0132 п. 8, ADR-0134 п. 3): with
        // the webhook the order is `pending` and due now, the worker picks it up from the table.
        await insertOrder(
          tx,
          { id, tenantId: ctx.tenantId, projectId, userId: ctx.userId },
          {
            number,
            hash,
            acceptedAt: now,
            order: checked.order,
            transfer: await transferOnAccept(tx),
          },
        );
        // The marts of the order (task O.16, ADR-0140 п. 1): a repeat writes nothing, as it is
        // answered above before this point.
        await reportsOutbox.enqueue(tx, { kind: "order_accepted", orderId: id });
        const order = await findOrder(tx, id);
        if (!order) throw new Error(`order ${id} vanished`);
        return { ok: true, created: true, order };
      });
    } catch (err) {
      if (err instanceof TakenElsewhere) return { ok: false, reason: "conflict" };
      throw err;
    }
    const fields = { order_id: id, project_id: projectId, user_id: user.id };
    if (result.ok && result.created) {
      const o = result.order;
      log.info(
        { ...fields, number: o.number, lines: o.lineCount, prices_changed: o.pricesChanged },
        "orders.accepted",
      );
    } else if (!result.ok && result.reason !== "no_access") {
      log.info(
        {
          ...fields,
          reason: result.reason,
          ...(result.reason === "rejected" && { code: result.code }),
        },
        "orders.rejected",
      );
    }
    return result;
  }

  /** What the checks need, read in the order's transaction (ADR-0132 п. 3). */
  private async facts(
    tx: Transaction,
    projectId: string,
    userId: string,
    input: OrderInput,
    timezone: string,
    now: Date,
  ): Promise<OrderFacts> {
    const today = zonedDate(now, timezone);
    const outlet = await this.deps.outlets.find(tx, input.outletId);
    const inScope =
      outlet !== undefined &&
      ((await this.deps.outlets.wasAssigned(tx, input.outletId, userId)) ||
        (
          await this.deps.plans.outletIds(tx, [userId], this.deps.plans.windowStart(timezone, now))
        ).includes(input.outletId));

    const [found] = await tx
      .select({
        outletId: contract.outletId,
        active: contract.active,
        priceListId: contract.priceListId,
        warehouseId: contract.warehouseId,
      })
      .from(contract)
      .where(and(sql`${contract.projectId} = ${project}`, eq(contract.id, input.contractId)));
    const ownContract = found && found.outletId === input.outletId ? found : undefined;

    const priceListIds = [
      ...new Set([
        input.priceListId,
        ...input.lines.map((l) => l.priceListId),
        ...(ownContract ? [ownContract.priceListId] : []),
      ]),
    ];
    const priceLists = await tx
      .select({ id: priceList.id })
      .from(priceList)
      .where(
        and(
          sql`${priceList.projectId} = ${project}`,
          eq(priceList.active, true),
          inArray(priceList.id, priceListIds),
        ),
      );
    const warehouseIds = [
      ...new Set([
        input.warehouseId,
        ...(ownContract?.warehouseId ? [ownContract.warehouseId] : []),
      ]),
    ];
    const warehouses = await tx
      .select({ id: warehouse.id })
      .from(warehouse)
      .where(
        and(
          sql`${warehouse.projectId} = ${project}`,
          eq(warehouse.active, true),
          inArray(warehouse.id, warehouseIds),
        ),
      );

    const productIds = [...new Set(input.lines.map((l) => l.productId))];
    const products = await this.deps.catalog.products(tx, productIds);
    const prices = await tx
      .select({
        priceListId: productPrice.priceListId,
        productId: productPrice.productId,
        price: productPrice.price,
      })
      .from(productPrice)
      .where(
        and(
          sql`${productPrice.projectId} = ${project}`,
          eq(productPrice.active, true),
          inArray(productPrice.productId, productIds),
          inArray(productPrice.priceListId, priceListIds),
        ),
      );

    const closedDays =
      /^\d{4}-\d{2}-\d{2}$/.test(input.deliveryDate) && isDate(input.deliveryDate)
        ? (
            await tx
              .select({ day: outletClosedDay.day })
              .from(outletClosedDay)
              .where(
                and(
                  sql`${outletClosedDay.projectId} = ${project}`,
                  eq(outletClosedDay.outletId, input.outletId),
                  eq(outletClosedDay.active, true),
                  eq(outletClosedDay.day, input.deliveryDate),
                ),
              )
          ).map((r) => r.day)
        : [];

    let promoValid = false;
    if (input.promoId !== null) {
      // Valid on some day between the day the order was made on the device and today: an order
      // made offline in the last days of a promo keeps it (ADR-0132 п. 3).
      const madeOn = zonedDate(new Date(input.createdOnDeviceAt), timezone);
      const from = madeOn < today ? madeOn : today;
      const rows = await tx
        .select({ id: promo.id })
        .from(promo)
        .innerJoin(
          promoOutlet,
          and(eq(promoOutlet.promoId, promo.id), eq(promoOutlet.outletId, input.outletId)),
        )
        .where(
          and(
            sql`${promo.projectId} = ${project}`,
            eq(promo.id, input.promoId),
            eq(promo.active, true),
            eq(promoOutlet.active, true),
            sql`${promo.startsOn} <= ${today}::date`,
            sql`${promo.endsOn} >= ${from}::date`,
          ),
        );
      promoValid = rows.length > 0;
    }

    return {
      outletExists: outlet !== undefined,
      outletInScope: inScope,
      contract: ownContract,
      priceLists: new Set(priceLists.map((r) => r.id)),
      warehouses: new Set(warehouses.map((r) => r.id)),
      products,
      prices: new Map(prices.map((p) => [priceKey(p.priceListId, p.productId), p.price])),
      closedDays,
      promoValid,
      today,
      currency: await this.deps.configs.currentCurrency(tx, projectId),
    };
  }
}

/** A calendar date that exists (`2026-02-30` does not): Postgres would refuse it as `date`. */
function isDate(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

async function insertOrder(
  tx: Transaction,
  ids: { id: string; tenantId: string; projectId: string; userId: string },
  data: {
    number: number;
    hash: string;
    acceptedAt: Date;
    order: PricedOrder;
    transfer: Awaited<ReturnType<typeof transferOnAccept>>;
  },
): Promise<void> {
  const { order } = data;
  const inserted = await tx
    .insert(salesOrder)
    .values({
      ...ids,
      number: data.number,
      outletId: order.outletId,
      visitId: order.visitId,
      contractId: order.contractId,
      warehouseId: order.warehouseId,
      priceListId: order.priceListId,
      deliveryDate: order.deliveryDate,
      deliveryMethod: order.deliveryMethod,
      promoId: order.promoId,
      promoParticipation: order.promoParticipation,
      discountPercent: order.discountPercent,
      comment: order.comment,
      currency: order.currency,
      lineCount: order.lineCount,
      totalQuantity: order.totalQuantity,
      totalSum: order.totalSum,
      totalVat: order.totalVat,
      totalWeightKg: order.totalWeightKg,
      deviceTotalSum: order.deviceTotalSum,
      pricesChanged: order.pricesChanged,
      contentHash: data.hash,
      createdOnDeviceAt: order.createdOnDeviceAt,
      // The clock of «today» of the checks; stream `orders` counts its 90 days from it.
      acceptedAt: data.acceptedAt,
      ...data.transfer,
    })
    .onConflictDoNothing({ target: salesOrder.id })
    .returning({ id: salesOrder.id });
  if (inserted.length === 0) throw new TakenElsewhere();
  await tx.insert(salesOrderLine).values(
    order.lines.map((l) => ({
      tenantId: ids.tenantId,
      projectId: ids.projectId,
      orderId: ids.id,
      position: l.position,
      productId: l.productId,
      quantity: l.quantity,
      priceListId: l.priceListId,
      discountPercent: l.discountPercent,
      unitPrice: l.unitPrice,
      discountedUnitPrice: l.discountedUnitPrice,
      lineSum: l.lineSum,
      vatRate: l.vatRate,
      vat: l.vat,
      weightKg: l.weightKg,
    })),
  );
}
