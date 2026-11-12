// The loop of the mart worker (Г2, ADR-0064 п. 2): a round claims batches of every project with due
// events until a round finds nothing; rounds start on NOTIFY rpt_outbox (a writer committed an event)
// and every `pollSeconds` (retries, a lost notification, a dropped LISTEN connection). With
// `firstFill`, rounds first fill the marts of projects that were never filled (ADR-0064 п. 4).
import type { AppDatabase, Listener } from "@sfa/db";
import type { Logger } from "pino";
import type { ErrorReporter } from "../errors.ts";
import type { ThumbQueue } from "../thumbs/queue.ts";
import { errorCode, type ProjectContext, pendingProjects, processBatch } from "./outbox.ts";
import {
  fillLastPrices,
  fillOrders,
  needsFirstFill,
  projectContexts,
  rebuildProject,
} from "./rebuild.ts";

export interface MartWorkerDeps {
  db: AppDatabase;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  pollSeconds: number;
  /** Fill the marts of never-filled projects before their events (the process does; tests may not). */
  firstFill?: boolean;
  /** First wait before a failed first filling is retried; doubles up to an hour. */
  fillRetryMs?: number;
  /** Thumbnails of completed photos (ADR-0067 п. 1); unset — the marts only. */
  thumbs?: Pick<ThumbQueue, "add"> | undefined;
}

const FILL_RETRY_MAX_MS = 3_600_000;

export interface MartWorker {
  /** Listens and polls; the first round starts at once. */
  start(): void;
  /** A round now (or right after the running one). */
  wake(): void;
  /** Resolves when the running round, if any, is over. */
  idle(): Promise<void>;
  /** Stops polling and listening and waits for the running round. */
  stop(): Promise<void>;
  /** Time of the last sign of life: a round started or ended, a batch committed. */
  lastBeat(): number;
  /** Health beat from other work of the process (the first filling). */
  beat(): void;
}

export function createMartWorker({
  db,
  logger,
  errors,
  pollSeconds,
  firstFill = false,
  fillRetryMs = 60_000,
  thumbs,
}: MartWorkerDeps): MartWorker {
  let running: Promise<void> | undefined;
  let again = false;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let listener: Listener | undefined;
  let beatAt = Date.now();
  const beat = () => {
    beatAt = Date.now();
  };
  // Until the projects to fill are known, no events are applied: an event of a never-filled project
  // (`member_changed` writes dim_user) would hide it from `needsFirstFill` for good.
  let fillChecked = !firstFill;
  const unfilled = new Map<
    string,
    { project: ProjectContext; failures: number; retryAt: number }
  >();

  async function listen() {
    if (listener || stopped) return;
    listener = await db.listen("rpt_outbox", {
      onNotify: () => wake(),
      onError: (err) => {
        listener = undefined;
        logger.warn(
          { code: errorCode(err) },
          "marts: LISTEN connection lost, polling until it is back",
        );
      },
    });
  }

  /**
   * Last prices of a project filled before they existed (ADR-0068 п. 5). A failure only leaves the
   * stream empty until the next visit of each outlet: logged, and the events go on.
   */
  async function lastPrices(project: ProjectContext) {
    try {
      if (await fillLastPrices(db, project)) {
        logger.info({ project: project.projectId }, "marts: last prices filled");
      }
    } catch (err) {
      logger.error(
        { project: project.projectId, code: errorCode(err) },
        "marts: filling last prices failed",
      );
      errors?.captureJobError(err, {
        job: "marts.last_prices",
        tenant: project.tenantId,
        project: project.projectId,
      });
    }
  }

  /**
   * Orders accepted before their marts existed (ADR-0140 п. 4). A failure leaves them out of the
   * report until the next start or `rebuild-reports`: logged, and the events go on.
   */
  async function orders(project: ProjectContext) {
    try {
      const filled = await fillOrders(db, project);
      if (filled > 0)
        logger.info({ project: project.projectId, orders: filled }, "marts: orders filled");
    } catch (err) {
      logger.error(
        { project: project.projectId, code: errorCode(err) },
        "marts: filling orders failed",
      );
      errors?.captureJobError(err, {
        job: "marts.orders",
        tenant: project.tenantId,
        project: project.projectId,
      });
    }
  }

  /**
   * First filling of never-filled projects (ADR-0064 п. 4). A failed one is retried later; its
   * project's events wait meanwhile, other projects go on.
   */
  async function fill() {
    if (!fillChecked) {
      for (const project of await projectContexts(db)) {
        if (stopped) return;
        if (await needsFirstFill(db, project)) {
          unfilled.set(project.projectId, { project, failures: 0, retryAt: 0 });
        } else {
          await lastPrices(project);
          await orders(project);
        }
      }
      fillChecked = true;
    }
    for (const entry of unfilled.values()) {
      if (stopped) return;
      if (entry.retryAt > Date.now()) continue;
      const { project } = entry;
      try {
        const { days } = await rebuildProject(db, project, { onProgress: beat });
        unfilled.delete(project.projectId);
        logger.info({ project: project.projectId, days }, "marts: first filling done");
      } catch (err) {
        entry.failures += 1;
        entry.retryAt =
          Date.now() + Math.min(fillRetryMs * 2 ** (entry.failures - 1), FILL_RETRY_MAX_MS);
        logger.error(
          { project: project.projectId, code: errorCode(err) },
          "marts: first filling failed, the project's events wait",
        );
        errors?.captureJobError(err, {
          job: "marts.first_fill",
          tenant: project.tenantId,
          project: project.projectId,
        });
      }
      beat();
    }
  }

  /** Batches of every due project until a whole round does nothing. */
  async function drain() {
    // A project whose batch failed outside its savepoints sits out the rest of the round: it is the
    // oldest in the queue, and the other projects must not wait behind it.
    const broken = new Set<string>();
    for (;;) {
      let progress = 0;
      const skip = (p: ProjectContext) => unfilled.has(p.projectId) || broken.has(p.projectId);
      const projects = await pendingProjects(db, 20 + unfilled.size + broken.size);
      for (const project of projects.filter((p) => !skip(p))) {
        if (stopped) return;
        let result: Awaited<ReturnType<typeof processBatch>>;
        try {
          result = await processBatch(db, project);
        } catch (err) {
          broken.add(project.projectId);
          logger.error({ project: project.projectId, code: errorCode(err) }, "marts: batch failed");
          errors?.captureJobError(err, {
            job: "marts.batch",
            tenant: project.tenantId,
            project: project.projectId,
          });
          continue;
        }
        beat();
        progress += result.done + result.failed.reduce((n, f) => n + f.ids.length, 0);
        if (thumbs && result.photos.length + result.chatPhotos.length > 0) {
          // After the commit: the marts are written whatever happens to Valkey; a photo whose job
          // is lost shows its original until `rebuild-reports --thumbs` (ADR-0067 п. 1, 4), a photo
          // of a chat — its original in `preview_url` (ADR-0106 п. 7).
          try {
            await thumbs.add(project, result.photos, result.chatPhotos);
          } catch (err) {
            logger.error(
              {
                project: project.projectId,
                photos: result.photos.length + result.chatPhotos.length,
                code: errorCode(err),
              },
              "thumbs: cannot queue thumbnails",
            );
            errors?.captureJobError(err, {
              job: "thumbs.queue",
              tenant: project.tenantId,
              project: project.projectId,
            });
          }
        }
        if (result.done > 0) {
          logger.debug(
            { project: project.projectId, events: result.done },
            "marts: events applied",
          );
        }
        for (const f of result.failed) {
          logger.error(
            { project: project.projectId, kind: f.kind, events: f.ids, code: errorCode(f.error) },
            "marts: events failed, retry later",
          );
          errors?.captureJobError(f.error, {
            job: `marts.${f.kind}`,
            tenant: project.tenantId,
            project: project.projectId,
          });
        }
      }
      // Only busy, broken or unfilled projects, or none at all: done for now.
      if (progress === 0) return;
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
        beat();
        try {
          await listen().catch((err) => {
            logger.warn({ code: errorCode(err) }, "marts: cannot LISTEN, polling");
          });
          await fill();
          if (fillChecked) await drain();
        } catch (err) {
          logger.error({ code: errorCode(err) }, "marts: round failed");
          errors?.captureJobError(err, { job: "marts.round" });
        }
        beat();
      } while (again && !stopped);
      running = undefined;
    })();
  }

  return {
    start() {
      timer = setInterval(wake, pollSeconds * 1000);
      wake();
    },
    wake,
    idle: async () => {
      while (running) await running;
    },
    async stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      await running;
      await listener?.close();
      listener = undefined;
    },
    lastBeat: () => beatAt,
    beat,
  };
}
