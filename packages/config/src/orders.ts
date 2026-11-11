// Order rules shared by the phone and the server (RFC-7 «Черновик и отправка на телефоне», ADR-0129):
// price list resolution (spec §8), contract-driven rules (§7.3), line and order totals (§11), the
// discount value (§11.3) and the delivery date window (§7.4). sfa_config has the same functions;
// both pass the fixtures of `contracts/fixtures/orders/`.

// ---------------------------------------------------------------------------------------------
// Exact decimals: an integer of units of 10^-scale. Money never goes through binary floats.

type Dec = { units: bigint; scale: number };

const decString = /^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/;

/** A non-negative decimal string (`12`, `12.50`); anything else is a programming error. */
function dec(value: string, what: string): Dec {
  const m = decString.exec(value);
  if (m === null) throw new RangeError(`${what}: not a non-negative decimal: ${value}`);
  const [, whole = "", frac = ""] = m;
  return { units: BigInt(whole + frac), scale: frac.length };
}

const pow10 = (n: number): bigint => 10n ** BigInt(n);

/** `num / den` rounded half away from zero; `num` ≥ 0, `den` > 0 (all amounts are non-negative). */
function roundDiv(num: bigint, den: bigint): bigint {
  return (2n * num + den) / (2n * den);
}

/** `units` × 10^-scale with exactly `scale` digits after the point. */
function fixed(units: bigint, scale: number): string {
  const digits = units.toString().padStart(scale + 1, "0");
  return scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

/** The shortest form: no trailing zeros after the point, no point for a whole number. */
function shortest(d: Dec): string {
  const s = fixed(d.units, d.scale);
  return d.scale === 0 ? s : s.replace(/\.?0+$/, "");
}

function rescale(d: Dec, scale: number): bigint {
  return d.units * pow10(scale - d.scale);
}

// ---------------------------------------------------------------------------------------------
// Currency

// ISO 4217 minor units other than 2 (RFC-7 «Настройки проекта»: money is rounded to the digits of
// the project currency). Any other code, including an unknown one, has 2.
const CURRENCY_DIGITS: Readonly<Record<string, number>> = {
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  CLF: 4,
  UYW: 4,
};

/** Digits after the point of the ISO 4217 currency `code`. */
export function currencyDigits(code: string): number {
  return CURRENCY_DIGITS[code] ?? 2;
}

// ---------------------------------------------------------------------------------------------
// Price list resolution (spec §8)

/** An individual price of a contract: a SKU **or** a group → a price list (RFC-7 `contract_price_rule`). */
export type PriceRule = { product?: string; group?: string; priceList: string };

export type PriceListInput = {
  product: string;
  /** Groups the SKU is linked to directly; ancestors do not count. */
  groups: readonly string[];
  /** The price list of the draft; `null` when not chosen yet. */
  base: string | null;
  /** Individual prices of the chosen contract. */
  rules: readonly PriceRule[];
  /** Price lists under which the SKU has a price. */
  pricedIn: readonly string[];
};

/**
 * The price list of a SKU added to the draft from the catalog, or `null` (spec «NONE»): the SKU
 * cannot be added. A rule counts only when it is the single match on its level (product, then
 * group); several matches are no match.
 */
export function resolvePriceList(input: PriceListInput): string | null {
  const single = (matches: PriceRule[]) =>
    matches.length === 1 ? matches[0]?.priceList : undefined;
  const candidate =
    single(input.rules.filter((r) => r.product === input.product)) ??
    single(input.rules.filter((r) => r.group !== undefined && input.groups.includes(r.group))) ??
    input.base;
  return candidate !== null && input.pricedIn.includes(candidate) ? candidate : null;
}

// ---------------------------------------------------------------------------------------------
// Contract-driven rules (spec §7.3)

export type OrderContract = {
  id: string;
  active: boolean;
  /** The default price list of the contract. */
  priceList: string;
  /** The default warehouse of the contract, if any. */
  warehouse: string | null;
};

export type OrderHeader = {
  contract: string | null;
  priceList: string | null;
  warehouse: string | null;
};

export type ContractInput = {
  settings: { allowPriceListEdit: boolean; allowWarehouseEdit: boolean };
  header: OrderHeader;
  /** Contracts of the outlet in the order of the picker: the first active one is auto-selected. */
  contracts: readonly OrderContract[];
  /** Active price lists and warehouses of the catalog. */
  priceLists: readonly string[];
  warehouses: readonly string[];
  /** The contract the staff member picked; absent — the outlet data changed or «Реквизиты» opened. */
  select?: string;
};

/**
 * `no_contracts` — the outlet has no active contract, the order cannot be created;
 * `contract_gone` — the chosen contract is no longer among the active contracts of the outlet.
 */
export type ContractNotice = "no_contracts" | "contract_gone";

export type ContractResult = OrderHeader & { notice: ContractNotice | null };

/**
 * The header after the contract rules: picking a contract fills an empty price list and warehouse
 * from it; locked fields (`allow_*_edit` off) are always taken from the contract; with a locked
 * field and no contract the first active contract is picked and only the locked fields follow it. A value of the contract unknown to
 * the catalog never replaces the current one. Lines are not touched (spec §7.3).
 */
export function applyContractRules(input: ContractInput): ContractResult {
  const { settings, priceLists, warehouses } = input;
  const active = input.contracts.filter((c) => c.active);
  let { contract, priceList, warehouse } = input.header;
  let notice: ContractNotice | null = null;
  const picked = input.select !== undefined;
  if (input.select !== undefined) contract = input.select;

  let chosen = active.find((c) => c.id === contract);
  if (contract !== null && chosen === undefined) {
    contract = null;
    notice = "contract_gone";
  }
  if (active.length === 0) notice = "no_contracts";

  const locked = !settings.allowPriceListEdit || !settings.allowWarehouseEdit;
  if (chosen === undefined && locked && active[0] !== undefined) {
    chosen = active[0];
    contract = chosen.id;
  }

  if (chosen !== undefined) {
    const knownPriceList = priceLists.includes(chosen.priceList) ? chosen.priceList : null;
    const knownWarehouse =
      chosen.warehouse !== null && warehouses.includes(chosen.warehouse) ? chosen.warehouse : null;
    if (picked) {
      priceList ??= knownPriceList;
      warehouse ??= knownWarehouse;
    }
    if (!settings.allowPriceListEdit && knownPriceList !== null) priceList = knownPriceList;
    if (!settings.allowWarehouseEdit && knownWarehouse !== null) warehouse = knownWarehouse;
  }
  return { contract, priceList, warehouse, notice };
}

// ---------------------------------------------------------------------------------------------
// Totals (spec §11)

export type TotalsLine = {
  /** Whole number of units, > 0. */
  quantity: number;
  /** Catalog price of the SKU under the price list of the line, VAT included; `null` — no price. */
  price: string | null;
  /** Line discount, %; `null` — none. */
  discount: string | null;
  /** VAT rate of the SKU, %; `null` — the rate of the project. */
  vatRate: string | null;
  /** Weight of one unit, kg. */
  weightKg: string;
};

export type TotalsInput = {
  /** ISO 4217 code of the project currency. */
  currency: string;
  /** VAT rate of the project, %. */
  vatRate: string;
  /** Order discount, %; `null` — none. */
  orderDiscount: string | null;
  lines: readonly TotalsLine[];
};

export type LineTotals = {
  /** Unit price after both discounts, rounded to the currency. */
  discountedUnit: string;
  sum: string;
  vat: string;
  weightKg: string;
};

export type OrderTotals = {
  /** Per input line; `null` — the line has no price («Недоступно»), it is not in the totals. */
  lines: (LineTotals | null)[];
  lineCount: number;
  totalQuantity: number;
  totalSum: string;
  totalVat: string;
  totalWeightKg: string;
};

/**
 * Line and order totals: discounts one after another, the discounted unit price rounded half away
 * from zero to the currency and multiplied by the quantity; VAT extracted from each line sum
 * (`sum × rate / (100 + rate)`, exact) and rounded per line; order VAT is the sum of line VATs.
 */
export function orderTotals(input: TotalsInput): OrderTotals {
  const digits = currencyDigits(input.currency);
  const orderOff = discountFactor(input.orderDiscount, "orderDiscount");
  const projectRate = dec(input.vatRate, "vatRate");
  let lineCount = 0;
  let totalQuantity = 0;
  let totalSum = 0n;
  let totalVat = 0n;
  let totalWeight: Dec = { units: 0n, scale: 0 };
  const lines = input.lines.map((line): LineTotals | null => {
    if (!Number.isSafeInteger(line.quantity) || line.quantity <= 0) {
      throw new RangeError(`quantity: not a whole number > 0: ${line.quantity}`);
    }
    const weight = dec(line.weightKg, "weightKg");
    const lineOff = discountFactor(line.discount, "discount");
    const rate = line.vatRate === null ? projectRate : dec(line.vatRate, "vatRate");
    if (line.price === null) return null;
    const price = dec(line.price, "price");
    const quantity = BigInt(line.quantity);
    const unit = roundDiv(
      price.units * orderOff.num * lineOff.num * pow10(digits),
      pow10(price.scale) * orderOff.den * lineOff.den,
    );
    const sum = unit * quantity;
    const vat = roundDiv(sum * rate.units, 100n * pow10(rate.scale) + rate.units);
    const lineWeight: Dec = { units: weight.units * quantity, scale: weight.scale };
    lineCount += 1;
    totalQuantity += line.quantity;
    totalSum += sum;
    totalVat += vat;
    const scale = Math.max(totalWeight.scale, lineWeight.scale);
    totalWeight = { units: rescale(totalWeight, scale) + rescale(lineWeight, scale), scale };
    return {
      discountedUnit: fixed(unit, digits),
      sum: fixed(sum, digits),
      vat: fixed(vat, digits),
      weightKg: shortest(lineWeight),
    };
  });
  return {
    lines,
    lineCount,
    totalQuantity,
    totalSum: fixed(totalSum, digits),
    totalVat: fixed(totalVat, digits),
    totalWeightKg: shortest(totalWeight),
  };
}

/** `(100 − discount) / 100` as a fraction. */
function discountFactor(discount: string | null, what: string): { num: bigint; den: bigint } {
  if (discount === null) return { num: 1n, den: 1n };
  const d = dec(discount, what);
  const hundred = 100n * pow10(d.scale);
  if (d.units > hundred) throw new RangeError(`${what}: over 100: ${discount}`);
  return { num: hundred - d.units, den: hundred };
}

// ---------------------------------------------------------------------------------------------
// Discount value (spec §11.3)

const discountInput = /^([0-9]{1,2})(?:[.,]([0-9]+))?$/;

export type DiscountResult = { ok: true; value: string | null } | { ok: false };

/**
 * A discount as typed by the staff member or sent by the phone: 0–99 in steps of 0.5, «,» or «.»
 * as the separator. `value` is the canonical form (`7.5`, `10`); empty or 0 is no discount
 * (`null`): it is not stored and not sent. Invalid — the message «Укажите скидку от 0 до 99 с
 * шагом 0,5%».
 */
export function parseDiscount(input: string): DiscountResult {
  const text = input.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, "");
  if (text === "") return { ok: true, value: null };
  const m = discountInput.exec(text);
  if (m === null) return { ok: false };
  const [, whole = "", frac = ""] = m;
  const fraction = frac.replace(/0+$/, "");
  if (fraction !== "" && fraction !== "5") return { ok: false };
  const units = Number(whole);
  if (units === 99 && fraction !== "") return { ok: false };
  if (units === 0 && fraction === "") return { ok: true, value: null };
  return { ok: true, value: fraction === "" ? String(units) : `${units}.5` };
}

// ---------------------------------------------------------------------------------------------
// Delivery date (spec §7.4, ADR-0127 п. 6)

const isoDate = /^([1-9][0-9]{3})-([0-9]{2})-([0-9]{2})$/;

function dayNumber(date: string): number {
  const m = isoDate.exec(date);
  if (m === null) throw new RangeError(`not a date YYYY-MM-DD: ${date}`);
  const [, y, mo, d] = m;
  const time = Date.UTC(Number(y), Number(mo) - 1, Number(d));
  if (new Date(time).toISOString().slice(0, 10) !== date) {
    throw new RangeError(`not an existing date: ${date}`);
  }
  return time / 86_400_000;
}

const dateOf = (day: number): string => new Date(day * 86_400_000).toISOString().slice(0, 10);

/**
 * `YYYY-MM-DD` of the instant `at` in the IANA zone `timeZone`: «today» of the project, the same
 * on the phone and on the server whatever the zone of the device.
 */
export function zonedDate(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** The days a delivery date may take: from tomorrow to today + 365 days. */
export const DELIVERY_DAYS_AHEAD = 365;

export type DeliveryWindow = { earliest: string; latest: string };

/** The delivery date window for «today» of the project (`YYYY-MM-DD`). */
export function deliveryWindow(today: string): DeliveryWindow {
  const day = dayNumber(today);
  return { earliest: dateOf(day + 1), latest: dateOf(day + DELIVERY_DAYS_AHEAD) };
}

export type DeliveryDateIssue =
  | "delivery_date_invalid"
  | "delivery_date_not_future"
  | "delivery_date_too_late"
  | "delivery_date_closed";

/**
 * Why `date` cannot be the delivery date, or `null` when it can: not a date, today or earlier,
 * beyond the window, or a closed day of the outlet (exact dates, not weekdays).
 */
export function checkDeliveryDate(
  date: string,
  today: string,
  closedDays: readonly string[],
): DeliveryDateIssue | null {
  let day: number;
  try {
    day = dayNumber(date);
  } catch {
    return "delivery_date_invalid";
  }
  const now = dayNumber(today);
  if (day <= now) return "delivery_date_not_future";
  if (day > now + DELIVERY_DAYS_AHEAD) return "delivery_date_too_late";
  if (closedDays.includes(date)) return "delivery_date_closed";
  return null;
}
