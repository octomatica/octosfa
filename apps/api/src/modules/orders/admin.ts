// Orders in the admin (task O.10, RFC-7 «Админка», ADR-0136): the list of a project with filters,
// the card of an order and the plan of its export to Excel. Who sees what is the rule of visits
// (ADR-0053, ADR-0074): Platform admin and the Project admin — every order of the project, a
// supervisor — the orders of their current subtree, the client observer — every order, read only,
// with «Staff member» for names when the project hides them. Results are plain values;
// admin-routes.ts turns them into HTTP responses, `reports` turns the plan into an export.
import {
  type AppDatabase,
  type ExportColumn,
  type ExportSheet,
  PgDialect,
  type SQL,
  sql,
  type Transaction,
} from "@sfa/db";
import { z } from "zod";
import { messages } from "../../i18n/index.ts";
import type { CurrentUser } from "../auth/index.ts";
import type { CatalogRef, OrderCatalog } from "../catalog/index.ts";
import {
  type AdminProjectScope,
  type AdminRole,
  hiddenStaffName,
  type OrgStructure,
  type ProjectSettings,
} from "../projects/index.ts";
import { connectorKind, RETRY_ROLES } from "./order-connector.ts";

/** Who opens «Orders» (RFC-7 «Админка»): every role of the admin; the observer only reads. */
export const ORDER_VIEWER_ROLES: readonly AdminRole[] = [
  "platform_admin",
  "project_admin",
  "supervisor",
  "observer",
];

/** Filter by the hand-over to the connector; `none` — the order has no status (connector «Нет»). */
export const TRANSFER_FILTERS = ["pending", "sent", "failed", "none"] as const;
export type TransferFilter = (typeof TRANSFER_FILTERS)[number];

export type TransferStatus = "pending" | "sent" | "failed";

/**
 * The filters of the list and of its export (O-11: the file matches the list), as fields of a
 * Zod object; `reports` takes them for `kind: orders` of `POST …/exports`.
 */
export const OrderFilterFields = {
  /** Day of acceptance in the project's time zone, inclusive. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional().meta({
    description: "Day of acceptance in the project's time zone, inclusive; not before `from`",
  }),
  /** Part of the code or the name of the outlet, any case. */
  outlet: z.string().max(200).optional(),
  /** The staff member who sent the order; 400 while names are hidden from the observer. */
  user_id: z.uuid().optional(),
  transfer_status: z.enum(TRANSFER_FILTERS).optional().meta({
    description: "Hand-over to the connector; `none` — orders without one (connector «None»)",
  }),
};

/** `from` is not after `to` (ISO dates compare as strings). */
export const datesInOrder = (q: { from?: string | undefined; to?: string | undefined }) =>
  q.from === undefined || q.to === undefined || q.from <= q.to;

/** The filters of the list, the same for its export to Excel (O-11: the file matches the list). */
export interface OrderFilter {
  /** Day of acceptance in the project's time zone, inclusive (`YYYY-MM-DD`). */
  from?: string | undefined;
  to?: string | undefined;
  /** Part of the code or the name of the outlet, any case. */
  outlet?: string | undefined;
  /** The staff member who sent the order. */
  userId?: string | undefined;
  transfer?: TransferFilter | undefined;
}

export interface OrderListQuery extends OrderFilter {
  /** Opaque, from `nextCursor` of the previous page. */
  cursor?: string | undefined;
  limit: number;
}

export type OrdersFailure =
  /** The project is not visible to the user, or it has no such order: one answer for both. */
  | "not_found"
  | "forbidden"
  /** The `cursor` is not one this API gave out. */
  | "invalid_cursor"
  /** A filter by a person while names are hidden from the observer (ADR-0074 п. 4). */
  | "hidden_filter";

export type OrdersResult<T> = { ok: true; value: T } | { ok: false; reason: OrdersFailure };

const fail = (reason: OrdersFailure) => ({ ok: false, reason }) as const;

export interface Person {
  id: string;
  name: string;
}

/** A row of a directory of orders as the card shows it. */
export interface DirectoryRef {
  id: string;
  externalCode: string;
  name: string;
}

export interface Transfer {
  /** `null` — nothing to send: the connector was «Нет» when the order came. */
  status: TransferStatus | null;
  attempts: number;
  /** Short English text of the last failure (ADR-0134 п. 6). */
  error: string | null;
  transferredAt: Date | null;
  /** When the worker tries next; `null` — nothing scheduled. */
  nextAt: Date | null;
}

export interface OrderListItem {
  id: string;
  number: number;
  acceptedAt: Date;
  deliveryDate: string;
  author: Person;
  outlet: DirectoryRef;
  lineCount: number;
  totalQuantity: number;
  totalSum: string;
  totalVat: string;
  currency: string;
  deviceTotalSum: string | null;
  pricesChanged: boolean;
  transfer: Transfer;
}

export interface OrderListPage {
  orders: OrderListItem[];
  nextCursor: string | null;
}

export interface OrderCardLine {
  position: number;
  product: DirectoryRef;
  quantity: number;
  priceList: DirectoryRef;
  discountPercent: string | null;
  unitPrice: string;
  discountedUnitPrice: string;
  lineSum: string;
  vatRate: string;
  vat: string;
  weightKg: string;
}

export interface OrderCardFinalLine {
  position: number;
  product: DirectoryRef;
  quantity: number;
  discountPercent: string | null;
  unitPrice: string;
  lineSum: string;
  vat: string;
  weightKg: string;
}

export interface OrderCard extends OrderListItem {
  status: "accepted";
  createdOnDeviceAt: Date;
  visitId: string | null;
  contract: DirectoryRef;
  counterparty: DirectoryRef | null;
  warehouse: DirectoryRef;
  priceList: DirectoryRef;
  deliveryMethod: "shipment" | "pickup" | null;
  promo: DirectoryRef | null;
  promoParticipation: boolean;
  discountPercent: string | null;
  comment: string | null;
  totalWeightKg: string;
  lines: OrderCardLine[];
  finalLines: OrderCardFinalLine[];
  finalLinesAt: Date | null;
  /** The user may press «Повторить передачу»: their role, and the connector is the webhook. */
  canRetry: boolean;
}

/** What `reports` needs to queue an export of the orders (ADR-0136 п. 5). */
export interface OrderExportPlan {
  tenantId: string;
  /** Name of the file without extension: «Orders 2026-11-11». */
  title: string;
  /** The filters as received, shown again by the admin. */
  params: Record<string, unknown>;
  sheets: ExportSheet[];
  maxRows: number;
  timezone: string;
  /** Lines of «Parameters» about what is exported; `reports` adds the time zone, who and when. */
  parameters: [string, string][];
}

/** The export of orders as `reports` calls it (`POST …/exports`, `kind: orders`). */
export interface OrderExports {
  /**
   * The fields of the filters and the check of their dates, for the body of `kind: orders`: given
   * here, so that `reports` builds its schema without a static import of this module.
   */
  readonly filter: { fields: typeof OrderFilterFields; valid: typeof datesInOrder };
  prepare(
    user: CurrentUser,
    projectId: string,
    filter: OrderFilter,
    maxRows: number,
  ): Promise<OrdersResult<OrderExportPlan>>;
}

export interface OrdersAdminDeps {
  appDb: AppDatabase;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** A supervisor's subtree and the names of the members (`orgStructure` of `projects`). */
  org: Pick<OrgStructure, "subtree" | "members" | "memberNameSql">;
  /** Time zone and «Hide staff names from the client» (`projectSettings` of `projects`). */
  settings: Pick<ProjectSettings, "timezone" | "hideStaffNames">;
  /** Outlets and SKU of the orders (`orderCatalog` of `catalog`). */
  catalog: Pick<
    OrderCatalog,
    "describeOutlets" | "describeProducts" | "outletMatch" | "outletColumns" | "productColumns"
  >;
  now: () => Date;
}

interface Context {
  tenantId: string;
  projectId: string;
  userId: string;
  role: AdminRole;
  /** A supervisor's subtree; `undefined` — every staff member. */
  team: ReadonlySet<string> | undefined;
  hideNames: boolean;
  timezone: string;
}

// ---------------------------------------------------------------------------------------------
// Cursor: the acceptance time with microseconds (text of Postgres in UTC) and the id of the last
// row of a page, base64url of a JSON array. Opaque to clients.

const EXACT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface Cursor {
  exact: string;
  id: string;
}

export const encodeCursor = (c: Cursor): string =>
  Buffer.from(JSON.stringify([c.exact, c.id])).toString("base64url");

export function decodeCursor(text: string): Cursor | undefined {
  try {
    const value: unknown = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
    if (!Array.isArray(value) || value.length !== 2) return undefined;
    const [exact, id] = value;
    if (typeof exact !== "string" || !EXACT.test(exact)) return undefined;
    if (typeof id !== "string" || !UUID.test(id)) return undefined;
    return { exact, id };
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------------------------

const dialect = new PgDialect();

/** Parameterised text of a query, as the worker runs it (ADR-0076 п. 2). */
function frozen(query: SQL): { text: string; params: unknown[] } {
  const { sql: text, params } = dialect.sqlToQuery(query);
  return { text, params };
}

const uuidArray = (ids: Iterable<string>) => sql`${`{${[...ids].join(",")}}`}::uuid[]`;

/**
 * Conditions of the list and of its export over `sales_order o`: the day by the project's zone,
 * the outlet, the person, the hand-over and, for a supervisor, their subtree.
 */
function conditions(ctx: Context, filter: OrderFilter, catalog: OrdersAdminDeps["catalog"]): SQL {
  const parts: SQL[] = [sql`o.project_id = sfa_current_project_id()`];
  const zone = ctx.timezone;
  if (filter.from !== undefined) {
    parts.push(sql`o.accepted_at >= (${filter.from}::date::timestamp AT TIME ZONE ${zone})`);
  }
  if (filter.to !== undefined) {
    parts.push(sql`o.accepted_at < ((${filter.to}::date + 1)::timestamp AT TIME ZONE ${zone})`);
  }
  if (filter.userId !== undefined) parts.push(sql`o.user_id = ${filter.userId}::uuid`);
  if (ctx.team !== undefined) parts.push(sql`o.user_id = ANY(${uuidArray(ctx.team)})`);
  if (filter.transfer === "none") parts.push(sql`o.transfer_status IS NULL`);
  else if (filter.transfer !== undefined) {
    parts.push(sql`o.transfer_status = ${filter.transfer}::order_transfer_status`);
  }
  const outlet = filter.outlet?.trim();
  if (outlet) parts.push(catalog.outletMatch(sql`o.outlet_id`, outlet));
  return sql.join(parts, sql` AND `);
}

interface ListRow extends Record<string, unknown> {
  id: string;
  number: number;
  user_id: string;
  outlet_id: string;
  accepted_at: Date | string;
  exact: string;
  delivery_date: string;
  line_count: number;
  total_quantity: number;
  total_sum: string;
  total_vat: string;
  currency: string;
  device_total_sum: string | null;
  prices_changed: boolean;
  transfer_status: TransferStatus | null;
  transfer_attempts: number;
  transfer_error: string | null;
  transferred_at: Date | string | null;
  transfer_next_at: Date | string | null;
}

const LIST_COLUMNS = sql`o.id, o.number, o.user_id, o.outlet_id, o.accepted_at,
  to_char(o.accepted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS exact,
  o.delivery_date::text AS delivery_date, o.line_count, o.total_quantity, o.total_sum::text AS total_sum,
  o.total_vat::text AS total_vat, o.currency, o.device_total_sum::text AS device_total_sum,
  o.prices_changed, o.transfer_status, o.transfer_attempts, o.transfer_error, o.transferred_at,
  o.transfer_next_at`;

const dateOf = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));
const dateOrNull = (v: Date | string | null): Date | null => (v === null ? null : dateOf(v));

const unknownRef = (id: string): DirectoryRef => ({
  id,
  externalCode: "",
  name: messages().common.notFound,
});

export class OrdersAdmin implements OrderExports {
  private readonly deps: OrdersAdminDeps;
  readonly filter = { fields: OrderFilterFields, valid: datesInOrder };

  constructor(deps: OrdersAdminDeps) {
    this.deps = deps;
  }

  private async context(user: CurrentUser, projectId: string): Promise<OrdersResult<Context>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return fail("not_found");
    if (!ORDER_VIEWER_ROLES.includes(scope.role)) return fail("forbidden");
    const ctx = { tenantId: scope.tenantId, projectId, userId: user.id };
    // The structure as it is now, as for visits (ADR-0053 п. 1).
    const extra = await this.deps.appDb.withContext(
      ctx,
      async (tx) => ({
        team:
          scope.role === "supervisor"
            ? new Set(await this.deps.org.subtree(tx, projectId, user.id))
            : undefined,
        hideNames:
          scope.role === "observer" &&
          ((await this.deps.settings.hideStaffNames(tx, projectId)) ?? false),
        timezone: (await this.deps.settings.timezone(tx, projectId)) ?? "UTC",
      }),
      { accessMode: "read only" },
    );
    return { ok: true, value: { ...ctx, role: scope.role, ...extra } };
  }

  /** Names of the staff of the project; a former member — «Former member», hidden — «Staff member». */
  private async people(tx: Transaction, ctx: Context): Promise<(id: string) => Person> {
    if (ctx.hideNames) return (id) => ({ id, name: hiddenStaffName() });
    const members = new Map(
      (await this.deps.org.members(tx, ctx.projectId)).map((m) => [m.id, m.name]),
    );
    return (id) => ({ id, name: members.get(id) ?? messages().visits.formerMember });
  }

  private item(
    row: ListRow,
    person: (id: string) => Person,
    outlets: Map<string, CatalogRef>,
  ): OrderListItem {
    return {
      id: row.id,
      number: row.number,
      acceptedAt: dateOf(row.accepted_at),
      deliveryDate: row.delivery_date,
      author: person(row.user_id),
      outlet: outlets.get(row.outlet_id) ?? unknownRef(row.outlet_id),
      lineCount: row.line_count,
      totalQuantity: row.total_quantity,
      totalSum: row.total_sum,
      totalVat: row.total_vat,
      currency: row.currency,
      deviceTotalSum: row.device_total_sum,
      pricesChanged: row.prices_changed,
      transfer: {
        status: row.transfer_status,
        attempts: row.transfer_attempts,
        error: row.transfer_error,
        transferredAt: dateOrNull(row.transferred_at),
        nextAt: dateOrNull(row.transfer_next_at),
      },
    };
  }

  /** Orders of the project by the filters, newest accepted first, a page at a time. */
  async list(
    user: CurrentUser,
    projectId: string,
    query: OrderListQuery,
  ): Promise<OrdersResult<OrderListPage>> {
    const scoped = await this.context(user, projectId);
    if (!scoped.ok) return scoped;
    const ctx = scoped.value;
    if (ctx.hideNames && query.userId !== undefined) return fail("hidden_filter");
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && !after) return fail("invalid_cursor");
    const where = conditions(ctx, query, this.deps.catalog);
    const page = await this.deps.appDb.withContext(
      ctx,
      async (tx) => {
        const rows = (
          await tx.execute<ListRow>(sql`
            SELECT ${LIST_COLUMNS} FROM sales_order o
             WHERE ${where}
               ${after ? sql`AND (o.accepted_at, o.id) < (${after.exact}::timestamptz, ${after.id}::uuid)` : sql``}
             ORDER BY o.accepted_at DESC, o.id DESC
             LIMIT ${query.limit + 1}`)
        ).rows;
        const shown = rows.slice(0, query.limit);
        const person = await this.people(tx, ctx);
        const outlets = await this.deps.catalog.describeOutlets(
          tx,
          shown.map((r) => r.outlet_id),
        );
        const last = shown.at(-1);
        return {
          orders: shown.map((r) => this.item(r, person, outlets)),
          nextCursor:
            rows.length > query.limit && last
              ? encodeCursor({ exact: last.exact, id: last.id })
              : null,
        };
      },
      { accessMode: "read only" },
    );
    return { ok: true, value: page };
  }

  /** The card of an order; another team's order (supervisor) is answered as a missing one. */
  async get(
    user: CurrentUser,
    projectId: string,
    orderId: string,
  ): Promise<OrdersResult<OrderCard>> {
    const scoped = await this.context(user, projectId);
    if (!scoped.ok) return scoped;
    const ctx = scoped.value;
    const card = await this.deps.appDb.withContext(
      ctx,
      async (tx): Promise<OrderCard | undefined> => {
        const [row] = (
          await tx.execute<
            ListRow & {
              created_on_device_at: Date | string;
              visit_id: string | null;
              contract_id: string;
              warehouse_id: string;
              price_list_id: string;
              delivery_method: "shipment" | "pickup" | null;
              promo_id: string | null;
              promo_participation: boolean;
              discount_percent: string | null;
              comment: string | null;
              total_weight_kg: string;
              final_lines_at: Date | string | null;
            }
          >(sql`
            SELECT ${LIST_COLUMNS}, o.created_on_device_at, o.visit_id, o.contract_id, o.warehouse_id,
                   o.price_list_id, o.delivery_method, o.promo_id, o.promo_participation,
                   o.discount_percent::text AS discount_percent, o.comment,
                   o.total_weight_kg::text AS total_weight_kg, o.final_lines_at
              FROM sales_order o
             WHERE o.id = ${orderId}::uuid AND o.project_id = sfa_current_project_id()`)
        ).rows;
        if (!row || (ctx.team && !ctx.team.has(row.user_id))) return undefined;
        const lines = (
          await tx.execute<{
            position: number;
            product_id: string;
            quantity: number;
            price_list_id: string;
            discount_percent: string | null;
            unit_price: string;
            discounted_unit_price: string;
            line_sum: string;
            vat_rate: string;
            vat: string;
            weight_kg: string;
          }>(sql`
            SELECT position, product_id, quantity, price_list_id,
                   discount_percent::text AS discount_percent, unit_price::text AS unit_price,
                   discounted_unit_price::text AS discounted_unit_price, line_sum::text AS line_sum,
                   vat_rate::text AS vat_rate, vat::text AS vat, weight_kg::text AS weight_kg
              FROM sales_order_line
             WHERE order_id = ${orderId}::uuid AND project_id = sfa_current_project_id()
             ORDER BY position`)
        ).rows;
        const finals = (
          await tx.execute<{
            position: number;
            product_id: string;
            quantity: number;
            discount_percent: string | null;
            unit_price: string;
            line_sum: string;
            vat: string;
            weight_kg: string;
          }>(sql`
            SELECT position, product_id, quantity, discount_percent::text AS discount_percent,
                   unit_price::text AS unit_price, line_sum::text AS line_sum, vat::text AS vat,
                   weight_kg::text AS weight_kg
              FROM sales_order_final_line
             WHERE order_id = ${orderId}::uuid AND project_id = sfa_current_project_id()
             ORDER BY position`)
        ).rows;
        const refs = await directoryRefs(tx, {
          contract: [row.contract_id],
          warehouse: [row.warehouse_id],
          price_list: [row.price_list_id, ...lines.map((l) => l.price_list_id)],
          promo: row.promo_id === null ? [] : [row.promo_id],
        });
        const [counterparty] = (
          await tx.execute<{ id: string; external_code: string; name: string }>(sql`
            SELECT c.id, c.external_code, c.name FROM contract k
              JOIN counterparty c ON c.id = k.counterparty_id
             WHERE k.id = ${row.contract_id}::uuid`)
        ).rows;
        const person = await this.people(tx, ctx);
        const outlets = await this.deps.catalog.describeOutlets(tx, [row.outlet_id]);
        const products = await this.deps.catalog.describeProducts(tx, [
          ...lines.map((l) => l.product_id),
          ...finals.map((l) => l.product_id),
        ]);
        const ref = (id: string) => refs.get(id) ?? unknownRef(id);
        const product = (id: string) => products.get(id) ?? unknownRef(id);
        const canRetry = RETRY_ROLES.includes(ctx.role) && (await connectorKind(tx)) === "webhook";
        return {
          ...this.item(row, person, outlets),
          status: "accepted",
          createdOnDeviceAt: dateOf(row.created_on_device_at),
          visitId: row.visit_id,
          contract: ref(row.contract_id),
          counterparty: counterparty
            ? {
                id: counterparty.id,
                externalCode: counterparty.external_code,
                name: counterparty.name,
              }
            : null,
          warehouse: ref(row.warehouse_id),
          priceList: ref(row.price_list_id),
          deliveryMethod: row.delivery_method,
          promo: row.promo_id === null ? null : ref(row.promo_id),
          promoParticipation: row.promo_participation,
          discountPercent: row.discount_percent,
          comment: row.comment,
          totalWeightKg: row.total_weight_kg,
          lines: lines.map((l) => ({
            position: l.position,
            product: product(l.product_id),
            quantity: l.quantity,
            priceList: ref(l.price_list_id),
            discountPercent: l.discount_percent,
            unitPrice: l.unit_price,
            discountedUnitPrice: l.discounted_unit_price,
            lineSum: l.line_sum,
            vatRate: l.vat_rate,
            vat: l.vat,
            weightKg: l.weight_kg,
          })),
          finalLines: finals.map((l) => ({
            position: l.position,
            product: product(l.product_id),
            quantity: l.quantity,
            discountPercent: l.discount_percent,
            unitPrice: l.unit_price,
            lineSum: l.line_sum,
            vat: l.vat,
            weightKg: l.weight_kg,
          })),
          finalLinesAt: dateOrNull(row.final_lines_at),
          canRetry,
        };
      },
      { accessMode: "read only" },
    );
    return card ? { ok: true, value: card } : fail("not_found");
  }

  /**
   * The export of the list's filters to Excel (ADR-0136 п. 5): sheet «Orders» — a row per order,
   * as the list; sheet «Lines» — a row per line of those orders. The worker runs the queries as
   * they are frozen here: they hold ids, and names of people are read when the worker runs them
   * (`memberNameSql`); the observer's hidden names are a constant.
   */
  async prepare(
    user: CurrentUser,
    projectId: string,
    filter: OrderFilter,
    maxRows: number,
  ): Promise<OrdersResult<OrderExportPlan>> {
    const scoped = await this.context(user, projectId);
    if (!scoped.ok) return scoped;
    const ctx = scoped.value;
    if (ctx.hideNames && filter.userId !== undefined) return fail("hidden_filter");
    // Only the employee of the filter is named now, for the sheet «Parameters» (as the reports do).
    const person =
      filter.userId === undefined
        ? undefined
        : await this.deps.appDb.withContext(
            ctx,
            async (tx) => (await this.people(tx, ctx))(filter.userId as string),
            { accessMode: "read only" },
          );
    const m = messages().orders.export;
    const where = conditions(ctx, filter, this.deps.catalog);
    const author = ctx.hideNames
      ? sql`${hiddenStaffName()}::text`
      : sql`coalesce(${this.deps.org.memberNameSql(sql`o.user_id`)}, ${messages().visits.formerMember}::text)`;
    const outlet = this.deps.catalog.outletColumns(sql`o.outlet_id`);
    const yesNo = { true: m.yes, false: m.no };
    const transferOptions: Record<string, string> = {
      pending: m.transfer.pending,
      sent: m.transfer.sent,
      failed: m.transfer.failed,
    };
    const methods: Record<string, string> = { shipment: m.shipment, pickup: m.pickup };
    const ref = (table: string, column: string, alias = "o") =>
      sql`(SELECT r.name FROM ${sql.identifier(table)} r WHERE r.id = ${sql.identifier(alias)}.${sql.identifier(column)})`;
    const ordersColumns: [ExportColumn, SQL][] = [
      [{ field: "order.number", label: m.number, type: "integer" }, sql`o.number`],
      [{ field: "order.accepted_at", label: m.acceptedAt, type: "datetime" }, sql`o.accepted_at`],
      [
        { field: "order.delivery_date", label: m.deliveryDate, type: "date" },
        sql`o.delivery_date::text`,
      ],
      [{ field: "order.user", label: m.employee, type: "text" }, author],
      [{ field: "outlet.code", label: m.outletCode, type: "text" }, outlet.code],
      [{ field: "outlet.name", label: m.outlet, type: "text" }, outlet.name],
      [
        { field: "order.contract", label: m.contract, type: "text" },
        ref("contract", "contract_id"),
      ],
      [
        { field: "order.counterparty", label: m.counterparty, type: "text" },
        sql`(SELECT c.name FROM contract k JOIN counterparty c ON c.id = k.counterparty_id WHERE k.id = o.contract_id)`,
      ],
      [
        { field: "order.warehouse", label: m.warehouse, type: "text" },
        ref("warehouse", "warehouse_id"),
      ],
      [
        { field: "order.price_list", label: m.priceList, type: "text" },
        ref("price_list", "price_list_id"),
      ],
      [
        { field: "order.delivery_method", label: m.deliveryMethod, type: "text", options: methods },
        sql`o.delivery_method::text`,
      ],
      [{ field: "order.promo", label: m.promo, type: "text" }, ref("promo", "promo_id")],
      [
        {
          field: "order.promo_participation",
          label: m.promoParticipation,
          type: "text",
          options: yesNo,
        },
        sql`o.promo_participation::text`,
      ],
      [
        { field: "order.discount_percent", label: m.discount, type: "number" },
        sql`o.discount_percent`,
      ],
      [{ field: "order.comment", label: m.comment, type: "text" }, sql`o.comment`],
      [{ field: "order.line_count", label: m.lines, type: "integer" }, sql`o.line_count`],
      [
        { field: "order.total_quantity", label: m.quantity, type: "integer" },
        sql`o.total_quantity`,
      ],
      [{ field: "order.total_sum", label: m.sum, type: "money" }, sql`o.total_sum`],
      [{ field: "order.total_vat", label: m.vat, type: "money" }, sql`o.total_vat`],
      [{ field: "order.total_weight_kg", label: m.weight, type: "number" }, sql`o.total_weight_kg`],
      [
        { field: "order.device_total_sum", label: m.deviceSum, type: "money" },
        sql`o.device_total_sum`,
      ],
      [
        { field: "order.prices_changed", label: m.pricesChanged, type: "text", options: yesNo },
        sql`o.prices_changed::text`,
      ],
      [{ field: "order.currency", label: m.currency, type: "text" }, sql`o.currency`],
      [
        {
          field: "order.transfer_status",
          label: m.transferStatus,
          type: "text",
          options: transferOptions,
        },
        sql`o.transfer_status::text`,
      ],
      [
        { field: "order.transfer_error", label: m.transferError, type: "text" },
        sql`o.transfer_error`,
      ],
      [{ field: "order.id", label: m.orderId, type: "text" }, sql`o.id::text`],
    ];
    const line = this.deps.catalog.productColumns(sql`l.product_id`);
    const linesColumns: [ExportColumn, SQL][] = [
      [{ field: "order.number", label: m.number, type: "integer" }, sql`o.number`],
      [{ field: "order.accepted_at", label: m.acceptedAt, type: "datetime" }, sql`o.accepted_at`],
      [{ field: "order.user", label: m.employee, type: "text" }, author],
      [{ field: "outlet.code", label: m.outletCode, type: "text" }, outlet.code],
      [{ field: "outlet.name", label: m.outlet, type: "text" }, outlet.name],
      [{ field: "line.position", label: m.position, type: "integer" }, sql`l.position + 1`],
      [{ field: "product.code", label: m.productCode, type: "text" }, line.code],
      [{ field: "product.name", label: m.product, type: "text" }, line.name],
      [{ field: "line.quantity", label: m.quantity, type: "integer" }, sql`l.quantity`],
      [
        { field: "line.price_list", label: m.priceList, type: "text" },
        ref("price_list", "price_list_id", "l"),
      ],
      [
        { field: "line.discount_percent", label: m.discount, type: "number" },
        sql`l.discount_percent`,
      ],
      [{ field: "line.unit_price", label: m.unitPrice, type: "money" }, sql`l.unit_price`],
      [
        { field: "line.discounted_unit_price", label: m.discountedPrice, type: "money" },
        sql`l.discounted_unit_price`,
      ],
      [{ field: "line.line_sum", label: m.sum, type: "money" }, sql`l.line_sum`],
      [{ field: "line.vat_rate", label: m.vatRate, type: "number" }, sql`l.vat_rate`],
      [{ field: "line.vat", label: m.vat, type: "money" }, sql`l.vat`],
      [{ field: "line.weight_kg", label: m.weight, type: "number" }, sql`l.weight_kg`],
      [{ field: "order.id", label: m.orderId, type: "text" }, sql`o.id::text`],
    ];
    const select = (columns: [ExportColumn, SQL][]) =>
      sql.join(
        columns.map(([, value], i) => sql`${value} AS ${sql.raw(`c${i}`)}`),
        sql`, `,
      );
    const orders = sql`
      SELECT ${select(ordersColumns)} FROM sales_order o
       WHERE ${where}
       ORDER BY o.accepted_at DESC, o.id DESC
       LIMIT ${maxRows + 1}`;
    const lines = sql`
      SELECT ${select(linesColumns)} FROM sales_order o
        JOIN sales_order_line l ON l.order_id = o.id AND l.project_id = o.project_id
       WHERE ${where}
       ORDER BY o.accepted_at DESC, o.id DESC, l.position
       LIMIT ${maxRows + 1}`;
    const today = localDay(this.deps.now(), ctx.timezone);
    const parameters: [string, string][] = [
      [m.what, m.title],
      [
        m.period,
        filter.from === undefined && filter.to === undefined
          ? m.allDates
          : `${filter.from ?? "…"} – ${filter.to ?? "…"}`,
      ],
      ...(filter.outlet?.trim() ? [[m.outlet, filter.outlet.trim()] as [string, string]] : []),
      ...(person ? [[m.employee, person.name] as [string, string]] : []),
      ...(filter.transfer === undefined
        ? []
        : [
            [
              m.transferStatus,
              filter.transfer === "none" ? m.transfer.none : transferOptions[filter.transfer],
            ] as [string, string],
          ]),
    ];
    return {
      ok: true,
      value: {
        tenantId: ctx.tenantId,
        title: `${m.title} ${today}`,
        params: {
          ...(filter.from === undefined ? {} : { from: filter.from }),
          ...(filter.to === undefined ? {} : { to: filter.to }),
          ...(filter.outlet === undefined ? {} : { outlet: filter.outlet }),
          ...(filter.userId === undefined ? {} : { user_id: filter.userId }),
          ...(filter.transfer === undefined ? {} : { transfer_status: filter.transfer }),
        },
        sheets: [
          {
            name: m.ordersSheet,
            query: frozen(orders),
            columns: ordersColumns.map(([c]) => c),
            labelled: [],
          },
          {
            name: m.linesSheet,
            query: frozen(lines),
            columns: linesColumns.map(([c]) => c),
            labelled: [],
          },
        ],
        maxRows,
        timezone: ctx.timezone,
        parameters,
      },
    };
  }
}

/** `YYYY-MM-DD` of `at` in `timezone`. */
function localDay(at: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(at);
}

type DirectoryTable = "contract" | "warehouse" | "price_list" | "promo";

/** Rows of the directories of orders by id, deactivated ones included: the card names them. */
async function directoryRefs(
  tx: Transaction,
  ids: Record<DirectoryTable, string[]>,
): Promise<Map<string, DirectoryRef>> {
  const found = new Map<string, DirectoryRef>();
  for (const [table, list] of Object.entries(ids) as [DirectoryTable, string[]][]) {
    if (list.length === 0) continue;
    const rows = (
      await tx.execute<{ id: string; external_code: string; name: string }>(sql`
        SELECT id, external_code, name FROM ${sql.identifier(table)}
         WHERE id = ANY(${uuidArray(new Set(list))})`)
    ).rows;
    for (const r of rows)
      found.set(r.id, { id: r.id, externalCode: r.external_code, name: r.name });
  }
  return found;
}
