// Databases and working rows for integration tests: a fresh copy of the migrated template per test
// file; rows are written as the schema owner (BYPASSRLS), the way the API would have left them.
import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { inject } from "vitest";

export const TEMPLATE_DB = "sfa_template";
/** Test-only passwords in the throwaway container. */
export const ROLE_PASSWORD = "test-only-role-password";
export const OWNER_ROLE = "sfa_owner";
const OWNER_PASSWORD = "test-only-owner-password";
/** Schema owner as in production (ADR-0007): NOSUPERUSER, BYPASSRLS, CREATEROLE. */
export const CREATE_OWNER_SQL = `CREATE ROLE ${OWNER_ROLE} LOGIN NOSUPERUSER BYPASSRLS CREATEROLE NOCREATEDB PASSWORD '${OWNER_PASSWORD}'`;

export function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

function asUser(url: string, user: string, password: string): string {
  const u = new URL(url);
  u.username = user;
  u.password = password;
  return u.toString();
}

export const asOwner = (url: string) => asUser(url, OWNER_ROLE, OWNER_PASSWORD);

export interface TestDatabase {
  ownerUrl: string;
  appUrl: string;
}

export async function migratedDatabase(): Promise<TestDatabase> {
  const name = `t_${randomBytes(6).toString("hex")}`;
  await query(
    inject("pgUrl"),
    `CREATE DATABASE ${name} TEMPLATE ${TEMPLATE_DB} OWNER ${OWNER_ROLE}`,
  );
  const ownerUrl = asOwner(withDatabase(inject("pgUrl"), name));
  return { ownerUrl, appUrl: asUser(ownerUrl, "sfa_app", ROLE_PASSWORD) };
}

/** One query on its own connection (owner URL in tests). */
export async function query<R extends pg.QueryResultRow = pg.QueryResultRow>(
  url: string,
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<R>(text, params)).rows;
  } finally {
    await client.end();
  }
}

/** Questions of every type (RFC-2) in one template; `on_shelf`, `price`, `sku_facings` are per SKU. */
const CONFIG = {
  schema_version: 1,
  currency: "PLN",
  templates: [
    {
      key: "standard",
      blocks: [
        {
          key: "general",
          questions: [
            { key: "visited", type: "boolean" },
            { key: "facings", type: "number" },
            { key: "comment", type: "text" },
            { key: "format", type: "select" },
            { key: "displays", type: "multiselect" },
            { key: "shelf_photo", type: "photo" },
            { key: "delivery", type: "date" },
            { key: "promo_period", type: "daterange" },
          ],
        },
        {
          key: "sku",
          repeat: { mode: "per_product" },
          questions: [
            { key: "on_shelf", type: "boolean" },
            { key: "price", type: "money" },
            { key: "sku_facings", type: "number" },
          ],
        },
      ],
    },
  ],
};

/** A project with its people, outlets, SKU and a published config — what the facts refer to. */
export interface World {
  tenant: string;
  project: string;
  ctx: { tenantId: string; projectId: string };
  /** Field worker, their supervisor, a project admin. */
  worker: string;
  supervisor: string;
  admin: string;
  outlet: string;
  outlet2: string;
  products: [string, string];
  rule: string;
}

/** Inserts a tenant and a project in Europe/Warsaw with everything of `World`. */
export async function createWorld(url: string, name = "World"): Promise<World> {
  const w: World = {
    tenant: randomUUID(),
    project: randomUUID(),
    ctx: { tenantId: "", projectId: "" },
    worker: randomUUID(),
    supervisor: randomUUID(),
    admin: randomUUID(),
    outlet: randomUUID(),
    outlet2: randomUUID(),
    products: [randomUUID(), randomUUID()],
    rule: randomUUID(),
  };
  w.ctx = { tenantId: w.tenant, projectId: w.project };
  const q = (text: string, params: unknown[]) => query(url, text, params);
  await q(`INSERT INTO tenant (id, name) VALUES ($1, $2)`, [w.tenant, `${name} ${w.tenant}`]);
  await q(
    `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, $3, 'Europe/Warsaw')`,
    [w.project, w.tenant, name],
  );
  for (const [id, label] of [
    [w.worker, "Worker"],
    [w.supervisor, "Supervisor"],
    [w.admin, "Admin"],
  ] as const) {
    await q(`INSERT INTO "user" (id, email, name) VALUES ($1, $2, $3)`, [
      id,
      `${id}@example.test`,
      `${label} ${name}`,
    ]);
  }
  const member = (user: string, role: string, supervisor: string | null) =>
    q(
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role, supervisor_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [w.tenant, w.project, user, role, supervisor],
    );
  await member(w.supervisor, "supervisor", null);
  await member(w.worker, "field_worker", w.supervisor);
  await member(w.admin, "project_admin", null);
  for (const [id, code, chain] of [
    [w.outlet, "O1", "Biedronka"],
    [w.outlet2, "O2", "Lidl"],
  ] as const) {
    await q(
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, city, chain, timezone,
                           latitude, longitude, attributes)
       VALUES ($1, $2, $3, $4, $5, 'Gdańsk', $6, 'Europe/Warsaw', 54.35, 18.65, '{"Format": "S"}')`,
      [id, w.tenant, w.project, code, `Shop ${code}`, chain],
    );
  }
  for (const [i, id] of w.products.entries()) {
    await q(
      `INSERT INTO product (id, tenant_id, project_id, external_code, name, brand, attributes)
       VALUES ($1, $2, $3, $4, $5, 'Brand', '{"rrp": "5.00"}')`,
      [id, w.tenant, w.project, `P${i + 1}`, `SKU ${i + 1}`],
    );
  }
  await q(
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 1, $3, $4)`,
    [w.tenant, w.project, JSON.stringify(CONFIG), w.admin],
  );
  await q(
    `INSERT INTO visit_plan_rule (id, tenant_id, project_id, user_id, outlet_id, weekdays, valid_from)
     VALUES ($1, $2, $3, $4, $5, '{1,2,3,4,5,6,7}', '2026-10-01')`,
    [w.rule, w.tenant, w.project, w.worker, w.outlet],
  );
  return w;
}

/** A planned visit of the worker in the first outlet; returns its id. */
export async function addPlan(url: string, w: World, date: string, outlet = w.outlet) {
  const id = randomUUID();
  await query(
    url,
    `INSERT INTO visit_plan (id, tenant_id, project_id, user_id, outlet_id, plan_date, rule_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, w.tenant, w.project, w.worker, outlet, date, w.rule],
  );
  return id;
}

export interface VisitInput {
  date: string;
  /** Default — the first outlet. */
  outlet?: string;
  plan?: string;
  status?: "completed" | "cancelled";
  revision?: number;
  answers?: { key: string; value: unknown; product?: string }[];
  /** Photos of the visit: uploaded unless `pending`, in the visit unless `removed`. */
  photos?: { key: string; takenAt?: string; pending?: boolean; removed?: boolean }[];
}

/** A received visit with its answers and photos; returns its id and photo ids. */
export async function addVisit(url: string, w: World, input: VisitInput) {
  const id = randomUUID();
  const cancelled = input.status === "cancelled";
  await query(
    url,
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                        status, started_at, finished_at, local_date, device_time, content_hash,
                        visit_plan_id, cancel_reason_key, cancelled_at, duration_seconds, distance_m,
                        outside_geofence, revision)
     VALUES ($1, $2, $3, $4, $5, 1, 'standard', $6, $7::date + time '09:00', $7::date + time '09:20',
             $7, $7::date + time '09:21', 'hash', $8, $9, $10, 1200, 15, false, $11)`,
    [
      id,
      w.tenant,
      w.project,
      w.worker,
      input.outlet ?? w.outlet,
      input.status ?? "completed",
      input.date,
      input.plan ?? null,
      cancelled ? "outlet_closed" : null,
      cancelled ? `${input.date} 09:20` : null,
      input.revision ?? 1,
    ],
  );
  await setAnswers(url, w, id, input.date, input.answers ?? []);
  const photos: string[] = [];
  for (const photo of input.photos ?? []) {
    const photoId = randomUUID();
    photos.push(photoId);
    await query(
      url,
      `INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, question_key, storage_key,
                          taken_at, source, upload_status, size_bytes, sha256, uploaded_at,
                          expires_at, removed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'camera', $9, $10, $11, $12, $13, $14)`,
      [
        photoId,
        w.tenant,
        w.project,
        id,
        input.date,
        photo.key,
        `${w.project}/2026/10/${id}/${photoId}.jpg`,
        photo.takenAt ?? `${input.date} 09:05`,
        photo.pending ? "pending" : "uploaded",
        photo.pending ? null : 1000,
        photo.pending ? null : "a".repeat(64),
        photo.pending ? null : `${input.date} 10:00`,
        photo.pending ? null : "2027-10-01",
        photo.removed ? `${input.date} 11:00` : null,
      ],
    );
  }
  return { id, photos };
}

/** Replaces the answers of a visit (a correction). */
export async function setAnswers(
  url: string,
  w: World,
  visit: string,
  date: string,
  answers: NonNullable<VisitInput["answers"]>,
) {
  await query(url, `DELETE FROM answer WHERE visit_id = $1`, [visit]);
  for (const a of answers) {
    await query(
      url,
      `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, product_id, value)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [w.tenant, w.project, visit, date, a.key, a.product ?? null, JSON.stringify(a.value)],
    );
  }
}

/** A task of the supervisor for the worker; returns its id. */
export async function addTask(url: string, w: World, createdAt: string, due: string) {
  const id = randomUUID();
  await query(
    url,
    `INSERT INTO visit_task (id, tenant_id, project_id, author_id, assignee_id, outlet_id, due_date,
                             description, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'Check the display', $8, $8)`,
    [id, w.tenant, w.project, w.supervisor, w.worker, w.outlet, due, createdAt],
  );
  return id;
}

/** An event as `reportsOutbox.enqueue` of the API writes it. */
export async function enqueue(
  url: string,
  w: World,
  kind: string,
  payload: Record<string, unknown> = {},
) {
  await query(
    url,
    `INSERT INTO rpt_outbox (tenant_id, project_id, kind, payload) VALUES ($1, $2, $3, $4)`,
    [w.tenant, w.project, kind, JSON.stringify(payload)],
  );
}

/**
 * A phone of a user with a live mobile session and a push token, as the API leaves it after sign-in
 * and `PUT /me/push-token` (ADR-0116 п. 3); returns the device id.
 */
export async function addPushDevice(
  url: string,
  user: string,
  token: string,
  prefs: Record<string, boolean> = {},
) {
  const [device] = await query<{ id: string }>(
    url,
    `INSERT INTO device (user_id, client_device_id, model, os_version, app_version, push_token,
                         push_platform, push_locale, push_token_updated_at, push_prefs)
     VALUES ($1, $2, 'Pixel', 'Android 15', '1.3.0', $3, 'android', 'ru', now(), $4) RETURNING id`,
    [user, randomUUID(), token, JSON.stringify(prefs)],
  );
  const id = device?.id as string;
  await query(url, `INSERT INTO auth_session (user_id, app, device_id) VALUES ($1, 'mobile', $2)`, [
    user,
    id,
  ]);
  return id;
}

/** A row of push_outbox as a writer of an event leaves it (task P.4); returns its id. */
export async function addPush(
  url: string,
  w: World,
  kind: string,
  recipients: string[],
  /** How long ago it was written. */
  age = "0 s",
) {
  const [row] = await query<{ id: string }>(
    url,
    `INSERT INTO push_outbox (tenant_id, project_id, kind, entity_id, recipients, created_at)
     VALUES ($1, $2, $3, $4, $5, now() - $6::interval) RETURNING id`,
    [w.tenant, w.project, kind, kind === "sync" ? null : randomUUID(), recipients, age],
  );
  return String(row?.id);
}

/** Rows of a mart of the project (owner, all columns but refreshed_at), in a stable order. */
export async function mart(url: string, table: string, w: World, orderBy: string) {
  const rows = await query(
    url,
    `SELECT * FROM rpt.${table} WHERE project_id = $1 ORDER BY ${orderBy}`,
    [w.project],
  );
  return rows.map(({ refreshed_at: _, ...row }) => row);
}

/** Every mart of the project, for comparing a rebuild with event processing. */
export async function allMarts(url: string, w: World) {
  return {
    dim_outlet: await mart(url, "dim_outlet", w, "outlet_id"),
    dim_product: await mart(url, "dim_product", w, "product_id"),
    dim_user: await mart(url, "dim_user", w, "user_id"),
    fact_visit: await mart(url, "fact_visit", w, "visit_id"),
    fact_answer: await mart(
      url,
      "fact_answer",
      w,
      "visit_id, question_key, product_id NULLS FIRST, val_option NULLS FIRST",
    ),
    fact_photo: await mart(url, "fact_photo", w, "photo_id"),
    fact_plan: await mart(url, "fact_plan", w, "plan_id"),
    fact_task: await mart(url, "fact_task", w, "task_id"),
    fact_order: await mart(url, "fact_order", w, "order_id"),
    fact_order_line: await mart(url, "fact_order_line", w, "order_id, position"),
    // `change_seq` differs between two writes of the same row.
    last_price: (await mart(url, "last_price", w, "outlet_id, product_id, question_key")).map(
      ({ change_seq: _, ...row }) => row,
    ),
  };
}

/** Directories of an order (ADR-0128): a price list, a warehouse, a counterparty, a contract. */
export interface OrderWorld {
  priceList: string;
  warehouse: string;
  counterparty: string;
  contract: string;
}

export async function addOrderDirectories(url: string, w: World): Promise<OrderWorld> {
  const d: OrderWorld = {
    priceList: randomUUID(),
    warehouse: randomUUID(),
    counterparty: randomUUID(),
    contract: randomUUID(),
  };
  const base = [w.tenant, w.project];
  await query(
    url,
    `INSERT INTO price_list (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'PL1', 'Base')`,
    [d.priceList, ...base],
  );
  await query(
    url,
    `INSERT INTO warehouse (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'W1', 'Main')`,
    [d.warehouse, ...base],
  );
  await query(
    url,
    `INSERT INTO counterparty (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'K1', 'Shop Ltd')`,
    [d.counterparty, ...base],
  );
  await query(
    url,
    `INSERT INTO contract (id, tenant_id, project_id, external_code, name, outlet_id,
                           counterparty_id, price_list_id, warehouse_id)
     VALUES ($1, $2, $3, 'C1', 'Contract 1', $4, $5, $6, $7)`,
    [d.contract, ...base, w.outlet, d.counterparty, d.priceList, d.warehouse],
  );
  return d;
}

/** A line of a test order: what the server computed for it. */
export interface OrderLineInput {
  product: string;
  quantity: number;
  lineSum: string;
  vat: string;
  weightKg: string;
}

/** What a test order holds besides its number and transfer; totals are the sums of the lines. */
export interface OrderContent {
  acceptedAt?: string | undefined;
  visitId?: string | undefined;
  lines?: OrderLineInput[] | undefined;
}

/**
 * An accepted order of the worker, as `PUT /orders/{uuid}` of the API writes it: by default one
 * line of 3 × 100 EUR, accepted on 2026-11-11 at 07:30Z.
 */
export async function addOrder(
  url: string,
  w: World,
  d: OrderWorld,
  number: number,
  transfer: { status: "pending" | null; nextAt: string | null } = {
    status: "pending",
    nextAt: "2026-11-11T08:00:00Z",
  },
  content: OrderContent = {},
): Promise<string> {
  const id = randomUUID();
  const lines = content.lines ?? [
    { product: w.products[0], quantity: 3, lineSum: "300", vat: "54.1", weightKg: "1.5" },
  ];
  const total = (pick: (l: OrderLineInput) => string) =>
    lines.reduce((sum, l) => sum + Math.round(Number(pick(l)) * 10_000), 0) / 10_000;
  const quantity = lines.reduce((sum, l) => sum + l.quantity, 0);
  await query(
    url,
    `INSERT INTO sales_order (id, tenant_id, project_id, number, user_id, outlet_id, contract_id,
                              warehouse_id, price_list_id, delivery_date, currency, line_count,
                              total_quantity, total_sum, total_vat, total_weight_kg,
                              device_total_sum, content_hash, created_on_device_at, accepted_at,
                              transfer_status, transfer_next_at, visit_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, '2026-11-12', 'EUR', $10, $11, $12, $13, $14, $12,
             'hash', '2026-11-11T07:00:00Z', $15, $16, $17, $18)`,
    [
      id,
      w.tenant,
      w.project,
      number,
      w.worker,
      w.outlet,
      d.contract,
      d.warehouse,
      d.priceList,
      lines.length,
      quantity,
      total((l) => l.lineSum),
      total((l) => l.vat),
      total((l) => l.weightKg),
      content.acceptedAt ?? "2026-11-11T07:30:00Z",
      transfer.status,
      transfer.nextAt,
      content.visitId ?? null,
    ],
  );
  for (const [position, l] of lines.entries()) {
    await query(
      url,
      `INSERT INTO sales_order_line (tenant_id, project_id, order_id, position, product_id, quantity,
                                     price_list_id, unit_price, discounted_unit_price, line_sum,
                                     vat_rate, vat, weight_kg)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 100, 100, $8, 22, $9, $10)`,
      [
        w.tenant,
        w.project,
        id,
        position,
        l.product,
        l.quantity,
        d.priceList,
        l.lineSum,
        l.vat,
        l.weightKg,
      ],
    );
  }
  return id;
}
