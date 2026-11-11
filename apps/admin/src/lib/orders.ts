// «Orders» in the admin (task O.9, RFC-7 «Настройки проекта», «Справочники: загрузка», ADR-0135):
// the form of the order settings and its checks, the directories of orders by section of the
// screen and the templates of their files. Columns mirror `ImportOrderDirectoryRequestInput` in
// admin.yaml (orders.test.ts compares them); the API stays the authority.
import type { components, paths } from "@sfa/api-client";
import { t } from "@/i18n";
import { intlLocale } from "@/i18n/format";
import { csvText, type Template } from "./outlet-file";

/** The twelve directories of orders (`ORDER_DIRECTORIES` of the API, ADR-0130). */
export type OrderDirectory =
  paths["/api/admin/v1/projects/{projectId}/order-directories/{directory}/import"]["post"]["parameters"]["path"]["directory"];

type Settings = components["schemas"]["OrderSettings"];

/** The switches of the settings besides «Orders», in the order of the form (RFC-7 table). */
export const ORDER_SWITCHES = [
  "allow_price_list_edit",
  "allow_warehouse_edit",
  "discount_edit",
  "delivery_type_enabled",
  "promo_enabled",
] as const;

export type OrderSwitch = (typeof ORDER_SWITCHES)[number];

/** The form as typed: the VAT rate stays text until it is checked. */
export interface OrderSettingsForm extends Record<OrderSwitch, boolean> {
  enabled: boolean;
  vatRate: string;
}

export const orderFormOf = (s: Settings): OrderSettingsForm => ({
  enabled: s.enabled,
  allow_price_list_edit: s.allow_price_list_edit,
  allow_warehouse_edit: s.allow_warehouse_edit,
  discount_edit: s.discount_edit,
  delivery_type_enabled: s.delivery_type_enabled,
  promo_enabled: s.promo_enabled,
  vatRate: s.vat_rate ?? "",
});

/** From 0 to less than 100, at most 2 decimal places, a point or a comma — as the API takes it. */
const VAT_RATE = /^\d{1,2}([.,]\d{1,2})?$/;

/** What is wrong with the VAT rate; `undefined` — it can be saved. */
export function vatRateError(form: OrderSettingsForm): string | undefined {
  const o = t().orderSettings;
  const rate = form.vatRate.trim();
  if (rate === "") return form.enabled ? o.vatRequired : undefined;
  return VAT_RATE.test(rate) ? undefined : o.vatInvalid;
}

/** `7,50` → `7.5`, as the API answers a saved rate. */
const canonicalRate = (rate: string): string | null => {
  const trimmed = rate.trim().replace(",", ".");
  return trimmed === "" ? null : String(Number(trimmed));
};

/** Body of `PATCH …/order-settings` of a valid form: only what differs from `saved`. */
export function orderSettingsBody(
  saved: Settings,
  form: OrderSettingsForm,
): components["schemas"]["UpdateOrderSettingsRequestInput"] | undefined {
  const body: components["schemas"]["UpdateOrderSettingsRequestInput"] = {};
  if (form.enabled !== saved.enabled) body.enabled = form.enabled;
  for (const key of ORDER_SWITCHES) if (form[key] !== saved[key]) body[key] = form[key];
  const rate = canonicalRate(form.vatRate);
  const savedRate = saved.vat_rate === null ? null : String(Number(saved.vat_rate));
  if (rate !== savedRate) body.vat_rate = rate;
  return Object.keys(body).length > 0 ? body : undefined;
}

/** A refusal of the API about the VAT rate (`body/vat_rate …`) — its text; otherwise `undefined`. */
export function vatRateRefusal(message: string): string | undefined {
  return /^body\/vat_rate\s+(.*)$/s.exec(message)?.[1];
}

/** Columns of each directory file in the order of the API; `*` in admin.yaml marks required. */
export const DIRECTORY_COLUMNS: Record<OrderDirectory, readonly string[]> = {
  "product-groups": ["external_code", "name", "parent_code", "sort_index", "active"],
  "product-group-members": ["group_code", "product_code", "active"],
  "price-lists": ["external_code", "name", "active"],
  prices: ["price_list_code", "product_code", "price"],
  warehouses: ["external_code", "name", "active"],
  stock: ["warehouse_code", "product_code", "quantity"],
  counterparties: ["external_code", "name", "active"],
  contracts: [
    "external_code",
    "name",
    "outlet_code",
    "counterparty_code",
    "price_list_code",
    "warehouse_code",
    "active",
  ],
  "contract-price-rules": [
    "contract_code",
    "product_code",
    "group_code",
    "price_list_code",
    "active",
  ],
  promos: ["external_code", "name", "starts_on", "ends_on", "active"],
  "promo-outlets": ["promo_code", "outlet_code", "active"],
  "closed-days": ["outlet_code", "date", "active"],
};

/** Example rows of the templates: one set of codes across the files, so they load together. */
const EXAMPLES: Record<OrderDirectory, string[][]> = {
  "product-groups": [
    ["DRINKS", "Drinks", "", "1", "true"],
    ["JUICE", "Juices", "DRINKS", "1", "true"],
  ],
  "product-group-members": [
    ["JUICE", "SKU-001", "true"],
    ["DRINKS", "SKU-002", "true"],
  ],
  "price-lists": [
    ["BASE", "Base prices", "true"],
    ["VIP", "Key accounts", "true"],
  ],
  prices: [
    ["BASE", "SKU-001", "100.00"],
    ["VIP", "SKU-001", "95.50"],
  ],
  warehouses: [
    ["MAIN", "Main warehouse", "true"],
    ["NORTH", "North warehouse", "true"],
  ],
  stock: [
    ["MAIN", "SKU-001", "120"],
    ["MAIN", "SKU-002", "0"],
  ],
  counterparties: [
    ["LLC-1", "Retail Chain LLC", "true"],
    ["LLC-2", "Corner Shop Ltd", "true"],
  ],
  contracts: [
    ["C-001", "Main contract", "SHOP-001", "LLC-1", "BASE", "MAIN", "true"],
    ["C-002", "Key account", "SHOP-002", "LLC-2", "VIP", "", "true"],
  ],
  "contract-price-rules": [
    ["C-001", "SKU-001", "", "VIP", "true"],
    ["C-001", "", "JUICE", "VIP", "true"],
  ],
  promos: [
    ["SUMMER", "Summer promo", "2026-06-01", "2026-08-31", "true"],
    ["NY", "New Year", "2026-12-15", "2027-01-10", "true"],
  ],
  "promo-outlets": [
    ["SUMMER", "SHOP-001", "true"],
    ["SUMMER", "SHOP-002", "true"],
  ],
  "closed-days": [
    ["SHOP-001", "2026-12-25", "true"],
    ["SHOP-001", "2027-01-01", "true"],
  ],
};

export const directoryTemplate = (directory: OrderDirectory): Template => ({
  fileName: `${directory}-template.csv`,
  csv: () => csvText([DIRECTORY_COLUMNS[directory], ...EXAMPLES[directory]]),
});

/** Sections of the directories screen: each lists its entity and imports one or two files. */
export const ORDER_SECTIONS = [
  { id: "groups", files: ["product-groups", "product-group-members"] },
  { id: "price-lists", files: ["price-lists", "prices"] },
  { id: "warehouses", files: ["warehouses", "stock"] },
  { id: "counterparties", files: ["counterparties"] },
  { id: "contracts", files: ["contracts", "contract-price-rules"] },
  { id: "promos", files: ["promos", "promo-outlets"] },
  { id: "closed-days", files: ["closed-days"] },
] as const satisfies readonly { id: string; files: readonly OrderDirectory[] }[];

export type OrderSection = (typeof ORDER_SECTIONS)[number]["id"];

export const isOrderSection = (value: unknown): value is OrderSection =>
  ORDER_SECTIONS.some((s) => s.id === value);

/** «Created: 2, updated: 1, unchanged: 0, deactivated: 3» of an import. */
export function directoryCounts(r: components["schemas"]["ImportOrderDirectoryResult"]): string {
  return t().orderDirectories.importCounts(r.created, r.updated, r.unchanged, r.deactivated);
}

/** «17 Oct 2026, 14:05» of a moment, in the browser's time zone. */
export function momentText(iso: string): string {
  return new Intl.DateTimeFormat(intlLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** What is wrong with the webhook address, as the API checks it; `undefined` — it can be saved. */
export function webhookUrlError(value: string): string | undefined {
  const o = t().orderSettings;
  const url = value.trim();
  if (url === "") return o.webhookUrlRequired;
  if (url.length > 2000) return o.webhookUrlInvalid;
  try {
    const parsed = new URL(url);
    const ok =
      parsed.protocol === "https:" &&
      parsed.hostname !== "" &&
      !parsed.username &&
      !parsed.password;
    return ok ? undefined : o.webhookUrlInvalid;
  } catch {
    return o.webhookUrlInvalid;
  }
}

/** A refusal of the API about the address (`body/webhook_url …`) — its text; otherwise `undefined`. */
export function webhookUrlRefusal(message: string): string | undefined {
  return /^body\/webhook_url\s+(.*)$/s.exec(message)?.[1];
}

// ---------------------------------------------------------------------------------------------
// Orders of the project (task O.10, RFC-7 «Админка», ADR-0136): the filters of the list and how
// sums, quantities and the transfer read.

/** Filters of the order list as typed; empty — not set. The export to Excel takes the same. */
export interface OrderQuery {
  /** Day of acceptance in the project's time zone, `YYYY-MM-DD`. */
  from: string;
  to: string;
  /** Part of the outlet's code or name. */
  outlet: string;
  userId: string;
  transfer: "" | "pending" | "sent" | "failed" | "none";
}

export const EMPTY_ORDER_QUERY: OrderQuery = {
  from: "",
  to: "",
  outlet: "",
  userId: "",
  transfer: "",
};

type Transfer = components["schemas"]["OrderTransfer"];

/** «1 234,50 PLN»: a decimal string of the API in the order's currency, 2 places. */
export function moneyText(value: string, currency: string): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  try {
    return new Intl.NumberFormat(intlLocale(), {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    // Not an ISO 4217 code the browser knows: the number and the code.
    return `${numberText(value)} ${currency}`;
  }
}

/** A decimal string as a number of the language, up to 3 places: «1,5», «22». */
export function numberText(value: string): string {
  const n = Number(value);
  return Number.isFinite(n)
    ? new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 3 }).format(n)
    : value;
}

/** «Sent», «Failed», «No connector» — the transfer status of an order in words. */
export function transferText(transfer: Transfer): string {
  return t().orders.transferStatus[transfer.status ?? "none"];
}
