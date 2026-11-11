// Streams of field orders in the mobile pull (task O.6, RFC-7 «Синхронизация вниз», ADR-0131), read
// inside the pull's snapshot transaction with the project context: RLS hides other projects' rows,
// the explicit project filter is the first line. Whether the user gets them at all (`orders_enabled`
// and «Может создавать заказы») is decided by `sync` from the settings of the same snapshot.
import {
  and,
  asc,
  contract,
  contractPriceRule,
  counterparty,
  desc,
  eq,
  gt,
  inArray,
  outletClosedDay,
  priceList,
  productPrice,
  promo,
  promoOutlet,
  type SQL,
  salesOrder,
  salesOrderFinalLine,
  salesOrderLine,
  sql,
  stock,
  type Transaction,
  warehouse,
} from "@sfa/db";

/** Days of stream `orders` (RFC-7): orders accepted within this many days back from now. */
export const ORDER_SYNC_DAYS = 90;

/** A group of stream `product_groups` with its SKU (ADR-0131 п. 3). */
export interface SyncProductGroupRow {
  id: string;
  name: string;
  parentId: string | null;
  sortIndex: number | null;
  active: boolean;
  /** SKU of the active members, by id. */
  productIds: string[];
  /** The greatest `change_seq` of the group and of its members. */
  changeSeq: number;
}

/** A price list or a warehouse: streams `price_lists` and `warehouses`. */
export interface SyncNamedRow {
  id: string;
  name: string;
  active: boolean;
  changeSeq: number;
}

/** A price of stream `prices`: decimal string with VAT, as stored. */
export interface SyncPriceRow {
  id: string;
  priceListId: string;
  productId: string;
  price: string;
  active: boolean;
  changeSeq: number;
}

/** A stock row of stream `stock`. */
export interface SyncStockRow {
  id: string;
  warehouseId: string;
  productId: string;
  quantity: number;
  /** Time of the import that last changed it. */
  updatedAt: Date;
  active: boolean;
  changeSeq: number;
}

/** An individual price of a contract: a SKU **or** a group → price list (spec §7.3). */
export interface SyncContractPriceRule {
  productId: string | null;
  groupId: string | null;
  priceListId: string;
}

export interface SyncContract {
  id: string;
  name: string;
  /** false — hidden from the picker; a draft that chose it treats it as gone (ADR-0129 п. 4). */
  active: boolean;
  counterpartyId: string;
  counterpartyName: string;
  priceListId: string;
  warehouseId: string | null;
  /** Active rules only. */
  priceRules: SyncContractPriceRule[];
}

export interface SyncPromo {
  id: string;
  name: string;
  /** `YYYY-MM-DD`, inclusive. */
  startsOn: string;
  endsOn: string;
}

/**
 * Order data of one outlet, stream `outlet_order_data` (spec B2, ADR-0131 п. 4): the whole of it
 * every time — the device replaces what it has for the outlet.
 */
export interface SyncOutletOrderDataRow {
  outletId: string;
  /** Contracts of the outlet by name ignoring case, deactivated ones included. */
  contracts: SyncContract[];
  /** Active promos linked to the outlet that end on `from` or later, by start and name. */
  promos: SyncPromo[];
  /** Active days off from `from` on, ascending. */
  closedDays: string[];
  /** Contract and warehouse of the user's last order in the outlet (spec B2); empty — none. */
  lastContractId: string | null;
  lastWarehouseId: string | null;
  /**
   * The greatest `change_seq` of everything the record is made of. Not unique across outlets: a
   * counterparty or a promo shared by outlets gives them one number, so the cursor keeps the
   * outlet id as well (ADR-0131 п. 5).
   */
  changeSeq: number;
}

/** A line of an accepted order, as the server computed it. */
export interface SyncOrderLine {
  productId: string;
  quantity: number;
  priceListId: string;
  discountPercent: string | null;
  unitPrice: string;
  discountedUnitPrice: string;
  lineSum: string;
  vatRate: string;
  vat: string;
  weightKg: string;
}

/** «Итоговые позиции» from the accounting system (spec §2, B5). */
export interface SyncOrderFinalLine {
  productId: string;
  quantity: number;
  discountPercent: string | null;
  unitPrice: string;
  lineSum: string;
  vat: string;
  weightKg: string;
}

/** An accepted order of the user, stream `orders` (RFC-7). */
export interface SyncOrderRow {
  id: string;
  number: number;
  outletId: string;
  visitId: string | null;
  contractId: string;
  warehouseId: string;
  priceListId: string;
  deliveryDate: string;
  deliveryMethod: "shipment" | "pickup" | null;
  promoId: string | null;
  promoParticipation: boolean;
  discountPercent: string | null;
  comment: string | null;
  currency: string;
  lineCount: number;
  totalQuantity: number;
  totalSum: string;
  totalVat: string;
  totalWeightKg: string;
  deviceTotalSum: string | null;
  pricesChanged: boolean;
  createdOnDeviceAt: Date;
  acceptedAt: Date;
  status: "accepted";
  finalLinesAt: Date | null;
  lines: SyncOrderLine[];
  finalLines: SyncOrderFinalLine[];
  changeSeq: number;
}

/** Position after the last record given out: `id` breaks ties of `seq` (ADR-0131 п. 5). */
export interface KeyedAfter {
  seq: number;
  /** Empty — nothing with `seq` was given out yet. */
  id: string | undefined;
}

const project = sql`sfa_current_project_id()`;

/**
 * Ids as a list of uuid literals; the caller never passes an empty list. The outlets themselves
 * belong to `catalog`: their ids come from it, the table is not read here.
 */
const uuidList = (ids: readonly string[]) =>
  sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

/**
 * Up to `limit` groups of the project whose own `change_seq` or that of any member is above
 * `afterSeq`, in the order of that number. A member belongs to one group, so numbers never repeat.
 */
async function productGroupPage(
  tx: Transaction,
  afterSeq: number,
  limit: number,
): Promise<SyncProductGroupRow[]> {
  // Raw SQL with table aliases: the subqueries read the members of the outer group.
  const result = await tx.execute<{
    id: string;
    name: string;
    parent_id: string | null;
    sort_index: number | null;
    active: boolean;
    product_ids: string[];
    seq: string;
  }>(sql`
    SELECT g.id, g.name, g.parent_id, g.sort_index, g.active,
           coalesce((SELECT array_agg(m.product_id ORDER BY m.product_id) FROM product_group_member m
                      WHERE m.project_id = ${project} AND m.group_id = g.id AND m.active), '{}')
             AS product_ids,
           s.seq
      FROM product_group g
      CROSS JOIN LATERAL (
        SELECT greatest(g.change_seq, coalesce((SELECT max(m.change_seq) FROM product_group_member m
                         WHERE m.project_id = ${project} AND m.group_id = g.id), 0)) AS seq
      ) s
     WHERE g.project_id = ${project} AND s.seq > ${afterSeq}
     ORDER BY s.seq
     LIMIT ${limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    name: r.name,
    parentId: r.parent_id,
    sortIndex: r.sort_index,
    active: r.active,
    productIds: r.product_ids,
    changeSeq: Number(r.seq),
  }));
}

async function priceListPage(tx: Transaction, afterSeq: number, limit: number) {
  return tx
    .select({
      id: priceList.id,
      name: priceList.name,
      active: priceList.active,
      changeSeq: priceList.changeSeq,
    })
    .from(priceList)
    .where(and(sql`${priceList.projectId} = ${project}`, gt(priceList.changeSeq, afterSeq)))
    .orderBy(asc(priceList.changeSeq))
    .limit(limit);
}

async function warehousePage(tx: Transaction, afterSeq: number, limit: number) {
  return tx
    .select({
      id: warehouse.id,
      name: warehouse.name,
      active: warehouse.active,
      changeSeq: warehouse.changeSeq,
    })
    .from(warehouse)
    .where(and(sql`${warehouse.projectId} = ${project}`, gt(warehouse.changeSeq, afterSeq)))
    .orderBy(asc(warehouse.changeSeq))
    .limit(limit);
}

async function pricePage(tx: Transaction, afterSeq: number, limit: number) {
  return tx
    .select({
      id: productPrice.id,
      priceListId: productPrice.priceListId,
      productId: productPrice.productId,
      price: productPrice.price,
      active: productPrice.active,
      changeSeq: productPrice.changeSeq,
    })
    .from(productPrice)
    .where(and(sql`${productPrice.projectId} = ${project}`, gt(productPrice.changeSeq, afterSeq)))
    .orderBy(asc(productPrice.changeSeq))
    .limit(limit);
}

async function stockPage(tx: Transaction, afterSeq: number, limit: number) {
  return tx
    .select({
      id: stock.id,
      warehouseId: stock.warehouseId,
      productId: stock.productId,
      quantity: stock.quantity,
      updatedAt: stock.updatedAt,
      active: stock.active,
      changeSeq: stock.changeSeq,
    })
    .from(stock)
    .where(and(sql`${stock.projectId} = ${project}`, gt(stock.changeSeq, afterSeq)))
    .orderBy(asc(stock.changeSeq))
    .limit(limit);
}

/** The greatest of the numbers, each `coalesce`d to 0. */
const greatest = (parts: SQL[]) =>
  sql`greatest(${sql.join(
    parts.map((p) => sql`coalesce((${p}), 0)`),
    sql`, `,
  )})`;

/**
 * Up to `limit` outlets among `outletIds` with order data whose number is after `after`, by
 * `(number, outlet id)`, each with all its data (ADR-0131 п. 4–5). The number of an outlet is the
 * greatest `change_seq` of its contracts, their counterparties and rules, its promo links and
 * their promos, its days off and the user's orders in it — deactivated rows included, so that a
 * removal brings the outlet again. An outlet with none of these has no record.
 */
async function outletOrderDataPage(
  tx: Transaction,
  userId: string,
  outletIds: readonly string[],
  from: string,
  after: KeyedAfter,
  limit: number,
): Promise<SyncOutletOrderDataRow[]> {
  if (outletIds.length === 0) return [];
  const seq = greatest([
    sql`SELECT max(c.change_seq) FROM contract c
         WHERE c.project_id = ${project} AND c.outlet_id = o.id`,
    sql`SELECT max(cp.change_seq) FROM contract c JOIN counterparty cp ON cp.id = c.counterparty_id
         WHERE c.project_id = ${project} AND c.outlet_id = o.id`,
    sql`SELECT max(r.change_seq) FROM contract c JOIN contract_price_rule r ON r.contract_id = c.id
         WHERE c.project_id = ${project} AND c.outlet_id = o.id`,
    sql`SELECT max(po.change_seq) FROM promo_outlet po
         WHERE po.project_id = ${project} AND po.outlet_id = o.id`,
    sql`SELECT max(p.change_seq) FROM promo_outlet po JOIN promo p ON p.id = po.promo_id
         WHERE po.project_id = ${project} AND po.outlet_id = o.id`,
    sql`SELECT max(d.change_seq) FROM outlet_closed_day d
         WHERE d.project_id = ${project} AND d.outlet_id = o.id`,
    sql`SELECT max(so.change_seq) FROM sales_order so
         WHERE so.project_id = ${project} AND so.outlet_id = o.id AND so.user_id = ${userId}`,
  ]);
  const position =
    after.id === undefined
      ? sql`s.seq > ${after.seq}`
      : sql`(s.seq, o.id) > (${after.seq}::bigint, ${after.id}::uuid)`;
  const page = await tx.execute<{ id: string; seq: string }>(sql`
    SELECT o.id, s.seq
      FROM unnest(ARRAY[${uuidList(outletIds)}]) AS o(id)
      CROSS JOIN LATERAL (SELECT ${seq} AS seq) s
     WHERE s.seq > 0 AND ${position}
     ORDER BY s.seq, o.id
     LIMIT ${limit}`);
  if (page.rows.length === 0) return [];
  const ids = page.rows.map((r) => r.id);

  const contracts = await tx
    .select({
      id: contract.id,
      outletId: contract.outletId,
      name: contract.name,
      active: contract.active,
      counterpartyId: contract.counterpartyId,
      counterpartyName: counterparty.name,
      priceListId: contract.priceListId,
      warehouseId: contract.warehouseId,
    })
    .from(contract)
    .innerJoin(counterparty, eq(counterparty.id, contract.counterpartyId))
    .where(and(sql`${contract.projectId} = ${project}`, inArray(contract.outletId, ids)))
    .orderBy(sql`lower(${contract.name})`, asc(contract.id));
  const rules =
    contracts.length === 0
      ? []
      : await tx
          .select({
            contractId: contractPriceRule.contractId,
            productId: contractPriceRule.productId,
            groupId: contractPriceRule.groupId,
            priceListId: contractPriceRule.priceListId,
          })
          .from(contractPriceRule)
          .where(
            and(
              sql`${contractPriceRule.projectId} = ${project}`,
              inArray(
                contractPriceRule.contractId,
                contracts.map((c) => c.id),
              ),
              eq(contractPriceRule.active, true),
            ),
          )
          .orderBy(asc(contractPriceRule.id));
  const promos = await tx
    .select({
      outletId: promoOutlet.outletId,
      id: promo.id,
      name: promo.name,
      startsOn: promo.startsOn,
      endsOn: promo.endsOn,
    })
    .from(promoOutlet)
    .innerJoin(promo, eq(promo.id, promoOutlet.promoId))
    .where(
      and(
        sql`${promoOutlet.projectId} = ${project}`,
        inArray(promoOutlet.outletId, ids),
        eq(promoOutlet.active, true),
        eq(promo.active, true),
        sql`${promo.endsOn} >= ${from}::date`,
      ),
    )
    .orderBy(asc(promo.startsOn), sql`lower(${promo.name})`, asc(promo.id));
  const days = await tx
    .select({ outletId: outletClosedDay.outletId, day: outletClosedDay.day })
    .from(outletClosedDay)
    .where(
      and(
        sql`${outletClosedDay.projectId} = ${project}`,
        inArray(outletClosedDay.outletId, ids),
        eq(outletClosedDay.active, true),
        sql`${outletClosedDay.day} >= ${from}::date`,
      ),
    )
    .orderBy(asc(outletClosedDay.day));
  const last = await tx
    .selectDistinctOn([salesOrder.outletId], {
      outletId: salesOrder.outletId,
      contractId: salesOrder.contractId,
      warehouseId: salesOrder.warehouseId,
    })
    .from(salesOrder)
    .where(
      and(
        sql`${salesOrder.projectId} = ${project}`,
        eq(salesOrder.userId, userId),
        inArray(salesOrder.outletId, ids),
      ),
    )
    .orderBy(asc(salesOrder.outletId), desc(salesOrder.acceptedAt), desc(salesOrder.number));

  const rulesOf = groupBy(rules, (r) => r.contractId);
  const contractsOf = groupBy(contracts, (c) => c.outletId);
  const promosOf = groupBy(promos, (p) => p.outletId);
  const daysOf = groupBy(days, (d) => d.outletId);
  const lastOf = new Map(last.map((l) => [l.outletId, l]));
  return page.rows.map((r) => ({
    outletId: r.id,
    contracts: (contractsOf.get(r.id) ?? []).map(({ outletId: _, ...c }) => ({
      ...c,
      priceRules: (rulesOf.get(c.id) ?? []).map(({ contractId: __, ...rule }) => rule),
    })),
    promos: (promosOf.get(r.id) ?? []).map(({ outletId: _, ...p }) => p),
    closedDays: (daysOf.get(r.id) ?? []).map((d) => d.day),
    lastContractId: lastOf.get(r.id)?.contractId ?? null,
    lastWarehouseId: lastOf.get(r.id)?.warehouseId ?? null,
    changeSeq: Number(r.seq),
  }));
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = out.get(k);
    if (list) list.push(row);
    else out.set(k, [row]);
  }
  return out;
}

/**
 * Up to `limit` orders of the user accepted in the {@link ORDER_SYNC_DAYS} before `now` with
 * `change_seq` above `afterSeq`, in its order, with their lines and final lines. An order leaves
 * the window by its time alone; the device drops what is older than the window itself
 * (ADR-0131 п. 6).
 */
async function orderPage(
  tx: Transaction,
  userId: string,
  now: Date,
  afterSeq: number,
  limit: number,
): Promise<SyncOrderRow[]> {
  const since = ordersSince(now);
  return readOrders(
    tx,
    and(
      sql`${salesOrder.projectId} = ${project}`,
      eq(salesOrder.userId, userId),
      sql`${salesOrder.acceptedAt} >= ${since.toISOString()}::timestamptz`,
      gt(salesOrder.changeSeq, afterSeq),
    ),
    limit,
  );
}

/**
 * The accepted order `orderId` of the project with its lines and final lines, as stream `orders`
 * gives it; `undefined` — none (also the answer of `PUT /orders/{uuid}`, task O.7).
 */
export async function findOrder(
  tx: Transaction,
  orderId: string,
): Promise<SyncOrderRow | undefined> {
  const [row] = await readOrders(
    tx,
    and(sql`${salesOrder.projectId} = ${project}`, eq(salesOrder.id, orderId)),
    1,
  );
  return row;
}

/** Orders matching `where` in `change_seq` order, at most `limit`, with lines and final lines. */
async function readOrders(
  tx: Transaction,
  where: SQL | undefined,
  limit: number,
): Promise<SyncOrderRow[]> {
  const orders = await tx
    .select({
      id: salesOrder.id,
      number: salesOrder.number,
      outletId: salesOrder.outletId,
      visitId: salesOrder.visitId,
      contractId: salesOrder.contractId,
      warehouseId: salesOrder.warehouseId,
      priceListId: salesOrder.priceListId,
      deliveryDate: salesOrder.deliveryDate,
      deliveryMethod: salesOrder.deliveryMethod,
      promoId: salesOrder.promoId,
      promoParticipation: salesOrder.promoParticipation,
      discountPercent: salesOrder.discountPercent,
      comment: salesOrder.comment,
      currency: salesOrder.currency,
      lineCount: salesOrder.lineCount,
      totalQuantity: salesOrder.totalQuantity,
      totalSum: salesOrder.totalSum,
      totalVat: salesOrder.totalVat,
      totalWeightKg: salesOrder.totalWeightKg,
      deviceTotalSum: salesOrder.deviceTotalSum,
      pricesChanged: salesOrder.pricesChanged,
      createdOnDeviceAt: salesOrder.createdOnDeviceAt,
      acceptedAt: salesOrder.acceptedAt,
      status: salesOrder.status,
      finalLinesAt: salesOrder.finalLinesAt,
      changeSeq: salesOrder.changeSeq,
    })
    .from(salesOrder)
    .where(where)
    .orderBy(asc(salesOrder.changeSeq))
    .limit(limit);
  if (orders.length === 0) return [];
  const ids = orders.map((o) => o.id);
  const lines = await tx
    .select({
      orderId: salesOrderLine.orderId,
      productId: salesOrderLine.productId,
      quantity: salesOrderLine.quantity,
      priceListId: salesOrderLine.priceListId,
      discountPercent: salesOrderLine.discountPercent,
      unitPrice: salesOrderLine.unitPrice,
      discountedUnitPrice: salesOrderLine.discountedUnitPrice,
      lineSum: salesOrderLine.lineSum,
      vatRate: salesOrderLine.vatRate,
      vat: salesOrderLine.vat,
      weightKg: salesOrderLine.weightKg,
    })
    .from(salesOrderLine)
    .where(and(sql`${salesOrderLine.projectId} = ${project}`, inArray(salesOrderLine.orderId, ids)))
    .orderBy(asc(salesOrderLine.orderId), asc(salesOrderLine.position));
  const finals = await tx
    .select({
      orderId: salesOrderFinalLine.orderId,
      productId: salesOrderFinalLine.productId,
      quantity: salesOrderFinalLine.quantity,
      discountPercent: salesOrderFinalLine.discountPercent,
      unitPrice: salesOrderFinalLine.unitPrice,
      lineSum: salesOrderFinalLine.lineSum,
      vat: salesOrderFinalLine.vat,
      weightKg: salesOrderFinalLine.weightKg,
    })
    .from(salesOrderFinalLine)
    .where(
      and(
        sql`${salesOrderFinalLine.projectId} = ${project}`,
        inArray(salesOrderFinalLine.orderId, ids),
      ),
    )
    .orderBy(asc(salesOrderFinalLine.orderId), asc(salesOrderFinalLine.position));
  const linesOf = groupBy(lines, (l) => l.orderId);
  const finalsOf = groupBy(finals, (l) => l.orderId);
  return orders.map((o) => ({
    ...o,
    lines: (linesOf.get(o.id) ?? []).map(({ orderId: _, ...l }) => l),
    finalLines: (finalsOf.get(o.id) ?? []).map(({ orderId: _, ...l }) => l),
  }));
}

/** First moment of stream `orders` (RFC-7): `days` back from `now`. */
export function ordersSince(now: Date, days = ORDER_SYNC_DAYS): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

/**
 * Streams of orders in the mobile pull (task O.6, ADR-0131), each page inside the caller's
 * snapshot transaction with the project context; the caller sends nothing when orders are off for
 * the user. Every page has at most `limit` records after the given position, in its order.
 */
export interface SyncOrders {
  productGroups(tx: Transaction, afterSeq: number, limit: number): Promise<SyncProductGroupRow[]>;
  priceLists(tx: Transaction, afterSeq: number, limit: number): Promise<SyncNamedRow[]>;
  prices(tx: Transaction, afterSeq: number, limit: number): Promise<SyncPriceRow[]>;
  warehouses(tx: Transaction, afterSeq: number, limit: number): Promise<SyncNamedRow[]>;
  stock(tx: Transaction, afterSeq: number, limit: number): Promise<SyncStockRow[]>;
  /** Order data of `outletIds` for `userId`; promos and days off from `from` (`YYYY-MM-DD`). */
  outletOrderData(
    tx: Transaction,
    userId: string,
    outletIds: readonly string[],
    from: string,
    after: KeyedAfter,
    limit: number,
  ): Promise<SyncOutletOrderDataRow[]>;
  /** Orders of `userId` accepted in the {@link ORDER_SYNC_DAYS} before `now`. */
  orders(
    tx: Transaction,
    userId: string,
    now: Date,
    afterSeq: number,
    limit: number,
  ): Promise<SyncOrderRow[]>;
}

export const syncOrders: SyncOrders = {
  productGroups: productGroupPage,
  priceLists: priceListPage,
  prices: pricePage,
  warehouses: warehousePage,
  stock: stockPage,
  outletOrderData: outletOrderDataPage,
  orders: orderPage,
};
