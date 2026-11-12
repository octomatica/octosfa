// `rebuild-reports` (RFC-5 «Перестройка», ADR-0064 п. 4): the marts of a project again from the
// working tables, with the same refresh functions as the events. Day by day, each day in its own
// short transaction under the project's lock: reports keep reading the old rows of a day until its
// transaction commits, and events of the project are applied between days.
import { type AppDatabase, LAST_PRICE_DAYS, sql, type Transaction } from "@sfa/db";
import { type ProjectContext, projectLock } from "./outbox.ts";
import {
  ordersWithoutFacts,
  refreshLastPrices,
  refreshOrders,
  refreshOutlets,
  refreshPlans,
  refreshProducts,
  refreshTasks,
  refreshUsers,
  refreshVisits,
} from "./refresh.ts";

export interface RebuildOptions {
  /** First local day to rebuild the facts of visits and plans from; default — the first one. */
  from?: string | undefined;
  /** Called after each committed chunk (the worker's health beat during a long rebuild). */
  onProgress?: (() => void) | undefined;
}

export interface RebuildResult {
  days: number;
}

/** Waits for the project's lock (events being applied), then runs `fn` in one transaction. */
const locked = <T>(db: AppDatabase, project: ProjectContext, fn: (tx: Transaction) => Promise<T>) =>
  db.withContext(project, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${projectLock(project.projectId)})`);
    return fn(tx);
  });

const nextDay = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Rebuilds every mart of the project. Facts of visits, plans and orders day by day from `from` (or
 * the first day of any visit, plan, order or fact) to the last; tasks; the dimensions last: an interrupted
 * first filling leaves `dim_user` empty, which `needsFirstFill` takes for «not filled yet».
 */
export async function rebuildProject(
  db: AppDatabase,
  project: ProjectContext,
  options: RebuildOptions = {},
): Promise<RebuildResult> {
  if (options.from !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(options.from)) {
    throw new Error(`rebuild: --from must be a date YYYY-MM-DD`);
  }
  const range = await db.withContext(project, async (tx) => {
    const rows = await tx.execute<{ first: string | null; last: string | null }>(sql`
      SELECT least((SELECT min(local_date) FROM visit), (SELECT min(plan_date) FROM visit_plan),
                   (SELECT min(visit_date) FROM rpt.fact_visit),
                   (SELECT min(plan_date) FROM rpt.fact_plan),
                   (SELECT min((so.accepted_at AT TIME ZONE p.timezone)::date)
                      FROM sales_order so JOIN project p ON p.id = so.project_id),
                   (SELECT min(order_date) FROM rpt.fact_order))::text AS first,
             greatest((SELECT max(local_date) FROM visit), (SELECT max(plan_date) FROM visit_plan),
                      (SELECT max(visit_date) FROM rpt.fact_visit),
                      (SELECT max(plan_date) FROM rpt.fact_plan),
                      (SELECT max((so.accepted_at AT TIME ZONE p.timezone)::date)
                         FROM sales_order so JOIN project p ON p.id = so.project_id),
                      (SELECT max(order_date) FROM rpt.fact_order))::text AS last`);
    return rows.rows[0];
  });
  let days = 0;
  if (range?.first && range.last) {
    let day = options.from !== undefined && options.from > range.first ? options.from : range.first;
    for (; day <= range.last; day = nextDay(day)) {
      const date = day;
      await locked(db, project, async (tx) => {
        await refreshVisits(tx, { date });
        await refreshPlans(tx, { dates: [date] });
        await refreshOrders(tx, { date });
      });
      days++;
      options.onProgress?.();
    }
  }
  await locked(db, project, async (tx) => {
    await refreshTasks(tx, null);
    await refreshOutlets(tx, null);
    await refreshProducts(tx);
    await refreshUsers(tx, null);
  });
  // From the facts just written; under the `change_seq` lock, so in a transaction of its own.
  await locked(db, project, (tx) => refreshLastPrices(tx, null));
  return { days };
}

/** Every project, or the one asked for, with its tenant (ADR-0064 п. 1): the rebuild's contexts. */
export async function projectContexts(db: AppDatabase, only?: string): Promise<ProjectContext[]> {
  return db.withContext({}, async (tx) => {
    const rows = await tx.execute<{ tenant_id: string; project_id: string }>(
      sql`SELECT tenant_id, project_id FROM rpt_project_contexts(${only ?? null}::uuid)`,
    );
    return rows.rows.map((r) => ({ tenantId: r.tenant_id, projectId: r.project_id }));
  });
}

/**
 * Marts of the project were never filled: it has members but `dim_user` is empty. True for every
 * project with data when the worker first starts (staging since slice 1), and after a first filling
 * that was interrupted (the dimensions are written last).
 */
export async function needsFirstFill(db: AppDatabase, project: ProjectContext): Promise<boolean> {
  return db.withContext(project, async (tx) => {
    const rows = await tx.execute<{ needed: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM project_membership WHERE project_id = sfa_current_project_id())
         AND NOT EXISTS (SELECT 1 FROM rpt.dim_user) AS needed`);
    return rows.rows[0]?.needed === true;
  });
}

/**
 * `last_price` of a project whose marts were filled before it existed (ADR-0068 п. 5): it has
 * numeric answers per SKU in the window but not one last price. Filled from the facts already there, without a rebuild.
 * True — it was filled now.
 */
export async function fillLastPrices(db: AppDatabase, project: ProjectContext): Promise<boolean> {
  return locked(db, project, async (tx) => {
    const rows = await tx.execute<{ needed: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM rpt.fact_answer
                      WHERE product_id IS NOT NULL AND val_num IS NOT NULL
                        AND visit_date > current_date - ${LAST_PRICE_DAYS}::int)
         AND NOT EXISTS (SELECT 1 FROM rpt.last_price) AS needed`);
    if (rows.rows[0]?.needed !== true) return false;
    await refreshLastPrices(tx, null);
    return true;
  });
}

/** Orders filled per transaction by {@link fillOrders}. */
export const FILL_ORDERS_BATCH = 500;

/**
 * Orders accepted without their mart rows (ADR-0140 п. 4): those accepted before `order_accepted`
 * existed (task O.16), or whose event was lost to an older worker. Filled in batches, each in its
 * own transaction under the project's lock (`batch` orders each). Returns how many were filled.
 */
export async function fillOrders(
  db: AppDatabase,
  project: ProjectContext,
  batch = FILL_ORDERS_BATCH,
): Promise<number> {
  let filled = 0;
  for (;;) {
    const ids = await locked(db, project, async (tx) => {
      const missing = await ordersWithoutFacts(tx, batch);
      if (missing.length > 0) await refreshOrders(tx, { orderIds: missing });
      return missing;
    });
    filled += ids.length;
    if (ids.length < batch) return filled;
  }
}
