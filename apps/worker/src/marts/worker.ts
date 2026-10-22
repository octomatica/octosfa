// The loop of the mart worker (Г2, ADR-0064 п. 2): a round claims batches of every project with due
// events until a round finds nothing; rounds start on NOTIFY rpt_outbox (a writer committed an event)
// and every `pollSeconds` (retries, a lost notification, a dropped LISTEN connection).
import type { AppDatabase, Listener } from "@sfa/db";
import type { Logger } from "pino";
import type { ErrorReporter } from "../errors.ts";
import { errorCode, pendingProjects, processBatch } from "./outbox.ts";

export interface MartWorkerDeps {
  db: AppDatabase;
  logger: Logger;
  errors?: ErrorReporter | undefined;
  pollSeconds: number;
}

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

export function createMartWorker({ db, logger, errors, pollSeconds }: MartWorkerDeps): MartWorker {
  let running: Promise<void> | undefined;
  let again = false;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let listener: Listener | undefined;
  let beatAt = Date.now();
  const beat = () => {
    beatAt = Date.now();
  };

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

  /** Batches of every due project until a whole round does nothing. */
  async function drain() {
    for (;;) {
      let progress = 0;
      for (const project of await pendingProjects(db)) {
        if (stopped) return;
        const result = await processBatch(db, project);
        beat();
        progress += result.done + result.failed.reduce((n, f) => n + f.ids.length, 0);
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
      // Only busy projects (another worker has them) or none at all: done for now.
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
          await drain();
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
