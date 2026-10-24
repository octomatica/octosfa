// The worker process (RFC-3, ADR-0064, ADR-0067, ADR-0076, ADR-0086, ADR-0092, ADR-0113): marts
// from rpt_outbox, retention (with the photo storage — of files too), alerts and, with Valkey and
// the photo storage configured, thumbnails of photos, exports to Excel and ZIP and, with a
// provider, shelf recognition. Like the API, `start` loads the
// configuration, connects as sfa_app and returns `undefined` after a `fatal` line when it cannot
// start; bin/worker.ts turns that into the exit code.
import type { Server } from "node:http";
import { createAppDatabase } from "@sfa/db";
import type { DestinationStream } from "pino";
import { type AlertsSchedule, startAlerts } from "./alerts/alerts.ts";
import { ConfigError, loadConfig, type WorkerConfig } from "./config.ts";
import { createErrorReporter } from "./errors.ts";
import { createExportQueue, startExportDispatcher, startExportWorker } from "./exports/queue.ts";
import { startHealthServer } from "./health.ts";
import { createLogger } from "./logger.ts";
import { errorCode } from "./marts/outbox.ts";
import { createMartWorker, type MartWorker } from "./marts/worker.ts";
import { createProvider } from "./recognition/providers.ts";
import {
  createRecognitionQueue,
  startRecognitionDispatcher,
  startRecognitionWorker,
} from "./recognition/queue.ts";
import { startRetention } from "./retention/retention.ts";
import { createPhotoFiles } from "./thumbs/files.ts";
import { createThumbQueue, startThumbWorker } from "./thumbs/queue.ts";

export interface Running {
  worker: MartWorker;
  health: Server;
  /** Stops the loop, waits for the running round, closes the pool. */
  stop(): Promise<void>;
}

export async function start(
  env: Record<string, string | undefined>,
  destination?: DestinationStream,
): Promise<Running | undefined> {
  let config: WorkerConfig;
  try {
    config = loadConfig(env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    createLogger("info", destination).fatal({ problems: err.problems }, "invalid configuration");
    return undefined;
  }
  const logger = createLogger(config.logLevel, destination);
  const errors = config.sentry ? createErrorReporter(config.sentry) : undefined;
  const db = createAppDatabase(
    { connectionString: config.databaseUrlApp, connectionTimeoutMillis: 3_000, max: 5 },
    { onError: (err) => logger.warn({ code: errorCode(err) }, "database connection lost") },
  );
  const jobs = config.jobs;
  const files = config.storage ? createPhotoFiles(config.storage) : undefined;
  const thumbQueue = jobs ? createThumbQueue(jobs.redisUrl) : undefined;
  if (!jobs) {
    logger.warn("REDIS_URL or the photo storage is not set: no thumbnails or exports, marts only");
  }
  const worker = createMartWorker({
    db,
    logger,
    errors,
    pollSeconds: config.pollSeconds,
    firstFill: true,
    thumbs: thumbQueue,
  });
  const thumbWorker =
    jobs && files
      ? startThumbWorker({
          redisUrl: jobs.redisUrl,
          db,
          files,
          logger,
          errors,
          onBeat: worker.beat,
        })
      : undefined;
  // Exports (ADR-0076 п. 3): the dispatcher queues what the table says, the export worker runs it.
  const exportQueue = jobs ? createExportQueue(jobs.redisUrl) : undefined;
  const exportWorker =
    jobs && files
      ? startExportWorker({
          redisUrl: jobs.redisUrl,
          db,
          files,
          logger,
          errors,
          onBeat: worker.beat,
        })
      : undefined;
  const dispatcher = exportQueue
    ? startExportDispatcher({ db, queue: exportQueue, logger })
    : undefined;
  // Shelf recognition (ADR-0113): the dispatcher plans projects from their rows, the recognition
  // worker calls the provider. Off without a provider or without Valkey and the photo storage.
  const provider = createProvider(config.recognition.provider);
  if (provider && !(jobs && files)) {
    logger.warn("REDIS_URL or the photo storage is not set: shelf recognition is off");
  }
  const recognitionOn = provider !== undefined && jobs !== undefined && files !== undefined;
  const recognitionQueue = recognitionOn ? createRecognitionQueue(jobs.redisUrl) : undefined;
  const recognitionWorker = recognitionOn
    ? startRecognitionWorker({
        redisUrl: jobs.redisUrl,
        db,
        files,
        provider,
        logger,
        errors,
        ratePerMinute: config.recognition.ratePerMinute,
        onBeat: worker.beat,
      })
    : undefined;
  const recognitionMs = config.recognition.intervalSeconds * 1000;
  const recognition = recognitionQueue
    ? startRecognitionDispatcher({
        db,
        queue: recognitionQueue,
        logger,
        errors,
        intervalMs: recognitionMs,
      })
    : undefined;
  if (!files) logger.warn("the photo storage is not set: retention keeps photo files");
  const retentionMs = config.retentionMinutes * 60_000;
  const retention = startRetention({ db, files, logger, errors }, retentionMs);
  const martsStaleMs = Math.max(300_000, config.pollSeconds * 3_000);
  let alerts: AlertsSchedule | undefined;
  const closeThumbs = async () => {
    await Promise.all([dispatcher?.stop(), recognition?.stop(), retention.stop(), alerts?.stop()]);
    await Promise.all([
      thumbWorker?.close(),
      thumbQueue?.close(),
      exportWorker?.close(),
      exportQueue?.close(),
      recognitionWorker?.close(),
      recognitionQueue?.close(),
    ]);
    files?.close();
  };
  let health: Server;
  try {
    health = await startHealthServer(
      {
        db,
        lastBeat: worker.lastBeat,
        staleAfterMs: martsStaleMs,
      },
      config.healthPort,
    );
  } catch (err) {
    logger.fatal({ err }, "failed to start");
    await closeThumbs();
    await Promise.all([db.close(), errors?.close()]);
    return undefined;
  }
  logger.info({ port: (health.address() as { port: number }).port }, "worker started");

  // The first round fills never-filled projects before their events (ADR-0064 п. 4).
  worker.start();
  // Alerts (ADR-0092): thresholds and the heartbeat of the loops above to Sentry.
  alerts = startAlerts({
    db,
    logger,
    errors,
    loops: [
      { name: "marts", lastBeat: worker.lastBeat, staleAfterMs: martsStaleMs },
      // A run may take long when much is due; twice the interval and half an hour more.
      { name: "retention", lastBeat: retention.lastRun, staleAfterMs: 2 * retentionMs + 1_800_000 },
      ...(recognition
        ? [
            {
              name: "recognition",
              lastBeat: recognition.lastRun,
              staleAfterMs: 3 * recognitionMs + 600_000,
            },
          ]
        : []),
    ],
  });
  const stop = async () => {
    await worker.stop();
    await closeThumbs();
    await new Promise((resolve) => health.close(resolve));
    await Promise.all([db.close(), errors?.close()]);
  };
  return { worker, health, stop };
}
