// The dispatcher of push_outbox (ADR-0116 п. 4, ADR-0117 п. 3): writers of events commit a row in
// their transaction; the dispatcher wakes on NOTIFY push_outbox and every 30 s, deletes a batch of
// rows of each project and adds a BullMQ job per recipient in the same transaction. Two workers never take the same row; a crash between adding and the commit
// leaves the rows, and adding them again is a no-op (job ids). Rows older than an hour are deleted
// unsent. Without a sender (no FCM key or no Valkey) every row is deleted: push is off.
import { type AppDatabase, type Listener, sql } from "@sfa/db";
import type { Logger } from "pino";
import type { ErrorReporter } from "../errors.ts";
import { errorCode, type ProjectContext } from "../marts/outbox.ts";
import { PUSH_TTL_MS, type PushJob, type PushKind } from "./message.ts";
import type { PushStats } from "./stats.ts";

/** Rows claimed per transaction. */
export const CLAIM_BATCH = 500;
/** Polls when no NOTIFY came (ADR-0116 п. 4). */
export const POLL_MS = 30_000;

export interface PushQueue {
  /** Adds the jobs; a job whose id Valkey still keeps is not added twice. */
  add(jobs: readonly PushJob[], now: number): Promise<void>;
  close(): Promise<void>;
}

export interface ClaimResult {
  queued: number;
  expired: number;
  /** Deleted unsent: push is off. */
  dropped: number;
}

interface OutboxRow extends Record<string, unknown> {
  id: string;
  kind: PushKind;
  entity_id: string | null;
  recipients: string[];
  created_at: Date;
}

/** Projects with rows, oldest first (ids only, migration 0043). */
export async function pendingPushProjects(db: AppDatabase, max: number): Promise<ProjectContext[]> {
  const rows = await db.withContext(
    {},
    async (tx) =>
      (
        await tx.execute<{ tenant_id: string; project_id: string }>(
          sql`SELECT * FROM push_outbox_pending_projects(${max})`,
        )
      ).rows,
  );
  return rows.map((r) => ({ tenantId: r.tenant_id, projectId: r.project_id }));
}

/** One batch of a project: expired rows go first and on their own, so a Valkey outage cannot keep them. */
export async function claimBatch(
  db: AppDatabase,
  project: ProjectContext,
  queue: Pick<PushQueue, "add"> | undefined,
  now: number,
): Promise<ClaimResult> {
  const ctx = { tenantId: project.tenantId, projectId: project.projectId };
  const cutoff = new Date(now - PUSH_TTL_MS).toISOString();
  const expired = await db.withContext(ctx, async (tx) => {
    const rows = await tx.execute(sql`
      DELETE FROM push_outbox
       WHERE id IN (SELECT id FROM push_outbox WHERE created_at < ${cutoff}::timestamptz
                     ORDER BY id LIMIT ${CLAIM_BATCH})
      RETURNING id`);
    return rows.rows.length;
  });
  return db.withContext(ctx, async (tx) => {
    // Deleting is claiming: a second dispatcher waits on these rows until the commit, then finds
    // them gone (or, after a rollback, takes them). sfa_app has no UPDATE on push_outbox, which
    // FOR UPDATE SKIP LOCKED would need (ADR-0117 п. 3).
    const { rows } = await tx.execute<OutboxRow>(sql`
      DELETE FROM push_outbox
       WHERE id IN (SELECT id FROM push_outbox ORDER BY id LIMIT ${CLAIM_BATCH})
      RETURNING id, kind, entity_id, recipients, created_at`);
    if (rows.length === 0) return { queued: 0, expired, dropped: 0 };
    if (!queue) return { queued: 0, expired, dropped: rows.length };
    const jobs = rows
      .sort((x, y) => Number(x.id) - Number(y.id))
      .flatMap((row) =>
        row.recipients.map(
          (userId): PushJob => ({
            tenantId: project.tenantId,
            projectId: project.projectId,
            outboxId: String(row.id),
            kind: row.kind,
            entityId: row.entity_id,
            userId,
            // A `sync` job stands for its window: it lives from the time it is queued, so a row
            // held back by a Valkey outage does not make the window's later events expire with it.
            createdAt: (row.kind === "sync"
              ? new Date(now)
              : new Date(row.created_at)
            ).toISOString(),
          }),
        ),
      );
    // Inside the transaction: if Valkey refuses, the rows come back for the next round.
    await queue.add(jobs, now);
    return { queued: jobs.length, expired, dropped: 0 };
  });
}

export interface PushDispatcherDeps {
  db: AppDatabase;
  /** Unset: push is off, rows are deleted unsent. */
  queue: Pick<PushQueue, "add"> | undefined;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  stats: PushStats;
  pollMs?: number;
  now?: () => number;
}

export interface PushDispatcher {
  /** A round now (or right after the running one). */
  wake(): void;
  /** Resolves when the running round, if any, is over. */
  idle(): Promise<void>;
  stop(): Promise<void>;
  /** Time of the last round (alerts: a silent loop is stuck). */
  lastBeat(): number;
}

export function startPushDispatcher(deps: PushDispatcherDeps): PushDispatcher {
  const now = deps.now ?? Date.now;
  let running: Promise<void> | undefined;
  let again = false;
  let stopped = false;
  let failing = false;
  let listener: Listener | undefined;
  let beatAt = Date.now();

  async function listen() {
    if (listener || stopped) return;
    listener = await deps.db.listen("push_outbox", {
      onNotify: () => wake(),
      onError: (err) => {
        listener = undefined;
        deps.logger.warn({ code: errorCode(err) }, "push: LISTEN connection lost, polling");
      },
    });
  }

  /** Rounds until nothing is left; false — some project could not be queued. */
  async function drain(): Promise<boolean> {
    // A project whose batch failed sits out the round: the others must not wait behind it.
    const broken = new Set<string>();
    for (;;) {
      let progress = 0;
      const projects = await pendingPushProjects(deps.db, 20 + broken.size);
      for (const project of projects.filter((p) => !broken.has(p.projectId))) {
        if (stopped) return broken.size === 0;
        try {
          const result = await claimBatch(deps.db, project, deps.queue, now());
          deps.stats.add("queued", result.queued);
          deps.stats.add("outbox_expired", result.expired);
          deps.stats.add("outbox_dropped", result.dropped);
          progress += result.queued + result.expired + result.dropped;
          failing = false;
        } catch (err) {
          broken.add(project.projectId);
          // One line per outage: Valkey or Postgres is down, the next round tries again.
          if (!failing) {
            deps.logger.warn(
              { project: project.projectId, code: errorCode(err) },
              "push: cannot queue push events",
            );
          }
          failing = true;
        }
      }
      if (progress === 0) return broken.size === 0;
    }
  }

  function wake() {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = (async () => {
      do {
        again = false;
        try {
          await listen().catch((err) => {
            deps.logger.warn({ code: errorCode(err) }, "push: cannot LISTEN, polling");
          });
          // A round where a project could not be queued is no sign of life: a long Valkey or
          // Postgres outage shows as `stale: ["push"]` in the alerts.
          if (await drain()) beatAt = Date.now();
        } catch (err) {
          deps.logger.warn({ code: errorCode(err) }, "push: round failed");
        }
      } while (again && !stopped);
      running = undefined;
    })();
  }

  const timer = setInterval(wake, deps.pollMs ?? POLL_MS);
  wake();
  return {
    wake,
    idle: async () => {
      while (running) await running;
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
      await listener?.close();
      listener = undefined;
    },
    lastBeat: () => beatAt,
  };
}
