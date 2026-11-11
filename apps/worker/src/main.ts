// The worker process (RFC-3, ADR-0064, ADR-0067, ADR-0076, ADR-0086, ADR-0092, ADR-0116): marts
// from rpt_outbox, retention (with the photo storage — of files too), alerts and, with Valkey and
// the photo storage configured, thumbnails of photos and exports to Excel and ZIP; with Valkey and
// an FCM key, push notifications; with Valkey and the key of the webhook secrets, orders to the
// connectors of projects. Like the API, `start` loads the configuration, connects as
// sfa_app and returns `undefined` after a `fatal` line when it cannot start; bin/worker.ts turns
// that into the exit code.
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
import { noneConnector } from "./orders/connector.ts";
import {
  createTransferQueue,
  startTransferDispatcher,
  startTransferWorker,
} from "./orders/queue.ts";
import { createWebhookConnector } from "./orders/webhook.ts";
import { composePush } from "./push/compose.ts";
import { createFcmClient } from "./push/fcm.ts";
import { startPushDispatcher } from "./push/outbox.ts";
import { createPushQueue, startPushWorker } from "./push/queue.ts";
import { createPushStats, startStatsLog } from "./push/stats.ts";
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
  // Push (ADR-0116 п. 4–5, ADR-0117): the dispatcher always runs — without a sender it deletes the
  // events unsent, so the queue does not grow while push is off.
  const pushStats = createPushStats();
  const push =
    config.fcm && config.redisUrl ? { fcm: config.fcm, redisUrl: config.redisUrl } : undefined;
  if (!push)
    logger.warn("FCM_SERVICE_ACCOUNT_JSON or REDIS_URL is not set: push notifications are off");
  const pushQueue = push ? createPushQueue(push.redisUrl) : undefined;
  const pushWorker = push
    ? startPushWorker({
        redisUrl: push.redisUrl,
        db,
        fcm: createFcmClient(push.fcm),
        compose: composePush,
        logger,
        errors,
        stats: pushStats,
      })
    : undefined;
  const pushDispatcher = startPushDispatcher({ db, queue: pushQueue, logger, stats: pushStats });
  const pushStatsLog = startStatsLog(pushStats, logger);
  // Orders to connectors (ADR-0134 п. 3): without Valkey or the key of the webhook secrets the
  // orders wait as `pending` and go once both are set.
  const transfers =
    config.connectorKeys && config.redisUrl
      ? { keys: config.connectorKeys, redisUrl: config.redisUrl }
      : undefined;
  if (!transfers)
    logger.warn("CONNECTOR_SECRET_KEY or REDIS_URL is not set: orders are not sent to webhooks");
  const transferQueue = transfers ? createTransferQueue(transfers.redisUrl) : undefined;
  const transferWorker = transfers
    ? startTransferWorker({
        redisUrl: transfers.redisUrl,
        db,
        keys: transfers.keys,
        connector: (s) =>
          s.kind === "webhook"
            ? createWebhookConnector({
                url: s.url,
                secret: s.secret,
                allowPrivate: config.connectorAllowPrivate,
              })
            : noneConnector,
        logger,
        errors,
      })
    : undefined;
  const transferDispatcher = transferQueue
    ? startTransferDispatcher({ db, queue: transferQueue, logger })
    : undefined;
  if (!files) logger.warn("the photo storage is not set: retention keeps photo files");
  const retentionMs = config.retentionMinutes * 60_000;
  const retention = startRetention({ db, files, logger, errors }, retentionMs);
  const martsStaleMs = Math.max(300_000, config.pollSeconds * 3_000);
  let alerts: AlertsSchedule | undefined;
  const closeThumbs = async () => {
    await Promise.all([
      dispatcher?.stop(),
      transferDispatcher?.stop(),
      pushDispatcher.stop(),
      retention.stop(),
      alerts?.stop(),
    ]);
    pushStatsLog.stop();
    await Promise.all([
      pushWorker?.close(),
      pushQueue?.close(),
      thumbWorker?.close(),
      thumbQueue?.close(),
      exportWorker?.close(),
      exportQueue?.close(),
      transferWorker?.close(),
      transferQueue?.close(),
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
      // Rounds every 30 s; ten minutes of silence is a stuck round.
      { name: "push", lastBeat: pushDispatcher.lastBeat, staleAfterMs: 600_000 },
      // Polls every 5 s; ten minutes of silence is a stuck dispatcher.
      ...(transferDispatcher
        ? [{ name: "transfers", lastBeat: transferDispatcher.lastBeat, staleAfterMs: 600_000 }]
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
