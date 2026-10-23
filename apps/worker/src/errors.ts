// Errors of background work to Sentry (RFC-3 «Наблюдаемость», task 0.11 for the API): environment,
// release, tags `job`, `tenant`, `project`. No user, no request, no breadcrumbs: the worker has no
// people in its context, and an event never carries more than the exception itself — whose text
// `scrubEvent` cleans of query parameters, emails and tokens (#38). Alerts (task 7.1, ADR-0090):
// warnings of thresholds and the heartbeat of the worker's cron monitor.
import * as Sentry from "@sentry/node";

/** The worker's cron monitor in Sentry (ADR-0090 п. 2): the SDK creates and updates it. */
export const HEARTBEAT_MONITOR = "worker";
export const HEARTBEAT_CONFIG = {
  schedule: { type: "interval", value: 5, unit: "minute" },
  // Missed after 5 + 3 minutes without a check-in: the email comes within 10 (S7-2).
  checkinMargin: 3,
  maxRuntime: 5,
  failureIssueThreshold: 1,
  recoveryThreshold: 1,
} satisfies NonNullable<Parameters<typeof Sentry.captureCheckIn>[1]>;

/** A threshold of the alerts job that is crossed in a project (ADR-0090 п. 3). */
export interface ThresholdWarning {
  /** `outbox_lag`, `export_stuck`, … */
  threshold: string;
  tenant: string;
  project: string;
  /** What was measured and the limit, in the unit of the threshold: numbers, never values of rows. */
  value: number;
  limit: number;
}

export interface ErrorReporter {
  captureJobError(err: unknown, tags: { job: string; tenant?: string; project?: string }): void;
  /** Waits for queued events (shutdown). */
  close(timeoutMs?: number): Promise<void>;
}

/** What the alerts job sends (ADR-0090). */
export interface AlertReporter {
  /** A warning event: one Sentry issue per threshold and project (the fingerprint). */
  captureThreshold(warning: ThresholdWarning): void;
  /** A check-in of the worker's heartbeat: `error` — a loop is stuck; silence — the worker stopped. */
  checkIn(status: "ok" | "error"): void;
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

export function createErrorReporter(options: ErrorReporterOptions): ErrorReporter & AlertReporter {
  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    serverName: "worker",
    sendDefaultPii: false,
    tracesSampleRate: 0,
    includeLocalVariables: false,
    beforeSend: (event) => scrubEvent(event),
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
    captureThreshold(warning) {
      Sentry.withScope((scope) => {
        scope.setLevel("warning");
        scope.setTag("service", "worker");
        scope.setTag("job", "alerts");
        scope.setTag("alert", "threshold");
        scope.setTag("threshold", warning.threshold);
        scope.setTag("tenant", warning.tenant);
        scope.setTag("project", warning.project);
        scope.setExtras({ value: warning.value, limit: warning.limit });
        scope.setFingerprint(["threshold", warning.threshold, warning.project]);
        Sentry.captureMessage(
          `threshold ${warning.threshold}: ${warning.value} > ${warning.limit}`,
          "warning",
        );
      });
    },
    checkIn(status) {
      Sentry.captureCheckIn({ monitorSlug: HEARTBEAT_MONITOR, status }, HEARTBEAT_CONFIG);
    },
    async close(timeoutMs = 2_000) {
      await Sentry.close(timeoutMs);
    },
  };
}

export const FILTERED = "[Filtered]";

/**
 * The parameters Drizzle appends to a failed query (`DrizzleQueryError`: "Failed query: …\nparams:
 * …") are the values of the row: names of staff and outlets, answers. The query has only `$n`.
 */
const QUERY_PARAMS = /(\nparams: )[\s\S]*$/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** A JWT (three base64url parts) or a Bearer credential. */
const TOKEN = /\beyJ[\w-]+\.[\w-]+\.[\w-]+|\bBearer\s+[\w.~+/-]+=*/g;

/** Query parameters, emails and tokens inside free text (messages of errors). */
export function scrubText(text: string): string {
  return text
    .replace(QUERY_PARAMS, `$1${FILTERED}`)
    .replace(TOKEN, FILTERED)
    .replace(EMAIL, FILTERED);
}

/** The text of the message and of every exception (with its causes), scrubbed; no user. */
export function scrubEvent<E extends Sentry.Event>(event: E): E {
  delete event.user;
  delete event.request;
  if (event.message) event.message = scrubText(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = scrubText(exception.value);
  }
  return event;
}
