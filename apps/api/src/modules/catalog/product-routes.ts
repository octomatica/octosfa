// HTTP of SKU, SKU lists and the assortment of an outlet under the admin prefix (`/api/admin/v1`,
// task 2.5, ADR-0030 п. 7). Who may call them — as for outlets: Platform admin and the Project admin
// of the project; observer and supervisor — 403.
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import { MATRIX_COLUMNS, STATIC_LIST_COLUMNS } from "./list-rows.ts";
import type { ListEntry, StoredList, StoredProduct } from "./product-repository.ts";
import { canonicalDecimal, PRODUCT_COLUMNS } from "./product-rows.ts";
import type { ProductService } from "./product-service.ts";
import {
  decodeFile,
  ImportRowError,
  importFile,
  MAX_FILE_BYTES,
  ProjectParams,
  sendFailure,
} from "./routes.ts";

const MAX_BASE64 = Math.ceil(MAX_FILE_BYTES / 3) * 4;

const ListParams = z.object({ projectId: z.uuid(), listId: z.uuid() });
const OutletParams = z.object({ projectId: z.uuid(), outletId: z.uuid() });

const Product = z
  .object({
    id: z.uuid(),
    external_code: z.string(),
    name: z.string(),
    brand: z.string().nullable(),
    category: z.string().nullable(),
    weight_kg: z.string().meta({
      description: "Weight of one unit, kg: a decimal string without trailing zeros (0 — unknown).",
    }),
    vat_rate: z.string().nullable().meta({
      description: "VAT rate, %, a decimal string; null — the VAT rate of the project.",
    }),
    /** Extra columns of the import by attribute key. */
    attributes: z.record(z.string(), z.string()),
    active: z.boolean(),
  })
  .meta({ id: "Product" });

const ProductPage = z
  .object({
    total: z.number().int(),
    products: z.array(Product),
    /** Every brand and category of the project, for the filters. */
    brands: z.array(z.string()),
    categories: z.array(z.string()),
  })
  .meta({ id: "ProductPage" });

const ProductQuery = z.object({
  search: z.string().max(200).optional(),
  brand: z.string().max(500).optional(),
  category: z.string().max(500).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const ImportProductsRequest = z.object(importFile).meta({
  id: "ImportProductsRequest",
  description: `Known columns (the header row; case and spaces ignored): ${PRODUCT_COLUMNS.join(", ")}. Any other column is a SKU attribute named by its header.`,
});

const ImportProductsResult = z
  .object({
    created: z.number().int(),
    updated: z.number().int(),
    /** Rows matching a stored SKU exactly: not written. */
    unchanged: z.number().int(),
    /** Skipped rows; the other rows are imported. */
    errors: z.array(ImportRowError),
  })
  .meta({ id: "ImportProductsResult" });

const ProductListKind = z.enum(["static", "matrix"]).meta({ id: "ProductListKind" });

const ProductList = z
  .object({
    id: z.uuid(),
    /** Visit configs refer to the list by this key (`repeat.product_list`). */
    key: z.string(),
    name: z.string(),
    kind: ProductListKind,
    active: z.boolean(),
    /** Active SKU of a `static` list; rules of a `matrix` one. */
    size: z.number().int(),
  })
  .meta({ id: "ProductList" });

const CreateProductListRequest = z
  .object({
    /** Like a key of the visit config; the kind never changes after creation (ADR-0030 п. 2). */
    key: z
      .string()
      .max(64)
      .regex(/^[a-z][a-z0-9_]*$/),
    name: z.string().trim().min(1).max(200),
    kind: ProductListKind,
  })
  .meta({ id: "CreateProductListRequest" });

const OutletRef = z
  .object({ id: z.uuid(), external_code: z.string(), name: z.string() })
  .meta({ id: "OutletRef" });

const ProductListEntry = z
  .object({
    product: Product,
    /** Matrix rule for one outlet; `null` for a rule by outlet attributes and in a static list. */
    outlet: OutletRef.nullable(),
    /** Matrix rule: outlet field or attribute → value; `{}` — every outlet or a static list. */
    outlet_match: z.record(z.string(), z.string()),
  })
  .meta({ id: "ProductListEntry" });

const ProductListEntries = z
  .object({
    list: ProductList,
    total: z.number().int(),
    entries: z.array(ProductListEntry),
  })
  .meta({ id: "ProductListEntries" });

const PageQuery = z.object({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const ImportProductListRequest = z.object(importFile).meta({
  id: "ImportProductListRequest",
  description: `A static list: the column ${STATIC_LIST_COLUMNS.join(", ")}. A matrix: ${MATRIX_COLUMNS.join(", ")} and outlet attributes — city, region, chain, channel and the extra outlet columns; an empty cell matches any value. A new file replaces the list (ADR-0030).`,
});

const ImportProductListResult = z
  .object({
    /** Rows read without errors: SKU of the list or matrix rules. */
    accepted: z.number().int(),
    /** SKU that entered a static list, or pairs «outlet → SKU» that entered the assortment. */
    added: z.number().int(),
    /** SKU that left the list, or pairs that left the assortment. */
    removed: z.number().int(),
    /** Skipped rows. */
    errors: z.array(ImportRowError),
  })
  .meta({ id: "ImportProductListResult" });

const OutletAssortment = z
  .object({
    list: ProductList.omit({ size: true }),
    products: z.array(Product),
  })
  .meta({ id: "OutletAssortment" });

const productBody = (p: StoredProduct) => ({
  id: p.id,
  external_code: p.externalCode,
  name: p.name,
  brand: p.brand,
  category: p.category,
  weight_kg: canonicalDecimal(p.weightKg),
  vat_rate: p.vatRate === null ? null : canonicalDecimal(p.vatRate),
  attributes: p.attributes,
  active: p.active,
});

const listBody = (l: StoredList) => ({
  id: l.id,
  key: l.key,
  name: l.name,
  kind: l.kind,
  active: l.active,
  size: l.size,
});

const entryBody = (e: ListEntry) =>
  e.kind === "static"
    ? { product: productBody(e.product), outlet: null, outlet_match: {} }
    : {
        product: productBody(e.product),
        outlet: e.outlet && {
          id: e.outlet.id,
          external_code: e.outlet.externalCode,
          name: e.outlet.name,
        },
        outlet_match: e.outletMatch,
      };

export function productRoutes(service: ProductService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    const denied = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };

    app.get(
      "/projects/:projectId/products",
      {
        preHandler: signedIn,
        schema: {
          summary: "SKU of a project, by code (Platform admin, Project admin)",
          params: ProjectParams,
          querystring: ProductQuery,
          response: { 200: ProductPage, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.products(
          currentUser(request),
          request.params.projectId,
          request.query,
        );
        if (!result.ok) return sendFailure(reply, result);
        const { total, rows, brands, categories } = result.value;
        return { total, products: rows.map(productBody), brands, categories };
      },
    );

    app.post(
      "/projects/:projectId/products/import",
      {
        preHandler: signedIn,
        bodyLimit: MAX_BASE64 + 1024,
        schema: {
          summary:
            "Import SKU from CSV or XLSX: upsert by external_code, extra columns become attributes",
          params: ProjectParams,
          body: ImportProductsRequest,
          response: { 200: ImportProductsResult, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const content = decodeFile(request.body.content_base64);
        if (!content.ok) return sendFailure(reply, content);
        const result = await service.importProducts(
          currentUser(request),
          request.params.projectId,
          { format: request.body.format, content: content.value },
        );
        if (!result.ok) return sendFailure(reply, result);
        return result.value;
      },
    );

    app.get(
      "/projects/:projectId/product-lists",
      {
        preHandler: signedIn,
        schema: {
          summary: "SKU lists of a project, by key",
          params: ProjectParams,
          response: { 200: z.array(ProductList), ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.lists(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result);
        return result.value.map(listBody);
      },
    );

    app.post(
      "/projects/:projectId/product-lists",
      {
        preHandler: signedIn,
        schema: {
          summary: "Create an empty SKU list; its SKU or matrix rules come by file",
          params: ProjectParams,
          body: CreateProductListRequest,
          response: { 201: ProductList, 409: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.createList(
          currentUser(request),
          request.params.projectId,
          request.body,
        );
        if (!result.ok) return sendFailure(reply, result);
        return reply.code(201).send(listBody(result.value));
      },
    );

    app.get(
      "/projects/:projectId/product-lists/:listId/entries",
      {
        preHandler: signedIn,
        schema: {
          summary: "SKU of a static list or rules of a matrix, page by page",
          params: ListParams,
          querystring: PageQuery,
          response: { 200: ProductListEntries, ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, listId } = request.params;
        const result = await service.entries(
          currentUser(request),
          projectId,
          listId,
          request.query,
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          list: listBody(result.value.list),
          total: result.value.total,
          entries: result.value.entries.map(entryBody),
        };
      },
    );

    app.post(
      "/projects/:projectId/product-lists/:listId/import",
      {
        preHandler: signedIn,
        bodyLimit: MAX_BASE64 + 1024,
        schema: {
          summary:
            "Replace the SKU of a static list or the rules of a matrix from CSV or XLSX; the assortment is recomputed",
          params: ListParams,
          body: ImportProductListRequest,
          response: { 200: ImportProductListResult, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const content = decodeFile(request.body.content_base64);
        if (!content.ok) return sendFailure(reply, content);
        const { projectId, listId } = request.params;
        const result = await service.importList(currentUser(request), projectId, listId, {
          format: request.body.format,
          content: content.value,
        });
        if (!result.ok) return sendFailure(reply, result);
        return result.value;
      },
    );

    app.get(
      "/projects/:projectId/outlets/:outletId/assortment",
      {
        preHandler: signedIn,
        schema: {
          summary: "SKU of an outlet in every active list (static lists and computed matrices)",
          params: OutletParams,
          response: { 200: z.array(OutletAssortment), ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, outletId } = request.params;
        const result = await service.assortment(currentUser(request), projectId, outletId);
        if (!result.ok) return sendFailure(reply, result);
        return result.value.map(({ list, products }) => ({
          list: {
            id: list.id,
            key: list.key,
            name: list.name,
            kind: list.kind,
            active: list.active,
          },
          products: products.map(productBody),
        }));
      },
    );
  };
}
