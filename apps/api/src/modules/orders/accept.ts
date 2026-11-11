// Pure parts of accepting an order (task O.7, RFC-7 «Приём заказа на сервере», ADR-0132): the hash
// of the body, the checks against what the database holds and the order as it is stored. No
// database here: the service loads what the checks need and writes what they return.
import { createHash } from "node:crypto";
import { checkDeliveryDate, orderTotals, parseDiscount } from "@sfa/config";
import { ORDER_COMMENT_MAX_LENGTH } from "@sfa/db";

/** A line of `PUT /orders/{uuid}` as sent (ids in lower case). */
export interface OrderLineInput {
  productId: string;
  quantity: number;
  priceListId: string;
  /** As typed, `.` or `,`; empty or 0 — none. */
  discountPercent: string | null;
}

/** The body of `PUT /orders/{uuid}` (spec §12.1, RFC-7), ids in lower case. */
export interface OrderInput {
  outletId: string;
  visitId: string | null;
  contractId: string;
  warehouseId: string;
  priceListId: string;
  deliveryDate: string;
  deliveryMethod: "shipment" | "pickup" | null;
  promoParticipation: boolean;
  promoId: string | null;
  discountPercent: string | null;
  comment: string | null;
  /** RFC 3339 with an offset. */
  createdOnDeviceAt: string;
  /** The total the staff member saw, decimal string. */
  deviceTotalSum: string | null;
  lines: OrderLineInput[];
}

/**
 * SHA-256 of the canonical body (ADR-0132 п. 2): fixed field order, ids in lower case, the device
 * time as an instant; a repeat by another build or with other spacing has the same hash.
 */
export function orderContentHash(input: OrderInput): string {
  const canonical = JSON.stringify([
    input.outletId,
    input.visitId,
    input.contractId,
    input.warehouseId,
    input.priceListId,
    input.deliveryDate,
    input.deliveryMethod,
    input.promoParticipation,
    input.promoId,
    input.discountPercent,
    input.comment,
    new Date(input.createdOnDeviceAt).toISOString(),
    input.deviceTotalSum,
    input.lines.map((l) => [l.productId, l.quantity, l.priceListId, l.discountPercent]),
  ]);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Codes of a rejected order (RFC-7, spec §12.2): the four the phone names, `validation` for the
 * rest. A closed set: a new one is a contract change (ADR-0132 п. 4).
 */
export const ORDER_REJECTION_CODES = [
  "delivery_date_not_future",
  "delivery_date_closed",
  "contract_inactive",
  "no_price",
  "validation",
] as const;
export type OrderRejectionCode = (typeof ORDER_REJECTION_CODES)[number];

/**
 * One reason of a rejection: the field of the order (`line` null) or of its line `line` (index in
 * `lines` as sent), and why (ADR-0132 п. 4).
 */
export interface OrderFieldError {
  field: string;
  line: number | null;
  code: string;
}

/** The project's «Заказы» switches as the checks apply them (spec §4: off — the field is ignored). */
export interface OrderSwitches {
  allowPriceListEdit: boolean;
  allowWarehouseEdit: boolean;
  discountEdit: boolean;
  deliveryTypeEnabled: boolean;
  promoEnabled: boolean;
  /** VAT rate of the project, %. */
  vatRate: string;
}

/** What the database holds about the order, loaded by the service in its transaction. */
export interface OrderFacts {
  /** The outlet exists in the project. */
  outletExists: boolean;
  /** The outlet is or was assigned to the user, or is in the user's plan window. */
  outletInScope: boolean;
  /** The contract, if it is a contract of this outlet. */
  contract: { active: boolean; priceListId: string; warehouseId: string | null } | undefined;
  /** Active price lists and warehouses among those the order names. */
  priceLists: ReadonlySet<string>;
  warehouses: ReadonlySet<string>;
  /** SKU of the project among those of the lines. */
  products: ReadonlyMap<string, { active: boolean; weightKg: string; vatRate: string | null }>;
  /** Active prices by `priceList:product`, decimal strings with VAT. */
  prices: ReadonlyMap<string, string>;
  /** Active days off of the outlet among the delivery date. */
  closedDays: readonly string[];
  /** The promo is active, linked to the outlet and valid between the device's day and today. */
  promoValid: boolean;
  /** «Today» of the project, `YYYY-MM-DD`. */
  today: string;
  /** ISO 4217 code of the current published configuration; `null` — nothing published. */
  currency: string | null;
}

export const priceKey = (priceList: string, product: string) => `${priceList}:${product}`;

/** A line as stored, with the prices of the server (spec §11). */
export interface PricedLine {
  position: number;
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

/** The order as stored: the header after the switches and the sums of the server. */
export interface PricedOrder {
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
  lines: PricedLine[];
}

export type OrderCheck =
  | { ok: true; order: PricedOrder }
  | { ok: false; code: OrderRejectionCode; errors: OrderFieldError[] };

/** The top code of a rejection: the first the phone names (spec §12.2), else `validation`. */
const NAMED: readonly [field: string, code: string, top: OrderRejectionCode][] = [
  ["delivery_date", "not_future", "delivery_date_not_future"],
  ["delivery_date", "closed", "delivery_date_closed"],
  ["contract_id", "inactive", "contract_inactive"],
  ["price_list_id", "no_price", "no_price"],
];

function topCode(errors: readonly OrderFieldError[]): OrderRejectionCode {
  for (const [field, code, top] of NAMED) {
    if (errors.some((e) => e.field === field && e.code === code)) return top;
  }
  return "validation";
}

/** Whole digits of a decimal string. */
const wholeDigits = (value: string) =>
  (value.replace(/^-/, "").split(".")[0] ?? "").replace(/^0+/, "").length;
/** Money columns are `numeric(18,4)`, weight `numeric(12,3)` (ADR-0128 п. 3). */
const fitsMoney = (value: string) => wholeDigits(value) <= 14;
const fitsWeight = (value: string) => wholeDigits(value) <= 9;

/** `12.50`, `012.5000` and `12.5` are the same amount. */
export function sameAmount(a: string, b: string): boolean {
  const norm = (s: string) => {
    const [whole = "", frac = ""] = s.split(".");
    return `${whole.replace(/^0+(?=\d)/, "")}.${frac.replace(/0+$/, "")}`;
  };
  return norm(a) === norm(b);
}

/**
 * Checks the order (RFC-7 «Приём заказа на сервере» п. 3, 4) and prices it by the catalog of the
 * server. Fields of switches that are off are ignored, not refused (spec §4): no discounts without
 * `discount_edit`, no delivery method without `delivery_type_enabled`, a promo only with
 * `promo_enabled` and the yes/no participation only without it; a locked price list or warehouse is
 * taken from the contract (spec §7.3). All errors are collected, not only the first.
 */
export function checkOrder(input: OrderInput, facts: OrderFacts, s: OrderSwitches): OrderCheck {
  const errors: OrderFieldError[] = [];
  const header = (field: string, code: string) => errors.push({ field, line: null, code });

  if (!facts.outletExists) header("outlet_id", "unknown");
  else if (!facts.outletInScope) header("outlet_id", "not_assigned");

  const contract = facts.contract;
  if (contract === undefined) header("contract_id", "unknown");
  else if (!contract.active) header("contract_id", "inactive");

  const fromContract = contract?.active === true ? contract : undefined;
  const priceListId =
    !s.allowPriceListEdit && fromContract && facts.priceLists.has(fromContract.priceListId)
      ? fromContract.priceListId
      : input.priceListId;
  if (!facts.priceLists.has(priceListId)) header("price_list_id", "unknown");
  const warehouseId =
    !s.allowWarehouseEdit &&
    fromContract?.warehouseId != null &&
    facts.warehouses.has(fromContract.warehouseId)
      ? fromContract.warehouseId
      : input.warehouseId;
  if (!facts.warehouses.has(warehouseId)) header("warehouse_id", "unknown");

  const dateIssue =
    checkDeliveryDate(input.deliveryDate, facts.today, facts.closedDays)?.replace(
      "delivery_date_",
      "",
    ) ?? null;
  if (dateIssue !== null) header("delivery_date", dateIssue);

  const deliveryMethod = s.deliveryTypeEnabled ? input.deliveryMethod : null;
  if (s.deliveryTypeEnabled && deliveryMethod === null) header("delivery_method", "required");

  const promoId = s.promoEnabled ? input.promoId : null;
  if (promoId !== null && !facts.promoValid) header("promo_id", "unknown");
  const promoParticipation = s.promoEnabled ? false : input.promoParticipation;

  let orderDiscount: string | null = null;
  if (s.discountEdit && input.discountPercent !== null) {
    const parsed = parseDiscount(input.discountPercent);
    if (parsed.ok) orderDiscount = parsed.value;
    else header("discount_percent", "invalid");
  }

  const comment = input.comment?.trim() || null;
  if (comment !== null && comment.length > ORDER_COMMENT_MAX_LENGTH) header("comment", "too_long");

  if (facts.currency === null) header("currency", "not_configured");

  const seen = new Set<string>();
  const lines = input.lines.map((line, index) => {
    const lineError = (field: string, code: string) => errors.push({ field, line: index, code });
    const product = facts.products.get(line.productId);
    if (product === undefined || !product.active) lineError("product_id", "unknown");
    else if (seen.has(line.productId)) lineError("product_id", "duplicate");
    seen.add(line.productId);
    if (line.quantity <= 0) lineError("quantity", "not_positive");
    let price: string | undefined;
    if (!facts.priceLists.has(line.priceListId)) lineError("price_list_id", "unknown");
    else if (product?.active) {
      price = facts.prices.get(priceKey(line.priceListId, line.productId));
      if (price === undefined) lineError("price_list_id", "no_price");
    }
    let discount: string | null = null;
    if (s.discountEdit && line.discountPercent !== null) {
      const parsed = parseDiscount(line.discountPercent);
      if (parsed.ok) discount = parsed.value;
      else lineError("discount_percent", "invalid");
    }
    return { line, product, price, discount };
  });

  if (errors.length > 0) return { ok: false, code: topCode(errors), errors };

  const currency = facts.currency as string;
  const totals = orderTotals({
    currency,
    vatRate: s.vatRate,
    orderDiscount,
    lines: lines.map(({ line, product, price, discount }) => ({
      quantity: line.quantity,
      price: price ?? null,
      discount,
      vatRate: product?.vatRate ?? null,
      weightKg: product?.weightKg ?? "0",
    })),
  });
  // What does not fit the columns is refused, not a 500 the phone would repeat forever.
  const tooLarge: OrderFieldError[] = [];
  totals.lines.forEach((t, index) => {
    if (t && (![t.discountedUnit, t.sum, t.vat].every(fitsMoney) || !fitsWeight(t.weightKg))) {
      tooLarge.push({ field: "quantity", line: index, code: "too_large" });
    }
  });
  if (
    tooLarge.length === 0 &&
    (![totals.totalSum, totals.totalVat].every(fitsMoney) || !fitsWeight(totals.totalWeightKg))
  ) {
    tooLarge.push({ field: "lines", line: null, code: "too_large" });
  }
  if (tooLarge.length > 0) return { ok: false, code: "validation", errors: tooLarge };

  const priced = lines.map(({ line, product, price, discount }, position): PricedLine => {
    const t = totals.lines[position];
    if (!t || price === undefined) throw new Error(`line ${position} has no price`);
    return {
      position,
      productId: line.productId,
      quantity: line.quantity,
      priceListId: line.priceListId,
      discountPercent: discount,
      unitPrice: price,
      discountedUnitPrice: t.discountedUnit,
      lineSum: t.sum,
      vatRate: product?.vatRate ?? s.vatRate,
      vat: t.vat,
      weightKg: t.weightKg,
    };
  });
  return {
    ok: true,
    order: {
      outletId: input.outletId,
      visitId: input.visitId,
      contractId: input.contractId,
      warehouseId,
      priceListId,
      deliveryDate: input.deliveryDate,
      deliveryMethod,
      promoId,
      promoParticipation,
      discountPercent: orderDiscount,
      comment,
      currency,
      lineCount: totals.lineCount,
      totalQuantity: totals.totalQuantity,
      totalSum: totals.totalSum,
      totalVat: totals.totalVat,
      totalWeightKg: totals.totalWeightKg,
      deviceTotalSum: input.deviceTotalSum,
      pricesChanged:
        input.deviceTotalSum !== null && !sameAmount(input.deviceTotalSum, totals.totalSum),
      createdOnDeviceAt: new Date(input.createdOnDeviceAt),
      lines: priced,
    },
  };
}
