// Errors of background work to Sentry (RFC-3 «Наблюдаемость», task 0.11 for the API): environment,
// release, tags `job`, `tenant`, `project`. No user, no request, no breadcrumbs: the worker has no
// people in its context, and an event never carries more than the exception itself.
import * as Sentry from "@sentry/node";

export interface ErrorReporter {
  captureJobError(err: unknown, tags: { job: string; tenant?: string; project?: string }): void;
  /** Waits for queued events (shutdown). */
  close(timeoutMs?: number): Promise<void>;
}

export interface ErrorReporterOptions {
  dsn: string;
  environment: string;
  release: string | undefined;
  /** Tests: a transport that keeps the envelopes instead of sending them. */
  transport?: Sentry.NodeOptions["transport"];
  /** Report uncaught exceptions of the process; off in tests (the runner owns the process). */
  processHandlers?: boolean;
}

const PROCESS_INTEGRATIONS = new Set(["OnUncaughtException", "OnUnhandledRejection"]);

export function createErrorReporter(options: ErrorReporterOptions): ErrorReporter {
  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    serverName: "worker",
    sendDefaultPii: false,
    tracesSampleRate: 0,
    includeLocalVariables: false,
    beforeBreadcrumb: () => null,
    ...(options.transport ? { transport: options.transport } : {}),
    integrations: (defaults) =>
      defaults.filter(
        (i) => !(options.processHandlers === false && PROCESS_INTEGRATIONS.has(i.name)),
      ),
  });
  return {
    captureJobError(err, tags) {
      Sentry.withScope((scope) => {
        scope.setTag("service", "worker");
        scope.setTag("job", tags.job);
        if (tags.tenant) scope.setTag("tenant", tags.tenant);
        if (tags.project) scope.setTag("project", tags.project);
        Sentry.captureException(err);
      });
    },
    async close(timeoutMs = 2_000) {
      await Sentry.close(timeoutMs);
    },
  };
}
