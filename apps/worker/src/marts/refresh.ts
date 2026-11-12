// Rewriting mart rows from the working tables (RFC-5 «Обновление витрин», ADR-0062, ADR-0064). Every
// function runs in a transaction with the context of one project, so RLS limits both the working
// rows it reads and the mart rows it writes to that project. A refresh reads the current state and
// replaces whatever the marts hold for its scope: running it again, or after any later change, gives
// the same rows — the idempotence events and `rebuild-reports` rely on.
import { LAST_PRICE_DAYS, sql, type Transaction } from "@sfa/db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A Postgres array parameter: drizzle would expand a JS array into a list of parameters. */
function arrayParam(values: readonly string[], pattern: RegExp, type: "uuid" | "date") {
  for (const value of values) {
    if (!pattern.test(value)) throw new Error(`not a ${type}: ${value}`);
  }
  const literal = `{${values.join(",")}}`;
  return type === "uuid" ? sql`${literal}::uuid[]` : sql`${literal}::date[]`;
}
export const uuids = (values: readonly string[]) => arrayParam(values, UUID, "uuid");
export const dates = (values: readonly string[]) => arrayParam(values, DATE, "date");

/** Visits of a refresh: by id (events) or every visit of one local day (rebuild). */
export type VisitScope = { visitIds: readonly string[] } | { date: string };

const visitFilter = (scope: VisitScope, column: ReturnType<typeof sql.raw>) =>
  "visitIds" in scope
    ? sql`${column} = ANY(${uuids(scope.visitIds)})`
    : sql`${column} = ${scope.date}::date`;

/**
 * Facts of visits (`fact_visit`, `fact_answer`, `fact_photo`): delete and insert again, the latest
 * revision only (RFC-5 step 2). Answers get one row per answer, per SKU in a per_product block and
 * per chosen option of a multiselect; photo questions and task results are not answers of the marts
 * (`fact_photo` and `fact_task` show them). Photos: uploaded and still in the visit.
 */
export async function refreshVisits(tx: Transaction, scope: VisitScope): Promise<void> {
  const byVisit = visitFilter(scope, sql.raw("visit_id"));
  const byDate = "visitIds" in scope ? byVisit : sql`visit_date = ${scope.date}::date`;
  const v = visitFilter(scope, sql.raw("v.id"));
  const vDate = "visitIds" in scope ? v : sql`v.local_date = ${scope.date}::date`;
  await tx.execute(sql`DELETE FROM rpt.fact_answer WHERE ${byDate}`);
  await tx.execute(sql`DELETE FROM rpt.fact_visit WHERE ${byDate}`);
  // The server stores completed and cancelled visits only; the filter guards the mart's CHECK.
  await tx.execute(sql`
    INSERT INTO rpt.fact_visit (visit_id, tenant_id, project_id, visit_date, user_id, supervisor_id,
      outlet_id, config_version, template_key, visit_plan_id, status, cancel_reason_key, started_at,
      finished_at, duration_seconds, distance_m, outside_geofence, revision, corrected_at, received_at)
    SELECT v.id, v.tenant_id, v.project_id, v.local_date, v.user_id, m.supervisor_id, v.outlet_id,
           v.config_version, v.template_key, v.visit_plan_id, v.status, v.cancel_reason_key,
           v.started_at, v.finished_at, v.duration_seconds, v.distance_m, v.outside_geofence,
           v.revision, v.corrected_at, v.received_at
      FROM visit v
      LEFT JOIN project_membership m ON m.project_id = v.project_id AND m.user_id = v.user_id
     WHERE ${vDate} AND v.status IN ('completed', 'cancelled')`);
  // Question types from the config version of each visit (RFC-2: a key never changes its type).
  await tx.execute(sql`
    WITH visits AS (
      SELECT v.id, v.local_date, v.user_id, v.outlet_id, v.config_version
        FROM visit v
       WHERE ${vDate} AND v.status IN ('completed', 'cancelled')
    ), types AS (
      SELECT DISTINCT cv.version, q ->> 'key' AS key, q ->> 'type' AS type
        FROM config_version cv
       CROSS JOIN LATERAL jsonb_path_query(cv.document, '$.templates[*].blocks[*].questions[*]') q
       WHERE cv.version IN (SELECT DISTINCT config_version FROM visits)
    )
    INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id,
      product_id, question_key, val_bool, val_num, val_text, val_date_from, val_date_to, val_option)
    SELECT a.tenant_id, a.project_id, v.id, v.local_date, v.user_id, v.outlet_id, a.product_id,
           a.question_key,
           CASE WHEN t.type = 'boolean' THEN a.value::boolean END,
           CASE WHEN t.type IN ('number', 'money') THEN (a.value #>> '{}')::numeric END,
           CASE WHEN t.type = 'text' THEN a.value #>> '{}' END,
           CASE t.type WHEN 'date' THEN (a.value #>> '{}')::date
                       WHEN 'daterange' THEN (a.value ->> 'from')::date END,
           CASE t.type WHEN 'date' THEN (a.value #>> '{}')::date
                       WHEN 'daterange' THEN (a.value ->> 'to')::date END,
           CASE t.type WHEN 'select' THEN a.value #>> '{}' WHEN 'multiselect' THEN o.option END
      FROM visits v
      JOIN answer a ON a.visit_id = v.id AND a.local_date = v.local_date
      JOIN types t ON t.version = v.config_version AND t.key = a.question_key
     CROSS JOIN LATERAL jsonb_array_elements_text(
             CASE WHEN t.type = 'multiselect' THEN a.value ELSE '[null]'::jsonb END) AS o(option)
     WHERE t.type <> 'photo'`);
  await replacePhotos(tx, byDate, vDate);
}

/**
 * Deletes the `fact_photo` rows of `rows` and inserts the photos of `filter` (over `visit v` and
 * `photo p`): uploaded, in the latest revision of the visit. «Old photo» (RFC-4): taken before the
 * visit day in the outlet's zone; a photo deleted by retention keeps its row with `deleted_at`
 * (RFC-5 «Хранение», ADR-0086). The thumbnail marks of a deleted row move to the new one
 * (ADR-0067 п. 3): they say what storage holds, the working tables do not know it.
 */
async function replacePhotos(
  tx: Transaction,
  rows: ReturnType<typeof sql>,
  filter: ReturnType<typeof sql>,
) {
  await tx.execute(sql`
    WITH gone AS (
      DELETE FROM rpt.fact_photo WHERE ${rows} RETURNING photo_id, thumb_at, sha256_mismatch
    )
    INSERT INTO rpt.fact_photo (photo_id, tenant_id, project_id, visit_id, visit_date, user_id,
      outlet_id, question_key, task_id, product_id, source, taken_at, old_photo, storage_key,
      uploaded_at, deleted_at, thumb_at, sha256_mismatch)
    SELECT p.id, p.tenant_id, p.project_id, v.id, v.local_date, v.user_id, v.outlet_id,
           p.question_key, p.task_id, p.product_id, p.source, p.taken_at,
           (p.taken_at AT TIME ZONE o.timezone)::date < v.local_date, p.storage_key, p.uploaded_at,
           p.deleted_at, g.thumb_at, coalesce(g.sha256_mismatch, false)
      FROM visit v
      JOIN photo p ON p.visit_id = v.id AND p.local_date = v.local_date
      JOIN outlet o ON o.id = v.outlet_id
      LEFT JOIN gone g ON g.photo_id = p.id
     WHERE ${filter} AND v.status IN ('completed', 'cancelled')
       AND p.upload_status = 'uploaded' AND p.removed_at IS NULL`);
}

/**
 * `photo_completed`: the photo's row, written independently of its visit (RFC-5). Retention calls it
 * too, after marking deleted files (ADR-0086).
 */
export async function refreshPhotos(tx: Transaction, photoIds: readonly string[]): Promise<void> {
  const ids = uuids(photoIds);
  await replacePhotos(tx, sql`photo_id = ANY(${ids})`, sql`p.id = ANY(${ids})`);
}

/** Planned visits of a refresh: by id (the plans of accepted visits) or by local date. */
export type PlanScope = { planIds: readonly string[] } | { dates: readonly string[] };

/**
 * `fact_plan`: active planned visits with the visit that serves them (ADR-0062 п. 5). Of several
 * visits on one plan the one that is not cancelled wins, then the latest received.
 */
export async function refreshPlans(tx: Transaction, scope: PlanScope): Promise<void> {
  const filter =
    "planIds" in scope
      ? (column: string) => sql`${sql.raw(column)} = ANY(${uuids(scope.planIds)})`
      : (column: string) => sql`${sql.raw(column)} = ANY(${dates(scope.dates)})`;
  const key = "planIds" in scope ? "plan_id" : "plan_date";
  const vpKey = "planIds" in scope ? "vp.id" : "vp.plan_date";
  await tx.execute(sql`DELETE FROM rpt.fact_plan WHERE ${filter(key)}`);
  await tx.execute(sql`
    INSERT INTO rpt.fact_plan (plan_id, tenant_id, project_id, plan_date, user_id, outlet_id,
      visit_id, visit_status)
    SELECT vp.id, vp.tenant_id, vp.project_id, vp.plan_date, vp.user_id, vp.outlet_id, lv.id,
           lv.status
      FROM visit_plan vp
      LEFT JOIN LATERAL (
        SELECT v.id, v.status
          FROM visit v
         WHERE v.visit_plan_id = vp.id AND v.status IN ('completed', 'cancelled')
         ORDER BY v.status = 'cancelled', v.received_at DESC, v.id
         LIMIT 1
      ) lv ON true
     WHERE vp.active AND ${filter(vpKey)}`);
}

/**
 * `visit_accepted`: the visits, and the plans they serve now or served before (a cancellation or a
 * correction changes `visit_status`, ADR-0062 п. 8).
 */
export async function refreshAcceptedVisits(
  tx: Transaction,
  visitIds: readonly string[],
): Promise<void> {
  const ids = uuids(visitIds);
  const plans = await tx.execute<{ id: string }>(sql`
    SELECT visit_plan_id AS id FROM visit WHERE id = ANY(${ids}) AND visit_plan_id IS NOT NULL
    UNION
    SELECT plan_id FROM rpt.fact_plan WHERE visit_id = ANY(${ids})`);
  await refreshVisits(tx, { visitIds });
  const planIds = plans.rows.map((r) => r.id);
  if (planIds.length > 0) await refreshPlans(tx, { planIds });
  const outlets = await tx.execute<{ id: string }>(
    sql`SELECT DISTINCT outlet_id AS id FROM visit WHERE id = ANY(${ids})`,
  );
  if (outlets.rows.length > 0)
    await refreshLastPrices(
      tx,
      outlets.rows.map((r) => r.id),
    );
}

/**
 * `last_price` (ADR-0068 п. 2) of these outlets, `null` — of every outlet of the project: the latest
 * answer to each per-SKU `money` question of a completed visit in the last {@link LAST_PRICE_DAYS}
 * days of the project's calendar; of two visits on one day the one finished later. A row is written
 * only when it changes, so its `change_seq` — what stream `last_prices` pages by — moves only then;
 * a row with no answer left in the window becomes `active = false`.
 *
 * Takes the project's `change_seq` lock (ADR-0019 п. 1) until the commit, after the marts lock: no
 * writer of the API ever waits for the marts lock, so the two never wait for each other.
 */
export async function refreshLastPrices(tx: Transaction, outletIds: readonly string[] | null) {
  const filter = (column: string) =>
    outletIds === null ? sql`true` : sql`${sql.raw(column)} = ANY(${uuids(outletIds)})`;
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended('change_seq:' || sfa_current_project_id()::text, 0))`,
  );
  await tx.execute(sql`
    WITH answers AS (
      SELECT fa.outlet_id, fa.product_id, fa.question_key, fa.val_num, fa.visit_date, fa.visit_id,
             fv.config_version, fv.finished_at
        FROM rpt.fact_answer fa
        JOIN rpt.fact_visit fv ON fv.visit_id = fa.visit_id
       WHERE ${filter("fa.outlet_id")}
         AND fa.visit_date > (SELECT (now() AT TIME ZONE p.timezone)::date - ${LAST_PRICE_DAYS}::int
                                FROM project p WHERE p.id = sfa_current_project_id())
         AND fa.product_id IS NOT NULL AND fa.val_num IS NOT NULL AND fv.status = 'completed'
    ), money AS (
      SELECT DISTINCT cv.version, q ->> 'key' AS key
        FROM config_version cv
       CROSS JOIN LATERAL jsonb_path_query(cv.document,
               '$.templates[*].blocks[*].questions[*] ? (@.type == "money")') q
       WHERE cv.version IN (SELECT DISTINCT config_version FROM answers)
    ), latest AS (
      SELECT DISTINCT ON (a.outlet_id, a.product_id, a.question_key)
             a.outlet_id, a.product_id, a.question_key, a.val_num, a.visit_date
        FROM answers a
        JOIN money m ON m.version = a.config_version AND m.key = a.question_key
       ORDER BY a.outlet_id, a.product_id, a.question_key, a.visit_date DESC,
                a.finished_at DESC NULLS LAST, a.visit_id DESC
    ), written AS (
      INSERT INTO rpt.last_price AS lp (tenant_id, project_id, outlet_id, product_id, question_key,
        value, visit_date, active)
      SELECT sfa_current_tenant_id(), sfa_current_project_id(), outlet_id, product_id, question_key,
             val_num, visit_date, true
        FROM latest
      ON CONFLICT (project_id, outlet_id, product_id, question_key) DO UPDATE
         SET value = excluded.value, visit_date = excluded.visit_date, active = true,
             refreshed_at = now()
       WHERE (lp.value, lp.visit_date, lp.active)
             IS DISTINCT FROM (excluded.value, excluded.visit_date, true)
    )
    UPDATE rpt.last_price lp SET active = false, refreshed_at = now()
     WHERE ${filter("lp.outlet_id")} AND lp.active
       AND NOT EXISTS (SELECT 1 FROM latest l
                        WHERE l.outlet_id = lp.outlet_id AND l.product_id = lp.product_id
                          AND l.question_key = lp.question_key)`);
}

/**
 * `plan_changed`: the plan of these dates, and the link of their visits to it (a new expansion
 * relinks visits, ADR-0062 п. 8). Only `visit_plan_id` of the visit facts changes.
 */
export async function refreshPlanDates(tx: Transaction, planDates: readonly string[]) {
  const ds = dates(planDates);
  await refreshPlans(tx, { dates: planDates });
  await tx.execute(sql`
    UPDATE rpt.fact_visit fv SET visit_plan_id = v.visit_plan_id, refreshed_at = now()
      FROM visit v
     WHERE v.id = fv.visit_id AND fv.visit_date = ANY(${ds}) AND v.local_date = ANY(${ds})
       AND fv.visit_plan_id IS DISTINCT FROM v.visit_plan_id`);
}

/**
 * `fact_task` (ADR-0062 п. 6): the stored status and dates; the report date is the day the task was
 * set in the project's zone. `null` — every task of the project (rebuild).
 */
export async function refreshTasks(tx: Transaction, taskIds: readonly string[] | null) {
  const filter = taskIds === null ? sql`true` : sql`task_id = ANY(${uuids(taskIds)})`;
  const tFilter = taskIds === null ? sql`true` : sql`t.id = ANY(${uuids(taskIds)})`;
  await tx.execute(sql`DELETE FROM rpt.fact_task WHERE ${filter}`);
  await tx.execute(sql`
    INSERT INTO rpt.fact_task (task_id, tenant_id, project_id, author_id, assignee_id, outlet_id,
      created_at, created_date, due_date, status, photo_required, done_at, done_visit_id,
      done_visit_date, cancelled_at)
    SELECT t.id, t.tenant_id, t.project_id, t.author_id, t.assignee_id, t.outlet_id, t.created_at,
           (t.created_at AT TIME ZONE p.timezone)::date, t.due_date, t.status, t.photo_required,
           t.done_at, t.done_visit_id, t.done_visit_local_date, t.cancelled_at
      FROM visit_task t
      JOIN project p ON p.id = t.project_id
     WHERE ${tFilter}`);
}

/** `dim_outlet`: current fields of the outlets; `null` — every outlet of the project. */
export async function refreshOutlets(tx: Transaction, outletIds: readonly string[] | null) {
  const filter = outletIds === null ? sql`true` : sql`outlet_id = ANY(${uuids(outletIds)})`;
  const oFilter = outletIds === null ? sql`true` : sql`o.id = ANY(${uuids(outletIds)})`;
  await tx.execute(sql`DELETE FROM rpt.dim_outlet WHERE ${filter}`);
  await tx.execute(sql`
    INSERT INTO rpt.dim_outlet (outlet_id, tenant_id, project_id, external_code, name, address, city,
      region, chain, channel, timezone, latitude, longitude, attributes, active)
    SELECT o.id, o.tenant_id, o.project_id, o.external_code, o.name, o.address, o.city, o.region,
           o.chain, o.channel, o.timezone, o.latitude, o.longitude, o.attributes, o.active
      FROM outlet o
     WHERE ${oFilter}`);
}

/** `dim_product`: every SKU of the project (an import changes any of them). */
export async function refreshProducts(tx: Transaction) {
  await tx.execute(sql`DELETE FROM rpt.dim_product`);
  await tx.execute(sql`
    INSERT INTO rpt.dim_product (product_id, tenant_id, project_id, external_code, name, brand,
      category, attributes, active)
    SELECT p.id, p.tenant_id, p.project_id, p.external_code, p.name, p.brand, p.category,
           p.attributes, p.active
      FROM product p`);
}

/**
 * `dim_user` (ADR-0062 п. 3): a row per membership with the account's name and deactivation. A user
 * no longer a member keeps the row with `is_member = false`, so old reports keep the name. `null` —
 * every member of the project and every row of the mart (rebuild).
 */
export async function refreshUsers(tx: Transaction, userIds: readonly string[] | null) {
  const mFilter = userIds === null ? sql`true` : sql`m.user_id = ANY(${uuids(userIds)})`;
  const dFilter = userIds === null ? sql`true` : sql`d.user_id = ANY(${uuids(userIds)})`;
  await tx.execute(sql`
    INSERT INTO rpt.dim_user AS d (project_id, user_id, tenant_id, name, role, supervisor_id,
      deactivated_at, is_member)
    SELECT m.project_id, m.user_id, m.tenant_id, u.name, m.role, m.supervisor_id, u.deactivated_at,
           true
      FROM project_membership m
      JOIN "user" u ON u.id = m.user_id
     WHERE m.project_id = sfa_current_project_id() AND ${mFilter}
    ON CONFLICT (project_id, user_id) DO UPDATE
       SET name = excluded.name, role = excluded.role, supervisor_id = excluded.supervisor_id,
           deactivated_at = excluded.deactivated_at, is_member = true, refreshed_at = now()`);
  await tx.execute(sql`
    UPDATE rpt.dim_user d SET is_member = false, refreshed_at = now()
     WHERE ${dFilter} AND d.is_member
       AND NOT EXISTS (SELECT 1 FROM project_membership m
                        WHERE m.project_id = d.project_id AND m.user_id = d.user_id)`);
}

/** Orders of a refresh: by id (events, filling) or every order accepted on one day (rebuild). */
export type OrderScope = { orderIds: readonly string[] } | { date: string };

/**
 * `fact_order` and `fact_order_line` (ADR-0140 п. 2): delete and insert the orders again from
 * `sales_order` and its lines. The date of an order is the day of acceptance in the project's time
 * zone, as in the admin list (ADR-0136); the supervisor — that of the staff member now (as
 * `fact_visit`, Г6). Sums are copied as the server computed them: the marts add up to the orders.
 */
export async function refreshOrders(tx: Transaction, scope: OrderScope): Promise<void> {
  const byId = "orderIds" in scope;
  const facts = (column: "order_id" | "f.order_id", date: "order_date" | "f.order_date") =>
    byId
      ? sql`${sql.raw(column)} = ANY(${uuids(scope.orderIds)})`
      : sql`${sql.raw(date)} = ${scope.date}::date`;
  const accepted = sql`(so.accepted_at AT TIME ZONE p.timezone)::date`;
  const orders = byId
    ? sql`so.id = ANY(${uuids(scope.orderIds)})`
    : sql`${accepted} = ${scope.date}::date`;
  // By day: the rows of the day and the rows of the orders that now fall on it. A row stored under
  // another day (the project's time zone or tzdata changed since) would otherwise break the key.
  const removed = byId
    ? facts("order_id", "order_date")
    : sql`order_date = ${scope.date}::date OR order_id IN (
        SELECT so.id FROM sales_order so JOIN project p ON p.id = so.project_id WHERE ${orders})`;
  await tx.execute(sql`DELETE FROM rpt.fact_order_line WHERE ${removed}`);
  await tx.execute(sql`DELETE FROM rpt.fact_order WHERE ${removed}`);
  await tx.execute(sql`
    INSERT INTO rpt.fact_order (order_id, tenant_id, project_id, order_date, number, user_id,
      supervisor_id, outlet_id, visit_id, accepted_at, currency, line_count, total_quantity,
      total_sum, total_vat, total_weight_kg, prices_changed)
    SELECT so.id, so.tenant_id, so.project_id, ${accepted}, so.number, so.user_id, m.supervisor_id,
           so.outlet_id, so.visit_id, so.accepted_at, so.currency, so.line_count,
           so.total_quantity, so.total_sum, so.total_vat, so.total_weight_kg, so.prices_changed
      FROM sales_order so
      JOIN project p ON p.id = so.project_id
      LEFT JOIN project_membership m ON m.project_id = so.project_id AND m.user_id = so.user_id
     WHERE ${orders}`);
  await tx.execute(sql`
    INSERT INTO rpt.fact_order_line (order_id, position, tenant_id, project_id, order_date, number,
      user_id, supervisor_id, outlet_id, product_id, quantity, line_sum, vat, weight_kg)
    SELECT l.order_id, l.position, l.tenant_id, l.project_id, f.order_date, f.number, f.user_id,
           f.supervisor_id, f.outlet_id, l.product_id, l.quantity, l.line_sum, l.vat, l.weight_kg
      FROM rpt.fact_order f
      JOIN sales_order_line l ON l.order_id = f.order_id
     WHERE ${facts("f.order_id", "f.order_date")}`);
}

/** Orders of the project without their row in `fact_order`, oldest first, at most `limit`. */
export async function ordersWithoutFacts(tx: Transaction, limit: number): Promise<string[]> {
  const rows = await tx.execute<{ id: string }>(sql`
    SELECT so.id::text AS id
      FROM sales_order so
     WHERE NOT EXISTS (SELECT 1 FROM rpt.fact_order f WHERE f.order_id = so.id)
     ORDER BY so.accepted_at, so.id
     LIMIT ${limit}`);
  return rows.rows.map((r) => r.id);
}
