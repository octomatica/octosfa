// HTTP of `sync` under the mobile prefix (`/api/mobile/v1`): pull and config (ADR-0019); both
// refuse an app older than the minimum version with 426 (ADR-0044).
import type { FastifyReply, FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse, mobileContext } from "../auth/index.ts";
import type {
  SyncAssortmentRow,
  SyncOutletRow,
  SyncProductListRow,
  SyncProductRow,
} from "../catalog/index.ts";
import type {
  SyncNamedRow,
  SyncOrderRow,
  SyncOutletOrderDataRow,
  SyncPriceRow,
  SyncProductGroupRow,
  SyncStockRow,
} from "../orders/index.ts";
import type { SyncPlanRow } from "../plans/index.ts";
import type { SyncLastPriceRow } from "../reports/index.ts";
import type { SyncTaskRow } from "../tasks/index.ts";
import {
  APP_VERSION_HEADER,
  AppUpdateRequired,
  appVersionHeaders,
  clientVersion,
  isOutdated,
  SCHEMA_VERSION_HEADER,
  sendUpdateRequired,
} from "./app-version.ts";
import { DEVICE_TIME_HEADER, noteDeviceTime, optionalDeviceTime } from "./device-time.ts";
import type { StreamPage, SyncService, SyncTeamRow, TeamStatus } from "./service.ts";

const ProjectParams = z.object({ projectId: z.uuid() });
const ConfigParams = z.object({
  projectId: z.uuid(),
  version: z.coerce.number().int().min(1).max(2_147_483_647),
});

const StreamCursor = z
  .object({
    /** From `next_cursor` of the previous page; `null` or missing — from the beginning. */
    cursor: z.string().nullish(),
  })
  .meta({ id: "SyncStreamCursor" });

const SyncPullRequest = z
  .object({
    /**
     * Streams to pull, each with its cursor. An unknown stream is a contract error (400); later
     * slices add streams as new optional properties (ADR-0019 п. 7).
     */
    // Nullish, not optional: the Dart generator takes an optional `$ref` for a required field.
    // `null` is the same as missing — the stream is not requested.
    streams: z
      .strictObject({
        outlets: StreamCursor.nullish(),
        products: StreamCursor.nullish(),
        product_lists: StreamCursor.nullish(),
        outlet_assortment: StreamCursor.nullish(),
        plans: StreamCursor.nullish(),
        tasks: StreamCursor.nullish(),
        /** A supervisor's team (ADR-0056 п. 2) with `team: true`; otherwise it comes empty. */
        team: StreamCursor.nullish(),
        /** Last prices of the user's outlets (ADR-0068) while the project's `price_hint` is on. */
        last_prices: StreamCursor.nullish(),
        /**
         * Order streams (RFC-7 «Синхронизация вниз», ADR-0131): empty while `settings.orders.enabled`
         * is false. Ask for all of them together.
         */
        product_groups: StreamCursor.nullish(),
        price_lists: StreamCursor.nullish(),
        prices: StreamCursor.nullish(),
        warehouses: StreamCursor.nullish(),
        stock: StreamCursor.nullish(),
        outlet_order_data: StreamCursor.nullish(),
        orders: StreamCursor.nullish(),
      })
      .meta({ id: "SyncPullStreams" }),
    /**
     * true — the app shows a supervisor's team (ADR-0056 п. 1): a supervisor's `outlets`, `plans`
     * and `tasks` then cover the team, stream `team` is filled and `team_status` comes. Send it on
     * every pull, whatever streams it asks for: a pull without it has the scope of the user alone,
     * and switching between the two gives `scope_changed`. Ignored for a field worker.
     */
    team: z.boolean().nullish(),
  })
  .meta({ id: "SyncPullRequest" });

const SyncOutlet = z
  .object({
    id: z.uuid(),
    external_code: z.string(),
    name: z.string(),
    /** Name for customers (RFC-7 «Данные»): the order PDF; `null` — use `name`. */
    public_name: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    region: z.string().nullable(),
    chain: z.string().nullable(),
    channel: z.string().nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    /** Empty: the radius of the visit template applies (RFC-2 `gps.radius_m`). */
    geofence_radius_m: z.number().int().nullable(),
    /** IANA time zone of the outlet (ADR-0003). */
    timezone: z.string(),
    /** Values of the extra fields by attribute key. */
    attributes: z.record(z.string(), z.string()),
    /** false — deactivated: keep it for visits already made, offer no new ones. */
    active: z.boolean(),
    /**
     * true — the user's own outlet (their assignment or planned visit): a visit can start only
     * here. false — only a supervisor's team outlet: for tasks and the team's plan (ADR-0056 п. 3).
     */
    own: z.boolean(),
  })
  .meta({ id: "SyncOutlet" });

/** A page of a stream; `scope_changed` explains what changed the scope of this stream. */
const streamPageSchema = <T extends z.ZodType>(records: T, id: string, scope: string) =>
  z
    .object({
      records: z.array(records),
      /** Cursor of the next request; `null` only with `scope_changed`. */
      next_cursor: z.string().nullable(),
      /** true — request again with `next_cursor`. */
      has_more: z.boolean(),
      scope_changed: z.boolean().meta({ description: scope }),
    })
    .meta({ id });

const SyncOutletsPage = streamPageSchema(
  SyncOutlet,
  "SyncOutletsPage",
  "true — the cursor no longer fits (assignments changed, the plan or, for a supervisor, the team; or the stream format, e.g. version 2 added `public_name`): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local outlets that did not come (ADR-0019 п. 4, ADR-0056 п. 3).",
);

const SyncProduct = z
  .object({
    id: z.uuid(),
    external_code: z.string(),
    name: z.string(),
    brand: z.string().nullable(),
    category: z.string().nullable(),
    /** Values of the extra fields by attribute key (ADR-0026 п. 2). */
    attributes: z.record(z.string(), z.string()),
    /** Weight of one unit, kg, decimal string (`0.5`, `0.000`): order weight; 0 — not known. */
    weight_kg: z.string(),
    /** VAT rate of the SKU, %, decimal string; `null` — `settings.orders.vat_rate` (ADR-0127 п. 5). */
    vat_rate: z.string().nullable(),
    /** false — deactivated: drop it from lists and assortment on the device (ADR-0030 п. 3). */
    active: z.boolean(),
  })
  .meta({ id: "SyncProduct" });

const SyncProductsPage = streamPageSchema(
  SyncProduct,
  "SyncProductsPage",
  "true — the cursor no longer fits (the stream format changed, e.g. version 2 added `weight_kg` and `vat_rate`): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local SKU that did not come (ADR-0019 п. 4).",
);

const SyncProductList = z
  .object({
    id: z.uuid(),
    /** What `repeat.product_list` of the visit config refers to. */
    key: z.string(),
    name: z.string(),
    kind: z.enum(["static", "matrix"]),
    active: z.boolean(),
    /**
     * `static`: SKU of the list, the whole set — replace the stored one; inactive SKU (stream
     * `products`) are dropped on the device. `matrix`: empty, the SKU are in `outlet_assortment`.
     */
    product_ids: z.array(z.uuid()),
  })
  .meta({ id: "SyncProductList" });

const SyncProductListsPage = streamPageSchema(
  SyncProductList,
  "SyncProductListsPage",
  "true — the cursor no longer fits (the current config version refers to other lists, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local lists that did not come (ADR-0031). Apply pages of the SKU streams only together with the config version of the same response (ADR-0031 п. 1).",
);

const SyncOutletAssortment = z
  .object({
    id: z.uuid(),
    list_id: z.uuid(),
    outlet_id: z.uuid(),
    product_id: z.uuid(),
    /** false — the SKU left the assortment of the outlet: delete the row on the device. */
    active: z.boolean(),
  })
  .meta({ id: "SyncOutletAssortment" });

const SyncOutletAssortmentPage = streamPageSchema(
  SyncOutletAssortment,
  "SyncOutletAssortmentPage",
  "true — the cursor no longer fits (assignments changed, the current config version refers to other lists, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local rows that did not come (ADR-0031).",
);

const SyncPlannedVisit = z
  .object({
    id: z.uuid(),
    /** Whose planned visit: the user, or for a supervisor a member of the team (ADR-0056 п. 4). */
    user_id: z.uuid(),
    outlet_id: z.uuid(),
    /**
     * Calendar day `YYYY-MM-DD` of the visit in the outlet's time zone (ADR-0036 п. 1). A plain
     * string, not `format: date`: a day is not an instant and must not shift with the device zone.
     */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Template of the planned visit; `null` — chosen by `applies_to` (ADR-0039 п. 3). */
    template_key: z.string().nullable(),
    /** Order in the day; `null` — after the ordered ones. */
    position: z.number().int().nullable(),
    /** false — removed from the plan: delete it on the device. */
    active: z.boolean(),
  })
  .meta({ id: "SyncPlannedVisit" });

const SyncPlansPage = streamPageSchema(
  SyncPlannedVisit,
  "SyncPlansPage",
  "true — the cursor no longer fits (an outlet of the plan was deactivated or returned, a supervisor's team changed, or the stream format changed): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local planned visits that did not come (ADR-0041 п. 2).",
);

/** A task as the phone keeps it: the record of stream `tasks` and the answer of `PUT`/`PATCH`. */
export const SyncTask = z
  .object({
    id: z.uuid(),
    assignee_id: z.uuid(),
    author_id: z.uuid(),
    outlet_id: z.uuid(),
    /** Calendar day `YYYY-MM-DD` in the project's time zone: a plain string, not `format: date`. */
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** End of `due_date` in the project's time zone: an open task is overdue from this moment on. */
    expires_at: z.iso.datetime(),
    description: z.string(),
    photo_required: z.boolean(),
    /** `open` — to do (overdue after `expires_at`); `done` — closed by a visit; `cancelled`. */
    status: z.enum(["open", "done", "cancelled"]),
    /** Server time of the result that closed the task; with `done`. */
    done_at: z.iso.datetime().nullable(),
    example_photo_id: z.uuid().nullable(),
    /** true — the example photo file can be downloaded by `GET …/example-photo`. */
    example_photo_uploaded: z.boolean(),
  })
  .meta({ id: "SyncTask" });

export const syncTaskRecord = (t: SyncTaskRow) => ({
  id: t.id,
  assignee_id: t.assigneeId,
  author_id: t.authorId,
  outlet_id: t.outletId,
  due_date: t.dueDate,
  expires_at: t.expiresAt.toISOString(),
  description: t.description,
  photo_required: t.photoRequired,
  status: t.status,
  done_at: t.doneAt?.toISOString() ?? null,
  example_photo_id: t.examplePhotoId,
  // A deleted example (retention, ADR-0086) is gone for the phone too.
  example_photo_uploaded: t.examplePhotoUploadedAt !== null && t.examplePhotoDeletedAt === null,
});

const SyncTasksPage = streamPageSchema(
  SyncTask,
  "SyncTasksPage",
  "true — the cursor no longer fits (the project's time zone changed, a supervisor's team changed, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local tasks that did not come (ADR-0054 п. 6). Tasks due before yesterday of the project are not sent; hide an open task from its `expires_at` on. A supervisor also gets the tasks of the team, set by anyone (ADR-0056 п. 4).",
);

const SyncLastPrice = z
  .object({
    outlet_id: z.uuid(),
    product_id: z.uuid(),
    /** The per-SKU `money` question the price answered; a record is one per outlet, SKU and key. */
    question_key: z.string(),
    /** Decimal as answered, e.g. `4.99`; the currency is the config's `currency`. */
    value: z.string(),
    /**
     * Day `YYYY-MM-DD` of the visit in the outlet's time zone: a plain string, not `format: date`.
     * Show no hint older than 90 days counting today, whatever the stream brought.
     */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** false — no answer left in the last 90 days (a visit was corrected): delete it on the device. */
    active: z.boolean(),
  })
  .meta({ id: "SyncLastPrice" });

const SyncLastPricesPage = streamPageSchema(
  SyncLastPrice,
  "SyncLastPricesPage",
  "true — the cursor no longer fits (the project's `price_hint` was turned on or off, the user's own outlets changed, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local last prices that did not come (ADR-0068). With `price_hint` off the stream is always empty.",
);

const lastPriceRecord = (r: SyncLastPriceRow) => ({
  outlet_id: r.outletId,
  product_id: r.productId,
  question_key: r.questionKey,
  value: r.value,
  date: r.visitDate,
  active: r.active,
});

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Decimal string as stored (`120.5000`): money, VAT rates, discounts, weight (ADR-0128 п. 3). */
const DECIMAL = z.string().regex(/^\d+(\.\d+)?$/);

/** What turning orders on or off and the stream format do to an order stream (ADR-0131 п. 2). */
const ORDERS_SCOPE =
  "true — the cursor no longer fits (orders were turned on or off for the user: the project's switch or «Может создавать заказы»; or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local records that did not come. While `settings.orders.enabled` is false the stream is always empty.";

const SyncProductGroup = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** `null` — a root group. */
    parent_id: z.uuid().nullable(),
    /** Order among siblings; `null` — after the numbered ones, by name (spec §5.2). */
    sort_index: z.number().int().nullable(),
    /** false — deactivated: drop it, its children are reattached by their own records. */
    active: z.boolean(),
    /** SKU of the group, the whole set — replace the stored one. A SKU can be in several groups. */
    product_ids: z.array(z.uuid()),
  })
  .meta({ id: "SyncProductGroup" });

const SyncProductGroupsPage = streamPageSchema(
  SyncProductGroup,
  "SyncProductGroupsPage",
  ORDERS_SCOPE,
);

const SyncPriceList = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** false — deactivated: offer it no more; its prices come deactivated too. */
    active: z.boolean(),
  })
  .meta({ id: "SyncPriceList" });

const SyncPriceListsPage = streamPageSchema(SyncPriceList, "SyncPriceListsPage", ORDERS_SCOPE);

const SyncPrice = z
  .object({
    id: z.uuid(),
    price_list_id: z.uuid(),
    product_id: z.uuid(),
    /** Unit price with VAT, decimal string; the currency is the config's `currency`. */
    price: DECIMAL,
    /** false — no price any more: the SKU is unavailable under this price list. */
    active: z.boolean(),
  })
  .meta({ id: "SyncPrice" });

const SyncPricesPage = streamPageSchema(SyncPrice, "SyncPricesPage", ORDERS_SCOPE);

const SyncWarehouse = z
  .object({
    id: z.uuid(),
    name: z.string(),
    active: z.boolean(),
  })
  .meta({ id: "SyncWarehouse" });

const SyncWarehousesPage = streamPageSchema(SyncWarehouse, "SyncWarehousesPage", ORDERS_SCOPE);

const SyncStock = z
  .object({
    id: z.uuid(),
    warehouse_id: z.uuid(),
    product_id: z.uuid(),
    /** Whole units, ≥ 0. */
    quantity: z.number().int().min(0),
    /** Server time of the import that last changed it. */
    updated_at: z.iso.datetime(),
    /** false — no stock record any more at this warehouse. */
    active: z.boolean(),
  })
  .meta({ id: "SyncStock" });

const SyncStockPage = streamPageSchema(SyncStock, "SyncStockPage", ORDERS_SCOPE);

const SyncContractPriceRule = z
  .object({
    /** Exactly one of `product_id` and `group_id`; a SKU rule beats a group rule (spec §8). */
    product_id: z.uuid().nullable(),
    group_id: z.uuid().nullable(),
    price_list_id: z.uuid(),
  })
  .meta({ id: "SyncContractPriceRule" });

const SyncContract = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** false — hidden from the picker; a draft that chose it treats it as gone (spec §7.3). */
    active: z.boolean(),
    counterparty_id: z.uuid(),
    counterparty_name: z.string(),
    /** Default price list. */
    price_list_id: z.uuid(),
    /** Default warehouse; `null` — none. */
    warehouse_id: z.uuid().nullable(),
    /** Individual prices of the contract (spec §2), active ones. */
    price_rules: z.array(SyncContractPriceRule),
  })
  .meta({ id: "SyncContract" });

const SyncPromo = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** `YYYY-MM-DD`, both inclusive. */
    starts_on: DAY,
    ends_on: DAY,
  })
  .meta({ id: "SyncPromo" });

const SyncOutletOrderData = z
  .object({
    outlet_id: z.uuid(),
    /**
     * Contracts of the outlet by name ignoring case, deactivated ones included: the first active
     * one is the automatic choice (spec §7.3).
     */
    contracts: z.array(SyncContract),
    /** Promos of the outlet that end yesterday of the project or later, by start date and name. */
    promos: z.array(SyncPromo),
    /** Days off of the outlet from yesterday of the project on, ascending: not a delivery date. */
    closed_days: z.array(DAY),
    /** Contract of the user's last order in this outlet, for prefill (spec §7.1); `null` — none. */
    last_contract_id: z.uuid().nullable(),
    /** Warehouse of that order; `null` — none. */
    last_warehouse_id: z.uuid().nullable(),
  })
  .meta({ id: "SyncOutletOrderData" });

const SyncOutletOrderDataPage = streamPageSchema(
  SyncOutletOrderData,
  "SyncOutletOrderDataPage",
  "true — the cursor no longer fits (orders were turned on or off for the user, the user's own outlets changed, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local order data of outlets that did not come. A record is the whole order data of its outlet: replace what is stored for it. An outlet without contracts, promos, days off and orders has no record. While `settings.orders.enabled` is false the stream is always empty (ADR-0131 п. 4).",
);

const SyncOrderLine = z
  .object({
    product_id: z.uuid(),
    quantity: z.number().int().min(1),
    price_list_id: z.uuid(),
    /** Line discount, %; `null` — none. */
    discount_percent: DECIMAL.nullable(),
    /** Catalog price with VAT at acceptance. */
    unit_price: DECIMAL,
    /** Unit price after both discounts, rounded to the currency. */
    discounted_unit_price: DECIMAL,
    line_sum: DECIMAL,
    vat_rate: DECIMAL,
    vat: DECIMAL,
    weight_kg: DECIMAL,
  })
  .meta({ id: "SyncOrderLine" });

const SyncOrderFinalLine = z
  .object({
    product_id: z.uuid(),
    /** 0 — confirmed as not shipped. */
    quantity: z.number().int().min(0),
    discount_percent: DECIMAL.nullable(),
    /** Unit price, discounts already applied (spec B5). */
    unit_price: DECIMAL,
    line_sum: DECIMAL,
    vat: DECIMAL,
    weight_kg: DECIMAL,
  })
  .meta({ id: "SyncOrderFinalLine" });

/** A sent order of stream `orders`, also the answer of `PUT /orders/{uuid}` (`orders`, O.7). */
export const SyncOrder = z
  .object({
    /** The UUID the device sent the order with. */
    id: z.uuid(),
    /** Number of the order in the project. */
    number: z.number().int().min(1),
    outlet_id: z.uuid(),
    /** The visit the order was made from; `null` — none. */
    visit_id: z.uuid().nullable(),
    contract_id: z.uuid(),
    warehouse_id: z.uuid(),
    price_list_id: z.uuid(),
    delivery_date: DAY,
    /** `null` — delivery methods are off in the project. */
    delivery_method: z.enum(["shipment", "pickup"]).nullable(),
    promo_id: z.uuid().nullable(),
    /** Yes/no «participates in a promotion» when promos are off (spec §12.1). */
    promo_participation: z.boolean(),
    discount_percent: DECIMAL.nullable(),
    comment: z.string().nullable(),
    /** ISO 4217 code of the order's sums. */
    currency: z.string(),
    line_count: z.number().int(),
    total_quantity: z.number().int(),
    /** Sums computed by the server: show these, not the device's (spec §11.6). */
    total_sum: DECIMAL,
    total_vat: DECIMAL,
    total_weight_kg: DECIMAL,
    /** The total the device sent, for reference; `null` — not sent. */
    device_total_sum: DECIMAL.nullable(),
    /** «Цены изменились»: the server total differs from the device's. */
    prices_changed: z.boolean(),
    created_on_device_at: z.iso.datetime(),
    accepted_at: z.iso.datetime(),
    /** `accepted`; statuses of the accounting system come later as new values (RFC-7). */
    status: z.string(),
    /** When the accounting system last returned the final lines; `null` — not yet. */
    final_lines_at: z.iso.datetime().nullable(),
    /** Lines as sent, in their order, with the server's prices. */
    lines: z.array(SyncOrderLine),
    /** «Итоговые позиции» from the accounting system; empty until it returns them. */
    final_lines: z.array(SyncOrderFinalLine),
  })
  .meta({ id: "SyncOrder" });

const SyncOrdersPage = streamPageSchema(
  SyncOrder,
  "SyncOrdersPage",
  "true — the cursor no longer fits (orders were turned on or off for the user, or the stream format): `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local sent orders that did not come. Orders of the user accepted in the last 90 days; a record replaces the stored order (it changes when final lines arrive). Delete local orders accepted more than 90 days ago yourself: the stream does not remove them (ADR-0131 п. 6).",
);

const productGroupRecord = (r: SyncProductGroupRow) => ({
  id: r.id,
  name: r.name,
  parent_id: r.parentId,
  sort_index: r.sortIndex,
  active: r.active,
  product_ids: r.productIds,
});

const namedRecord = (r: SyncNamedRow) => ({ id: r.id, name: r.name, active: r.active });

const priceRecord = (r: SyncPriceRow) => ({
  id: r.id,
  price_list_id: r.priceListId,
  product_id: r.productId,
  price: r.price,
  active: r.active,
});

const stockRecord = (r: SyncStockRow) => ({
  id: r.id,
  warehouse_id: r.warehouseId,
  product_id: r.productId,
  quantity: r.quantity,
  updated_at: r.updatedAt.toISOString(),
  active: r.active,
});

const outletOrderDataRecord = (r: SyncOutletOrderDataRow) => ({
  outlet_id: r.outletId,
  contracts: r.contracts.map((c) => ({
    id: c.id,
    name: c.name,
    active: c.active,
    counterparty_id: c.counterpartyId,
    counterparty_name: c.counterpartyName,
    price_list_id: c.priceListId,
    warehouse_id: c.warehouseId,
    price_rules: c.priceRules.map((rule) => ({
      product_id: rule.productId,
      group_id: rule.groupId,
      price_list_id: rule.priceListId,
    })),
  })),
  promos: r.promos.map((p) => ({
    id: p.id,
    name: p.name,
    starts_on: p.startsOn,
    ends_on: p.endsOn,
  })),
  closed_days: r.closedDays,
  last_contract_id: r.lastContractId,
  last_warehouse_id: r.lastWarehouseId,
});

export const syncOrderRecord = (o: SyncOrderRow) => ({
  id: o.id,
  number: o.number,
  outlet_id: o.outletId,
  visit_id: o.visitId,
  contract_id: o.contractId,
  warehouse_id: o.warehouseId,
  price_list_id: o.priceListId,
  delivery_date: o.deliveryDate,
  delivery_method: o.deliveryMethod,
  promo_id: o.promoId,
  promo_participation: o.promoParticipation,
  discount_percent: o.discountPercent,
  comment: o.comment,
  currency: o.currency,
  line_count: o.lineCount,
  total_quantity: o.totalQuantity,
  total_sum: o.totalSum,
  total_vat: o.totalVat,
  total_weight_kg: o.totalWeightKg,
  device_total_sum: o.deviceTotalSum,
  prices_changed: o.pricesChanged,
  created_on_device_at: o.createdOnDeviceAt.toISOString(),
  accepted_at: o.acceptedAt.toISOString(),
  status: o.status,
  final_lines_at: o.finalLinesAt?.toISOString() ?? null,
  lines: o.lines.map((l) => ({
    product_id: l.productId,
    quantity: l.quantity,
    price_list_id: l.priceListId,
    discount_percent: l.discountPercent,
    unit_price: l.unitPrice,
    discounted_unit_price: l.discountedUnitPrice,
    line_sum: l.lineSum,
    vat_rate: l.vatRate,
    vat: l.vat,
    weight_kg: l.weightKg,
  })),
  final_lines: o.finalLines.map((l) => ({
    product_id: l.productId,
    quantity: l.quantity,
    discount_percent: l.discountPercent,
    unit_price: l.unitPrice,
    line_sum: l.lineSum,
    vat: l.vat,
    weight_kg: l.weightKg,
  })),
});

const SyncTeamMember = z
  .object({
    id: z.uuid(),
    name: z.string(),
    role: z.enum(["field_worker", "supervisor"]),
    /**
     * Whom the member reports to: the user, a supervisor of the team, or a deactivated supervisor
     * in between, who is not in the stream — then attach the member to the user.
     */
    supervisor_id: z.uuid().nullable(),
  })
  .meta({ id: "SyncTeamMember" });

const SyncTeamPage = streamPageSchema(
  SyncTeamMember,
  "SyncTeamPage",
  "true — the team changed (a member joined, left, was deactivated, renamed, got another role or supervisor) or the stream format: `records` is empty; drop the cursor, pull the stream from the beginning and, after its last page, delete the local members that did not come (ADR-0056 п. 2).",
);

const teamRecord = (m: SyncTeamRow) => ({
  id: m.id,
  name: m.name,
  role: m.role,
  supervisor_id: m.supervisorId,
});

const SyncTeamMemberStatus = z
  .object({
    user_id: z.uuid(),
    /** Planned visits today, without those at deactivated outlets. */
    planned: z.number().int(),
    /** Completed visits today linked to a planned one. */
    planned_done: z.number().int(),
    /** Completed visits today, planned or not; cancelled ones are not counted. */
    completed: z.number().int(),
    /** Completed visits today started outside the outlet's geofence. */
    outside_geofence: z.number().int(),
    /** The completed visit started last today; `null` — none yet. */
    last_visit: z
      .object({
        outlet_id: z.uuid(),
        /** `null` — the outlet is gone from the project (not expected). */
        outlet_name: z.string().nullable(),
        started_at: z.iso.datetime(),
        finished_at: z.iso.datetime().nullable(),
      })
      .nullable()
      .meta({ id: "SyncTeamLastVisit" }),
    /** Server time of the member's last pull; `null` — never synced in this project. */
    last_sync_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "SyncTeamMemberStatus" });

const SyncTeamStatus = z
  .object({
    /** Server time the summary was computed at: «данные на ЧЧ:ММ». */
    computed_at: z.iso.datetime(),
    /** Today `YYYY-MM-DD` in the project's time zone: the day of the counts. */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Every member of the team (stream `team`), in its order. */
    members: z.array(SyncTeamMemberStatus),
  })
  .meta({ id: "SyncTeamStatus" });

const teamStatusRecord = (t: TeamStatus) => ({
  computed_at: t.computedAt.toISOString(),
  date: t.date,
  members: t.members.map((m) => ({
    user_id: m.userId,
    planned: m.planned,
    planned_done: m.plannedDone,
    completed: m.completed,
    outside_geofence: m.outsideGeofence,
    last_visit: m.lastVisit && {
      outlet_id: m.lastVisit.outletId,
      outlet_name: m.lastVisit.outletName,
      started_at: m.lastVisit.startedAt.toISOString(),
      finished_at: m.lastVisit.finishedAt?.toISOString() ?? null,
    },
    last_sync_at: m.lastSyncAt?.toISOString() ?? null,
  })),
});

const SyncCancelReason = z
  .object({
    /** What a cancelled visit sends as `cancel_reason_key`. */
    key: z.string(),
    name: z.string(),
    /** false — offer it no more; a visit already cancelled with it is still accepted. */
    active: z.boolean(),
  })
  .meta({ id: "SyncCancelReason" });

const SyncOrderSettings = z
  .object({
    /**
     * true — the user creates orders: the project has orders on and the user is a field worker
     * with «Может создавать заказы» (ADR-0127 п. 3). false — no tab «Заказы», no «Создать заказ»;
     * the order streams are empty. Drafts already made stay and are still sent: the server decides.
     */
    enabled: z.boolean(),
    /** Spec `allowPriceTypeEdit`: the user picks the price list of the order and of lines. */
    allow_price_list_edit: z.boolean(),
    /** Spec `allowStockEdit`: the user picks the warehouse. */
    allow_warehouse_edit: z.boolean(),
    /** Spec `discountEdit`: order and line discounts. */
    discount_edit: z.boolean(),
    /** Spec `deliveryTypeEnabled`: the delivery method is asked and required. */
    delivery_type_enabled: z.boolean(),
    /** Spec `promoActionsEnabled`: a promo of the outlet instead of the yes/no participation. */
    promo_enabled: z.boolean(),
    /** VAT rate of the project, %, decimal string; a rate of the SKU wins. `null` — not set (orders cannot be on then). */
    vat_rate: DECIMAL.nullable(),
  })
  .meta({ id: "SyncOrderSettings" });

const SyncProjectSettings = z
  .object({
    /** «Mark the rest: on shelf» on the visit screen (RFC-4 «Быстрые действия»); off by default. */
    mark_rest_on_shelf: z.boolean(),
    /**
     * A completed visit can be corrected until this many hours after the local midnight that ends
     * its day (RFC-4 «Завершение», ADR-0036 п. 7), 0–23.
     */
    edit_window_hours: z.number().int().min(0).max(23),
    /** Local time `HH:MM` of the evening reminder about visits not sent (RFC-4, ADR-0036 п. 7). */
    sync_reminder_time: z.string().regex(/^\d{2}:\d{2}$/),
    /**
     * Cancellation reasons of the project by name, deactivated ones included
     * (ADR-0036 п. 5); the visit screen offers the active ones.
     */
    cancel_reasons: z.array(SyncCancelReason),
    /**
     * «Last price hint» (RFC-4 «Блок по SKU», ADR-0068): under the field of a per-SKU `money`
     * question show the price of stream `last_prices`, never filling it in. Off by default.
     */
    price_hint: z.boolean(),
    /**
     * «Messenger» of the project (ADR-0100 п. 2, 8): show the tab «Chats». Chats are read online from
     * the chat routes, never pulled. Off by default.
     */
    messenger_enabled: z.boolean(),
    /**
     * «Location log» of the project (ADR-0124 п. 2, 9): keep the locations the app measures anyway
     * and send them with `POST …/location-points`. Off — record nothing; the server does not store
     * points queued before. Off by default.
     */
    location_log_enabled: z.boolean(),
    /** IANA time zone of the project: «today» of orders (ADR-0127 п. 6), the plan window. */
    timezone: z.string(),
    /** «Заказы» for this user (RFC-7 «Настройки проекта»), applied at the moment of use. */
    orders: SyncOrderSettings,
  })
  .meta({ id: "SyncProjectSettings" });

const SyncPullResponse = z
  .object({
    /** Number of the current published config version; `null` — nothing is published. */
    config_version: z.number().int().nullable(),
    /** Project settings for the device, from the same snapshot as the streams (ADR-0031 п. 8). */
    settings: SyncProjectSettings,
    /**
     * A supervisor's team today (RFC-1 `team_status`, ADR-0056 п. 5), from the same snapshot; sent
     * to a supervisor on every pull with `team: true`, never to a field worker. Not a stream: no cursor, replace the
     * stored one.
     */
    // Nullish for the Dart generator, as `streams`: missing — not a supervisor or no `team: true`.
    team_status: SyncTeamStatus.nullish(),
    /** Only the requested streams. */
    // Missing — not requested (the server never sends `null`); nullable for the Dart generator.
    streams: z
      .object({
        outlets: SyncOutletsPage.nullish(),
        products: SyncProductsPage.nullish(),
        product_lists: SyncProductListsPage.nullish(),
        outlet_assortment: SyncOutletAssortmentPage.nullish(),
        plans: SyncPlansPage.nullish(),
        tasks: SyncTasksPage.nullish(),
        team: SyncTeamPage.nullish(),
        last_prices: SyncLastPricesPage.nullish(),
        product_groups: SyncProductGroupsPage.nullish(),
        price_lists: SyncPriceListsPage.nullish(),
        prices: SyncPricesPage.nullish(),
        warehouses: SyncWarehousesPage.nullish(),
        stock: SyncStockPage.nullish(),
        outlet_order_data: SyncOutletOrderDataPage.nullish(),
        orders: SyncOrdersPage.nullish(),
      })
      .meta({ id: "SyncPulledStreams" }),
  })
  .meta({ id: "SyncPullResponse" });

// Any JSON in the contract: a typed map makes the Dart client call `dynamic.fromJson`.
const VisitConfigDocument = z.unknown().meta({
  type: "object",
  description:
    "The published visit config document as stored, defaults filled in: contracts/visit-config.schema.json, parsed on the device by sfa_config (ADR-0019)",
});

const PullHeaders = z.object({
  [DEVICE_TIME_HEADER]: optionalDeviceTime(),
  ...appVersionHeaders,
});
const ConfigHeaders = z.object({
  "if-none-match": z
    .string()
    .optional()
    .meta({ description: "ETag of a downloaded copy, or *: 304 if it is still this version" }),
  [DEVICE_TIME_HEADER]: optionalDeviceTime(),
  ...appVersionHeaders,
});

/** A published version never changes: the client may keep it for good. */
const CACHE_CONTROL = "private, max-age=31536000, immutable";

/** Strong ETag of a version: the id of its immutable row (ADR-0019 п. 10). */
export const etagOf = (id: string) => `"${id}"`;

/** RFC 9110 If-None-Match: `*` or a list of tags, compared weakly (`W/` ignored). */
export function matchesIfNoneMatch(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  if (header.trim() === "*") return true;
  return header.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag);
}

function forbidden(reply: FastifyReply) {
  return reply.code(403).send({
    statusCode: 403,
    error: "Forbidden",
    message: "No access to this project",
  });
}

const outletRecord = (r: SyncOutletRow) => ({
  id: r.id,
  external_code: r.externalCode,
  name: r.name,
  public_name: r.publicName,
  address: r.address,
  city: r.city,
  region: r.region,
  chain: r.chain,
  channel: r.channel,
  latitude: r.latitude,
  longitude: r.longitude,
  geofence_radius_m: r.geofenceRadiusM,
  timezone: r.timezone,
  attributes: r.attributes,
  active: r.active,
  own: r.own,
});

const productRecord = (r: SyncProductRow) => ({
  id: r.id,
  external_code: r.externalCode,
  name: r.name,
  brand: r.brand,
  category: r.category,
  attributes: r.attributes,
  weight_kg: r.weightKg,
  vat_rate: r.vatRate,
  active: r.active,
});

const listRecord = (r: SyncProductListRow) => ({
  id: r.id,
  key: r.key,
  name: r.name,
  kind: r.kind,
  active: r.active,
  product_ids: r.productIds,
});

const assortmentRecord = (r: SyncAssortmentRow) => ({
  id: r.id,
  list_id: r.listId,
  outlet_id: r.outletId,
  product_id: r.productId,
  active: r.active,
});

const planRecord = (r: SyncPlanRow) => ({
  id: r.id,
  user_id: r.userId,
  outlet_id: r.outletId,
  date: r.date,
  template_key: r.templateKey,
  position: r.position,
  active: r.active,
});

function page<R, J>(p: StreamPage<R>, record: (r: R) => J) {
  return {
    records: p.records.map(record),
    next_cursor: p.nextCursor,
    has_more: p.hasMore,
    scope_changed: p.scopeChanged,
  };
}

/** Every mobile response carries the header; only pull and config refuse (ADR-0044). */
const MIN_VERSION_NOTE =
  "Every mobile response has the header X-Min-App-Version, the oldest app version served pull and config, and, once a version is released, X-Latest-App-Version, the highest released one (ADR-0069 п. 6: an app older than it but not older than the minimum offers an update and works on). An older app (X-App-Version) gets 426 here; visits, photos and sign-in are always accepted, so it sends its outbox first and asks to update between visits (ADR-0044).";

const header = (request: FastifyRequest, name: string): string | undefined => {
  const value = request.headers[name];
  return typeof value === "string" ? value : undefined;
};

export function mobileRoutes(
  service: SyncService,
  auth: Auth,
  now: () => Date,
  minAppVersion: () => Promise<string>,
): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("mobile");

    /**
     * After the guard (ADR-0044): keeps the version the app reported on its device, then refuses
     * an app older than the minimum with 426 — after the membership check, so a stranger to the
     * project still gets 403.
     */
    async function supportedApp(
      request: FastifyRequest<{ Params: { projectId: string } }>,
      reply: FastifyReply,
    ) {
      const user = currentUser(request);
      const appVersion = header(request, APP_VERSION_HEADER);
      const reported = clientVersion(appVersion, header(request, SCHEMA_VERSION_HEADER));
      if (reported) await auth.noteClientVersion(user, reported);
      if (!mobileContext(user, request.params.projectId)) return forbidden(reply);
      const minimum = await minAppVersion();
      if (isOutdated(appVersion, minimum)) {
        request.log.info(
          { event: "sync.app_update_required", user_id: user.id, app_version: appVersion ?? null },
          "app older than the minimum version",
        );
        return sendUpdateRequired(reply, minimum);
      }
    }

    app.post(
      "/projects/:projectId/sync/pull",
      {
        preHandler: [signedIn, supportedApp],
        schema: {
          summary:
            "Pull reference data and the plan by streams (up to 500 records per stream and page), the current config version and project settings",
          description: MIN_VERSION_NOTE,
          params: ProjectParams,
          headers: PullHeaders,
          body: SyncPullRequest,
          response: {
            200: SyncPullResponse,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            426: AppUpdateRequired,
          },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        noteDeviceTime(request.log, request.headers[DEVICE_TIME_HEADER], now(), user.id);
        const result = await service.pull(
          user,
          request.params.projectId,
          request.body,
          request.log,
        );
        if (!result.ok) return forbidden(reply);
        const { configVersion, settings, teamStatus, streams } = result.value;
        return {
          config_version: configVersion,
          settings: {
            mark_rest_on_shelf: settings.markRestOnShelf,
            edit_window_hours: settings.editWindowHours,
            sync_reminder_time: settings.syncReminderTime,
            cancel_reasons: settings.cancelReasons,
            price_hint: settings.priceHint,
            messenger_enabled: settings.messengerEnabled,
            location_log_enabled: settings.locationLogEnabled,
            timezone: settings.timezone,
            orders: {
              enabled: settings.orders.enabled,
              allow_price_list_edit: settings.orders.allowPriceListEdit,
              allow_warehouse_edit: settings.orders.allowWarehouseEdit,
              discount_edit: settings.orders.discountEdit,
              delivery_type_enabled: settings.orders.deliveryTypeEnabled,
              promo_enabled: settings.orders.promoEnabled,
              vat_rate: settings.orders.vatRate,
            },
          },
          ...(teamStatus && { team_status: teamStatusRecord(teamStatus) }),
          streams: {
            ...(streams.outlets && { outlets: page(streams.outlets, outletRecord) }),
            ...(streams.products && { products: page(streams.products, productRecord) }),
            ...(streams.product_lists && {
              product_lists: page(streams.product_lists, listRecord),
            }),
            ...(streams.outlet_assortment && {
              outlet_assortment: page(streams.outlet_assortment, assortmentRecord),
            }),
            ...(streams.plans && { plans: page(streams.plans, planRecord) }),
            ...(streams.tasks && { tasks: page(streams.tasks, syncTaskRecord) }),
            ...(streams.team && { team: page(streams.team, teamRecord) }),
            ...(streams.last_prices && {
              last_prices: page(streams.last_prices, lastPriceRecord),
            }),
            ...(streams.product_groups && {
              product_groups: page(streams.product_groups, productGroupRecord),
            }),
            ...(streams.price_lists && { price_lists: page(streams.price_lists, namedRecord) }),
            ...(streams.prices && { prices: page(streams.prices, priceRecord) }),
            ...(streams.warehouses && { warehouses: page(streams.warehouses, namedRecord) }),
            ...(streams.stock && { stock: page(streams.stock, stockRecord) }),
            ...(streams.outlet_order_data && {
              outlet_order_data: page(streams.outlet_order_data, outletOrderDataRecord),
            }),
            ...(streams.orders && { orders: page(streams.orders, syncOrderRecord) }),
          },
        };
      },
    );

    app.get(
      "/projects/:projectId/config/:version",
      {
        preHandler: [signedIn, supportedApp],
        schema: {
          summary:
            "A published visit config version of the project; ETag, If-None-Match → 304 (ADR-0019)",
          description: `Any published version of the project, as stored. ETag — strong, stable for the version; Cache-Control: private, max-age=31536000, immutable. If-None-Match with that ETag or * → 304 without a body. No such version in the project → 404. ${MIN_VERSION_NOTE}`,
          params: ConfigParams,
          headers: ConfigHeaders,
          response: {
            200: VisitConfigDocument,
            // No body: `type: "null"` makes @fastify/swagger document the response without content.
            304: z.null().meta({
              type: "null",
              description: "Not modified: the downloaded copy is this version",
            } as Record<string, unknown>),
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
            426: AppUpdateRequired,
          },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        noteDeviceTime(request.log, request.headers[DEVICE_TIME_HEADER], now(), user.id);
        const { projectId, version } = request.params;
        const result = await service.config(user, projectId, version);
        if (!result.ok && result.reason === "forbidden") return forbidden(reply);
        if (!result.ok) {
          return reply.code(404).send({
            statusCode: 404,
            error: "Not Found",
            message: "No such published config version in the project",
          });
        }
        const etag = etagOf(result.value.id);
        reply.header("etag", etag).header("cache-control", CACHE_CONTROL);
        if (matchesIfNoneMatch(request.headers["if-none-match"], etag)) {
          // No payload at all: `send(null)` would serialize `null` into the body.
          return reply.code(304).send(undefined as unknown as null);
        }
        return result.value.document;
      },
    );
  };
}
