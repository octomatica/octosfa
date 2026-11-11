// HTTP of the directories of field orders under the admin prefix (`/api/admin/v1`, task O.4,
// ADR-0130 п. 1, 6): one import route for every directory and the lists of the admin screens.
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import { importFiles } from "../catalog/index.ts";
import type { OrderSettings } from "../projects/index.ts";
import type { ApiKeyInfo } from "./api-keys.ts";
import * as lists from "./lists.ts";
import {
  DIRECTORY_COLUMNS,
  ORDER_DIRECTORIES,
  ORDER_ROW_ERROR_CODES,
  type OrderDirectory,
} from "./rows.ts";
import type { DirectoryService, Result } from "./service.ts";

const STATUS = (m: Messages) =>
  ({
    not_found: [404, "Not Found", m.common.notFound],
    forbidden: [403, "Forbidden", m.orders.forbidden],
  }) as const;

function sendFailure(
  reply: FastifyReply,
  result: Exclude<Result<unknown>, { ok: true }>,
  texts: typeof STATUS = STATUS,
) {
  if (result.reason === "invalid_file") {
    return reply.code(400).send({ statusCode: 400, error: "Bad Request", message: result.message });
  }
  const [status, error, message] = texts(messages())[result.reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

/** Refusals of the API key routes: their own texts (ADR-0133 п. 3). */
const KEY_STATUS = (m: Messages) =>
  ({
    not_found: [404, "Not Found", m.common.notFound],
    forbidden: [403, "Forbidden", m.orders.apiKeyForbidden],
  }) as const;

const ProjectApiKey = z
  .object({
    /** First characters of the key, e.g. `sfa_AbCd1234`: the key itself is never shown again. */
    prefix: z.string(),
    created_at: z.iso.datetime(),
    /** Last request with the key, to the minute; empty — never used. */
    last_used_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "ProjectApiKey" });

const ProjectApiKeyState = z
  .object({
    /** The live key; empty — the project has none (never issued or revoked). */
    api_key: ProjectApiKey.nullable(),
  })
  .meta({ id: "ProjectApiKeyState" });

const IssuedProjectApiKey = z
  .object({
    ...ProjectApiKey.shape,
    /** The key: shown in this response only, the server keeps its hash. */
    key: z.string(),
  })
  .meta({ id: "IssuedProjectApiKey" });

const keyBody = (k: ApiKeyInfo) => ({
  prefix: k.prefix,
  created_at: k.createdAt.toISOString(),
  last_used_at: k.lastUsedAt === null ? null : k.lastUsedAt.toISOString(),
});

const ProjectParams = z.object({ projectId: z.uuid() });
const idParams = (name: string) => z.object({ projectId: z.uuid(), [name]: z.uuid() });

const columnsText = ORDER_DIRECTORIES.map(
  (d) =>
    `${d}: ${DIRECTORY_COLUMNS[d].columns.map((c) => (c.required ? `${c.name}*` : c.name)).join(", ")}`,
).join("; ");

const ImportOrderDirectoryRequest = z.object(importFiles.request).meta({
  id: "ImportOrderDirectoryRequest",
  description: `Columns by directory (the header row; case and spaces ignored; * — required; other columns are ignored): ${columnsText}. Prices and stock are full by price list or warehouse: pairs of a price list or warehouse in the file that are missing from it are deactivated. The other directories are upserted by key; a missing column keeps the stored value, an empty active cell too (ADR-0130).`,
});

const OrderImportRowError = z
  .object({
    /** Row of the file; the header is row 1. */
    row: z.number().int(),
    column: z.string().optional(),
    code: z.enum(ORDER_ROW_ERROR_CODES),
    message: z.string(),
  })
  .meta({ id: "OrderImportRowError" });

const ImportOrderDirectoryResult = z
  .object({
    created: z.number().int(),
    updated: z.number().int(),
    /** Rows matching the stored row exactly: not written. */
    unchanged: z.number().int(),
    /** Prices or stock missing from the file of their price list or warehouse. */
    deactivated: z.number().int(),
    /** Skipped rows; the other rows are imported. */
    errors: z.array(OrderImportRowError),
  })
  .meta({ id: "ImportOrderDirectoryResult" });

const DirectoryParams = z.object({
  projectId: z.uuid(),
  directory: z.enum(ORDER_DIRECTORIES),
});

const DirectoryRef = z
  .object({ id: z.uuid(), external_code: z.string(), name: z.string() })
  .meta({ id: "OrderDirectoryRef" });

const activeFilter = z
  .enum(["true", "false"])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === "true"));

const PageQuery = z.object({
  /** Part of the code or the name, any case. */
  search: z.string().max(200).optional(),
  /** Absent — active and deactivated. */
  active: activeFilter,
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const AllQuery = z.object({ search: z.string().max(200).optional(), active: activeFilter });

const ref = (r: lists.Ref) => ({ id: r.id, external_code: r.externalCode, name: r.name });

const ProductGroup = z
  .object({
    ...DirectoryRef.shape,
    /** `null` — a root group. */
    parent_id: z.uuid().nullable(),
    sort_index: z.number().int().nullable(),
    active: z.boolean(),
    /** Active SKU of the group. */
    products: z.number().int(),
  })
  .meta({ id: "ProductGroup" });

const PriceListRow = z
  .object({
    ...DirectoryRef.shape,
    active: z.boolean(),
    /** Active prices, deactivated SKU included: the phone leaves those out. */
    prices: z.number().int(),
  })
  .meta({ id: "PriceList" });

const WarehouseRow = z
  .object({
    ...DirectoryRef.shape,
    active: z.boolean(),
    /** Active stock, deactivated SKU included: the phone leaves those out. */
    stock: z.number().int(),
  })
  .meta({ id: "Warehouse" });

const CounterpartyPage = z
  .object({
    total: z.number().int(),
    counterparties: z.array(
      z
        .object({ ...DirectoryRef.shape, active: z.boolean(), contracts: z.number().int() })
        .meta({ id: "Counterparty" }),
    ),
  })
  .meta({ id: "CounterpartyPage" });

const ContractPage = z
  .object({
    total: z.number().int(),
    contracts: z.array(
      z
        .object({
          ...DirectoryRef.shape,
          active: z.boolean(),
          outlet: DirectoryRef,
          counterparty: DirectoryRef,
          /** Default price list. */
          price_list: DirectoryRef,
          /** Default warehouse; `null` — none. */
          warehouse: DirectoryRef.nullable(),
          /** Active individual prices. */
          price_rules: z.number().int(),
        })
        .meta({ id: "Contract" }),
    ),
  })
  .meta({ id: "ContractPage" });

const ContractQuery = PageQuery.extend({
  outlet_id: z.uuid().optional(),
  counterparty_id: z.uuid().optional(),
});

const ContractPriceRule = z
  .object({
    id: z.uuid(),
    /** Exactly one of `product` and `group`. */
    product: DirectoryRef.nullable(),
    group: DirectoryRef.nullable(),
    price_list: DirectoryRef,
    active: z.boolean(),
  })
  .meta({ id: "ContractPriceRule" });

const PromoPage = z
  .object({
    total: z.number().int(),
    promos: z.array(
      z
        .object({
          ...DirectoryRef.shape,
          /** Both inclusive. */
          starts_on: z.iso.date(),
          ends_on: z.iso.date(),
          active: z.boolean(),
          /** Active outlets of the promo. */
          outlets: z.number().int(),
        })
        .meta({ id: "Promo" }),
    ),
  })
  .meta({ id: "PromoPage" });

const ProductRows = <T extends z.ZodRawShape>(id: string, shape: T) =>
  z
    .object({
      total: z.number().int(),
      rows: z.array(z.object({ product: DirectoryRef, ...shape, active: z.boolean() })),
    })
    .meta({ id });

const GroupProductPage = ProductRows("GroupProductPage", {});
const PricePage = ProductRows("PricePage", {
  /** Decimal string, VAT included. */
  price: z.string(),
  updated_at: z.iso.datetime(),
});
const StockPage = ProductRows("StockPage", {
  quantity: z.number().int(),
  updated_at: z.iso.datetime(),
});

const PromoOutletPage = z
  .object({
    total: z.number().int(),
    rows: z.array(z.object({ outlet: DirectoryRef, active: z.boolean() })),
  })
  .meta({ id: "PromoOutletPage" });

const ClosedDayPage = z
  .object({
    total: z.number().int(),
    days: z.array(
      z
        .object({ id: z.uuid(), outlet: DirectoryRef, date: z.iso.date(), active: z.boolean() })
        .meta({ id: "OutletClosedDay" }),
    ),
  })
  .meta({ id: "ClosedDayPage" });

const ClosedDayQuery = PageQuery.omit({ search: true }).extend({
  outlet_id: z.uuid().optional(),
  /** First date, inclusive. */
  from: z.iso.date().optional(),
});

/** Money of the database (`numeric(18,4)`) without trailing zeros: `12.5000` → `12.5`. */
const money = (value: string) =>
  value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;

/** A VAT rate as typed: from 0 to less than 100, at most 2 decimal places (`numeric(5,2)`). */
const VAT_RATE = /^\d{1,2}([.,]\d{1,2})?$/;

const OrderSettingsBody = z
  .object({
    /** «Заказы»: off — the order streams are empty, phones show no tab and no buttons. */
    enabled: z.boolean(),
    /** The staff member may pick the price list of the order and of its lines. */
    allow_price_list_edit: z.boolean(),
    /** The staff member may pick the warehouse. */
    allow_warehouse_edit: z.boolean(),
    /** Order and line discounts. */
    discount_edit: z.boolean(),
    /** Delivery method, required when on. */
    delivery_type_enabled: z.boolean(),
    /** A promo of the outlet instead of the yes/no participation. */
    promo_enabled: z.boolean(),
    /** VAT rate of the project, %, decimal string (`22`, `7.5`); a rate of the SKU wins. Empty — none. */
    vat_rate: z.string().nullable(),
  })
  .meta({ id: "OrderSettings" });

const UpdateOrderSettingsRequest = z
  .strictObject({
    enabled: z.boolean().optional(),
    allow_price_list_edit: z.boolean().optional(),
    allow_warehouse_edit: z.boolean().optional(),
    discount_edit: z.boolean().optional(),
    delivery_type_enabled: z.boolean().optional(),
    promo_enabled: z.boolean().optional(),
    /** `null` clears the rate, only while orders are off. */
    vat_rate: z
      .string()
      .trim()
      .regex(VAT_RATE, { error: () => messages().orders.notVatRate })
      .transform((v) => v.replace(",", "."))
      .nullable()
      .optional(),
  })
  .meta({ id: "UpdateOrderSettingsRequest" });

const orderSettingsBody = (o: OrderSettings) => ({
  enabled: o.enabled,
  allow_price_list_edit: o.allowPriceListEdit,
  allow_warehouse_edit: o.allowWarehouseEdit,
  discount_edit: o.discountEdit,
  delivery_type_enabled: o.deliveryTypeEnabled,
  promo_enabled: o.promoEnabled,
  vat_rate: o.vatRate === null ? null : money(o.vatRate),
});

/** Refusals of the order settings routes: their own texts. */
const SETTINGS_STATUS = (m: Messages) =>
  ({
    not_found: [404, "Not Found", m.common.notFound],
    forbidden: [403, "Forbidden", m.orders.settingsForbidden],
  }) as const;

function sendSettingsFailure(
  reply: FastifyReply,
  result: { ok: false; reason: "not_found" | "forbidden" | "vat_rate_required" | "invalid_file" },
) {
  const m = messages();
  if (result.reason === "vat_rate_required" || result.reason === "invalid_file") {
    const message = `body/vat_rate ${m.orders.vatRateRequired}`;
    return reply.code(400).send({ statusCode: 400, error: "Bad Request", message });
  }
  const [status, error, message] = SETTINGS_STATUS(m)[result.reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

export function adminRoutes(service: DirectoryService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    const denied = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };
    const root = "/projects/:projectId/order-directories";
    const catalog = service.catalog;

    app.post(
      `${root}/:directory/import`,
      {
        preHandler: signedIn,
        bodyLimit: importFiles.maxBase64 + 1024,
        schema: {
          summary:
            "Import a directory of orders from CSV or XLSX (Platform admin, Project admin; ADR-0130)",
          params: DirectoryParams,
          body: ImportOrderDirectoryRequest,
          response: { 200: ImportOrderDirectoryResult, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const content = importFiles.decode(request.body.content_base64);
        if (!content.ok) {
          return sendFailure(reply, {
            ok: false,
            reason: "invalid_file",
            message: content.message,
          });
        }
        const { projectId, directory } = request.params;
        const result = await service.import(
          currentUser(request),
          projectId,
          directory as OrderDirectory,
          { format: request.body.format, content: content.value },
        );
        if (!result.ok) return sendFailure(reply, result);
        return result.value;
      },
    );

    const settingsPath = "/projects/:projectId/order-settings";

    app.get(
      settingsPath,
      {
        preHandler: signedIn,
        schema: {
          summary: "«Orders» of the project settings (Platform admin, Project admin; ADR-0134)",
          params: ProjectParams,
          response: { 200: OrderSettingsBody, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.orderSettings(currentUser(request), request.params.projectId);
        if (!result.ok) return sendSettingsFailure(reply, result);
        return orderSettingsBody(result.value);
      },
    );

    app.patch(
      settingsPath,
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Change «Orders» of the project settings; a field left out keeps its value (Platform admin, Project admin; ADR-0134)",
          description:
            "Phones learn the change from their next pull (`settings.orders`). Orders cannot be on without a VAT rate: 400 `body/vat_rate …`. Turned off, accepted orders stay.",
          params: ProjectParams,
          body: UpdateOrderSettingsRequest,
          response: { 200: OrderSettingsBody, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        const { projectId } = request.params;
        const b = request.body;
        const result = await service.orderSettings(user, projectId, {
          enabled: b.enabled,
          allowPriceListEdit: b.allow_price_list_edit,
          allowWarehouseEdit: b.allow_warehouse_edit,
          discountEdit: b.discount_edit,
          deliveryTypeEnabled: b.delivery_type_enabled,
          promoEnabled: b.promo_enabled,
          vatRate: b.vat_rate,
        });
        if (!result.ok) return sendSettingsFailure(reply, result);
        request.log.info(
          {
            event: "orders.settings_changed",
            project_id: projectId,
            user_id: user.id,
            enabled: result.value.enabled,
          },
          "order settings changed",
        );
        return orderSettingsBody(result.value);
      },
    );

    const keyPath = "/projects/:projectId/api-key";

    app.get(
      keyPath,
      {
        preHandler: signedIn,
        schema: {
          summary:
            "The live API key of the connector of a project, without the key (Platform admin, Project admin; ADR-0133)",
          params: ProjectParams,
          response: { 200: ProjectApiKeyState, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.apiKey(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result, KEY_STATUS);
        return { api_key: result.value && keyBody(result.value) };
      },
    );

    app.post(
      keyPath,
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Issue the API key of a project; the live key is revoked. The key is in this response only (ADR-0133)",
          params: ProjectParams,
          response: { 201: IssuedProjectApiKey, ...denied },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        const { projectId } = request.params;
        const result = await service.issueApiKey(user, projectId);
        if (!result.ok) return sendFailure(reply, result, KEY_STATUS);
        const { key, info, revoked } = result.value;
        request.log.info(
          {
            event: "orders.api_key.issued",
            project_id: projectId,
            api_key_id: info.id,
            revoked_api_key_id: revoked ?? null,
            user_id: user.id,
          },
          "API key of a project issued",
        );
        return reply
          .code(201)
          .header("cache-control", "no-store")
          .send({ ...keyBody(info), key });
      },
    );

    app.delete(
      keyPath,
      {
        preHandler: signedIn,
        schema: {
          summary: "Revoke the API key of a project; none — 404 (ADR-0133)",
          params: ProjectParams,
          response: { 204: z.null().meta({ description: "Revoked" }), ...denied },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        const { projectId } = request.params;
        const result = await service.revokeApiKey(user, projectId);
        if (!result.ok) {
          const texts = (m: Messages) => ({
            ...KEY_STATUS(m),
            not_found: [404, "Not Found", m.orders.apiKeyNotFound] as const,
          });
          return sendFailure(reply, result, texts);
        }
        request.log.info(
          {
            event: "orders.api_key.revoked",
            project_id: projectId,
            api_key_id: result.value,
            user_id: user.id,
          },
          "API key of a project revoked",
        );
        return reply.code(204).send(null);
      },
    );

    app.get(
      `${root}/product-groups`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Every SKU group of a project: siblings by sort index, then by name",
          params: ProjectParams,
          querystring: AllQuery,
          response: { 200: z.array(ProductGroup), ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.read(currentUser(request), request.params.projectId, (tx) =>
          lists.groups(tx, request.query),
        );
        if (!result.ok) return sendFailure(reply, result);
        return result.value.map((g) => ({
          ...ref(g),
          parent_id: g.parentId,
          sort_index: g.sortIndex,
          active: g.active,
          products: g.products,
        }));
      },
    );

    app.get(
      `${root}/product-groups/:groupId/products`,
      {
        preHandler: signedIn,
        schema: {
          summary: "SKU of a group by code",
          params: idParams("groupId"),
          querystring: PageQuery,
          response: { 200: GroupProductPage, ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, groupId } = request.params as { projectId: string; groupId: string };
        const result = await service.read(currentUser(request), projectId, (tx) =>
          lists.groupProducts(tx, catalog, groupId, request.query),
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          total: result.value.total,
          rows: result.value.rows.map((r) => ({ product: ref(r.ref), active: r.value.active })),
        };
      },
    );

    app.get(
      `${root}/price-lists`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Every price list of a project by code, with its active prices",
          params: ProjectParams,
          querystring: AllQuery,
          response: { 200: z.array(PriceListRow), ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.read(currentUser(request), request.params.projectId, (tx) =>
          lists.ownersWithCounts(tx, "price_list", request.query),
        );
        if (!result.ok) return sendFailure(reply, result);
        return result.value.map((r) => ({ ...ref(r), active: r.active, prices: r.count }));
      },
    );

    app.get(
      `${root}/warehouses`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Every warehouse of a project by code, with its active stock",
          params: ProjectParams,
          querystring: AllQuery,
          response: { 200: z.array(WarehouseRow), ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.read(currentUser(request), request.params.projectId, (tx) =>
          lists.ownersWithCounts(tx, "warehouse", request.query),
        );
        if (!result.ok) return sendFailure(reply, result);
        return result.value.map((r) => ({ ...ref(r), active: r.active, stock: r.count }));
      },
    );

    app.get(
      `${root}/price-lists/:priceListId/prices`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Prices of a price list by SKU code",
          params: idParams("priceListId"),
          querystring: PageQuery,
          response: { 200: PricePage, ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, priceListId } = request.params as {
          projectId: string;
          priceListId: string;
        };
        const result = await service.read(currentUser(request), projectId, (tx) =>
          lists.prices(tx, catalog, priceListId, request.query),
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          total: result.value.total,
          rows: result.value.rows.map((r) => ({
            product: ref(r.ref),
            price: money(r.value.price),
            updated_at: r.value.updatedAt.toISOString(),
            active: r.value.active,
          })),
        };
      },
    );

    app.get(
      `${root}/warehouses/:warehouseId/stock`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Stock of a warehouse by SKU code",
          params: idParams("warehouseId"),
          querystring: PageQuery,
          response: { 200: StockPage, ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, warehouseId } = request.params as {
          projectId: string;
          warehouseId: string;
        };
        const result = await service.read(currentUser(request), projectId, (tx) =>
          lists.stockOf(tx, catalog, warehouseId, request.query),
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          total: result.value.total,
          rows: result.value.rows.map((r) => ({
            product: ref(r.ref),
            quantity: r.value.quantity,
            updated_at: r.value.updatedAt.toISOString(),
            active: r.value.active,
          })),
        };
      },
    );

    app.get(
      `${root}/counterparties`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Counterparties of a project by code, with their active contracts",
          params: ProjectParams,
          querystring: PageQuery,
          response: { 200: CounterpartyPage, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.read(currentUser(request), request.params.projectId, (tx) =>
          lists.counterparties(tx, request.query),
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          total: result.value.total,
          counterparties: result.value.rows.map((r) => ({
            ...ref(r),
            active: r.active,
            contracts: r.count,
          })),
        };
      },
    );

    app.get(
      `${root}/contracts`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Contracts of a project by code, by outlet or counterparty",
          params: ProjectParams,
          querystring: ContractQuery,
          response: { 200: ContractPage, ...denied },
        },
      },
      async (request, reply) => {
        const { outlet_id, counterparty_id, ...page } = request.query;
        const result = await service.read(currentUser(request), request.params.projectId, (tx) =>
          lists.contracts(tx, catalog, {
            ...page,
            outletId: outlet_id,
            counterpartyId: counterparty_id,
          }),
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          total: result.value.total,
          contracts: result.value.rows.map((c) => ({
            ...ref(c),
            active: c.active,
            outlet: ref(c.outlet),
            counterparty: ref(c.counterparty),
            price_list: ref(c.priceList),
            warehouse: c.warehouse && ref(c.warehouse),
            price_rules: c.rules,
          })),
        };
      },
    );

    app.get(
      `${root}/contracts/:contractId/price-rules`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Individual prices of a contract: a SKU or a group → price list",
          params: idParams("contractId"),
          response: { 200: z.array(ContractPriceRule), ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, contractId } = request.params as {
          projectId: string;
          contractId: string;
        };
        const result = await service.read(currentUser(request), projectId, (tx) =>
          lists.contractRules(tx, catalog, contractId),
        );
        if (!result.ok) return sendFailure(reply, result);
        return result.value.map((r) => ({
          id: r.id,
          product: r.product && ref(r.product),
          group: r.group && ref(r.group),
          price_list: ref(r.priceList),
          active: r.active,
        }));
      },
    );

    app.get(
      `${root}/promos`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Promos of a project, latest start first, with their active outlets",
          params: ProjectParams,
          querystring: PageQuery,
          response: { 200: PromoPage, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.read(currentUser(request), request.params.projectId, (tx) =>
          lists.promos(tx, request.query),
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          total: result.value.total,
          promos: result.value.rows.map((p) => ({
            ...ref(p),
            starts_on: p.startsOn,
            ends_on: p.endsOn,
            active: p.active,
            outlets: p.outlets,
          })),
        };
      },
    );

    app.get(
      `${root}/promos/:promoId/outlets`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Outlets of a promo by code",
          params: idParams("promoId"),
          querystring: PageQuery,
          response: { 200: PromoOutletPage, ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, promoId } = request.params as { projectId: string; promoId: string };
        const result = await service.read(currentUser(request), projectId, (tx) =>
          lists.promoOutlets(tx, catalog, promoId, request.query),
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          total: result.value.total,
          rows: result.value.rows.map((r) => ({ outlet: ref(r.ref), active: r.value.active })),
        };
      },
    );

    app.get(
      `${root}/closed-days`,
      {
        preHandler: signedIn,
        schema: {
          summary: "Days off of outlets by date",
          params: ProjectParams,
          querystring: ClosedDayQuery,
          response: { 200: ClosedDayPage, ...denied },
        },
      },
      async (request, reply) => {
        const { outlet_id, ...page } = request.query;
        const result = await service.read(currentUser(request), request.params.projectId, (tx) =>
          lists.closedDays(tx, catalog, { ...page, outletId: outlet_id }),
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          total: result.value.total,
          days: result.value.rows.map((d) => ({
            id: d.id,
            outlet: ref(d.outlet),
            date: d.date,
            active: d.active,
          })),
        };
      },
    );
  };
}
