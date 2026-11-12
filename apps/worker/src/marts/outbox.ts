// Processing of `rpt_outbox` (RFC-5 «Обновление витрин», ADR-0064 п. 1–3): the table is the queue
// and its source of truth. Events of one project are claimed FOR UPDATE SKIP LOCKED in a transaction
// with that project's context (sfa_app, ADR-0001), merged by kind, applied to the marts and deleted
// in the same transaction: a crash before the commit leaves them for the next round.
import { type AppDatabase, sql, type Transaction } from "@sfa/db";
import {
  refreshAcceptedVisits,
  refreshOrders,
  refreshOutlets,
  refreshPhotos,
  refreshPlanDates,
  refreshProducts,
  refreshTasks,
  refreshUsers,
} from "./refresh.ts";

/** Events claimed in one transaction (RFC-5: «до 50 визитов за раз»). */
export const BATCH_SIZE = 50;

export interface ProjectContext {
  tenantId: string;
  projectId: string;
}

type OutboxEvent = {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  attempts: number;
};

export interface BatchResult {
  /** Another worker holds the project (its lock is taken): nothing was claimed. */
  busy: boolean;
  /** Events applied and deleted. */
  done: number;
  /** Events put off for a retry, with what failed. */
  failed: { ids: string[]; kind: string; error: unknown }[];
  /** Photos of the applied `photo_completed` events: they need a thumbnail (ADR-0067 п. 1). */
  photos: string[];
  /** Attachments of the applied `chat_photo_uploaded` events: thumbnails too (ADR-0106 п. 7). */
  chatPhotos: string[];
}

/**
 * Lock of a project's marts for the transaction. Events of one project are applied by one worker at
 * a time, and a rebuild chunk waits for them: two transactions never delete and insert the rows of
 * one visit side by side, which would leave duplicates in `fact_answer` (it has no key).
 */
export const projectLock = (projectId: string) => sql`hashtextextended(${`rpt:${projectId}`}, 0)`;

/** Projects with events due now, oldest event first: ids only, no context needed (ADR-0064 п. 1). */
export async function pendingProjects(db: AppDatabase, max = 20): Promise<ProjectContext[]> {
  return db.withContext({}, async (tx) => {
    const rows = await tx.execute<{ tenant_id: string; project_id: string }>(
      sql`SELECT tenant_id, project_id FROM rpt_outbox_pending_projects(${max})`,
    );
    return rows.rows.map((r) => ({ tenantId: r.tenant_id, projectId: r.project_id }));
  });
}

/** Applies one batch of the project's due events. */
export async function processBatch(
  db: AppDatabase,
  project: ProjectContext,
  batchSize = BATCH_SIZE,
): Promise<BatchResult> {
  return db.withContext(project, async (tx) => {
    const locked = await tx.execute<{ locked: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock(${projectLock(project.projectId)}) AS locked`,
    );
    if (!locked.rows[0]?.locked) {
      return { busy: true, done: 0, failed: [], photos: [], chatPhotos: [] };
    }
    const claimed = await tx.execute<OutboxEvent>(sql`
      SELECT id::text AS id, kind, payload, attempts
        FROM rpt_outbox
       WHERE available_at <= now()
       ORDER BY id
       LIMIT ${batchSize}
         FOR UPDATE SKIP LOCKED`);
    const events = claimed.rows;
    const failed: BatchResult["failed"] = [];
    for (const group of groupByKind(events)) {
      // A failed group is tried event by event, so one broken event does not hold the others.
      const error = await attempt(tx, () => apply(tx, group));
      if (error === undefined) continue;
      if (group.length === 1) {
        failed.push({ ids: group.map((e) => e.id), kind: group[0]?.kind ?? "", error });
        continue;
      }
      for (const event of group) {
        const single = await attempt(tx, () => apply(tx, [event]));
        if (single !== undefined) failed.push({ ids: [event.id], kind: event.kind, error: single });
      }
    }
    const failedIds = new Set(failed.flatMap((f) => f.ids));
    const doneIds = events.map((e) => e.id).filter((id) => !failedIds.has(id));
    if (doneIds.length > 0) {
      await tx.execute(
        sql`DELETE FROM rpt_outbox WHERE id = ANY(${`{${doneIds.join(",")}}`}::bigint[])`,
      );
    }
    // A retry waits 30 s, 1 min, 2 min … up to an hour (`attempts` before this failure; the power is
    // capped so that it never leaves float8 however long the event keeps failing).
    for (const f of failed) {
      await tx.execute(sql`
        UPDATE rpt_outbox
           SET attempts = attempts + 1,
               last_error = ${describe(f.error)},
               available_at = now() + make_interval(secs => least(30 * 2 ^ least(attempts, 7), 3600))
         WHERE id = ANY(${`{${f.ids.join(",")}}`}::bigint[])`);
    }
    const applied = (kind: string, key: string) => [
      ...new Set(
        events
          .filter((e) => e.kind === kind && !failedIds.has(e.id))
          .flatMap((e) => (typeof e.payload[key] === "string" ? [e.payload[key]] : [])),
      ),
    ];
    return {
      busy: false,
      done: doneIds.length,
      failed,
      photos: applied("photo_completed", "photo_id"),
      chatPhotos: applied("chat_photo_uploaded", "attachment_id"),
    };
  });
}

/** Runs `fn` in a savepoint: its failure rolls back only its own writes. */
async function attempt(tx: Transaction, fn: () => Promise<void>): Promise<unknown> {
  try {
    await tx.transaction(async () => fn());
    return undefined;
  } catch (err) {
    return err;
  }
}

/**
 * Kinds in the order they are applied: dimensions first, then the facts that group by them. Visits
 * last: their last prices take the project's `change_seq` lock until the commit (ADR-0068 п. 2), and
 * the writers and visit uploads of the project wait for it — only the deletion of the events is left.
 */
const ORDER = [
  "outlet_changed",
  "product_changed",
  "member_changed",
  "plan_changed",
  "photo_completed",
  "task_changed",
  "order_accepted",
  "visit_accepted",
  "chat_photo_uploaded",
];

function groupByKind(events: OutboxEvent[]): OutboxEvent[][] {
  const groups = new Map<string, OutboxEvent[]>();
  for (const event of events) {
    const group = groups.get(event.kind) ?? [];
    group.push(event);
    groups.set(event.kind, group);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => ORDER.indexOf(a) - ORDER.indexOf(b))
    .map(([, group]) => group);
}

/** Values of `key` in the payloads: a string, or a list of strings. */
function collect(events: OutboxEvent[], key: string): string[] {
  const values = new Set<string>();
  for (const { payload } of events) {
    const value = payload[key];
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item !== "string") throw new Error(`event payload: ${key} is missing`);
      values.add(item);
    }
  }
  return [...values].sort();
}

/** Applies events of one kind, merged: «read these again», not deltas (ADR-0062 п. 8). */
async function apply(tx: Transaction, events: OutboxEvent[]): Promise<void> {
  const kind = events[0]?.kind;
  switch (kind) {
    case "visit_accepted":
      return refreshAcceptedVisits(tx, collect(events, "visit_id"));
    case "photo_completed":
      return refreshPhotos(tx, collect(events, "photo_id"));
    case "plan_changed":
      return refreshPlanDates(tx, collect(events, "dates"));
    case "task_changed":
      return refreshTasks(tx, collect(events, "task_ids"));
    case "outlet_changed":
      // Without ids — every outlet of the project (an import).
      return refreshOutlets(
        tx,
        events.some((e) => e.payload.outlet_ids === undefined)
          ? null
          : collect(events, "outlet_ids"),
      );
    case "product_changed":
      return refreshProducts(tx);
    case "member_changed":
      return refreshUsers(tx, collect(events, "user_ids"));
    case "order_accepted":
      return refreshOrders(tx, { orderIds: collect(events, "order_id") });
    case "chat_photo_uploaded":
      // No mart: the event only asks for a thumbnail (ADR-0106 п. 7), queued after the commit.
      collect(events, "attachment_id");
      return;
    default:
      throw new Error(`unknown event kind ${kind}`);
  }
}

/**
 * What `last_error` keeps: the SQLSTATE and the message of the database (the innermost `cause`, not
 * drizzle's «Failed query: <SQL>»), cut to 500 characters. It stays in the project's own row of the
 * queue (RLS); logs get only the code (`errorCode`).
 */
function describe(err: unknown): string {
  const code = errorCode(err);
  let inner = err;
  while (inner instanceof Error && inner.cause instanceof Error) inner = inner.cause;
  const message = inner instanceof Error ? inner.message : String(inner);
  return `${code ? `${code}: ` : ""}${message}`.slice(0, 500);
}

/** SQLSTATE of a driver error, also when wrapped by drizzle (`cause`). */
export function errorCode(err: unknown): string | undefined {
  let e: unknown = err;
  while (e instanceof Error) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
    e = e.cause;
  }
  return undefined;
}
