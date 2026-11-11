// Error reporting to Sentry (task 0.11, RFC-3 «Наблюдаемость и безопасность»): environment,
// release, tags `tenant` and `project` when the request knows them. Events never carry passwords,
// tokens, the Authorization header, emails or names of people (S0-E2): the API attaches no
// headers or bodies, and `scrubEvent` strips whatever an SDK integration adds.
import * as Sentry from "@sentry/node";
import type { FastifyRequest } from "fastify";
import { currentUser } from "./modules/auth/index.ts";

export interface ErrorReporter {
  /** A 5xx of a request: reported with the request's tags, without its headers or body. */
  captureRequestError(err: unknown, request: FastifyRequest): void;
  /**
   * A failure of background work (the daily expansion of the visit plan, ADR-0039 п. 6): `job`
   * names the work, `tenant`/`project` — what it ran for.
   */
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
  /**
   * Report uncaught exceptions and unhandled rejections of the process (Sentry's default handlers).
   * Off in tests: the test runner owns the process.
   */
  processHandlers?: boolean;
}

const PROCESS_INTEGRATIONS = new Set(["OnUncaughtException", "OnUnhandledRejection"]);
/**
 * Sentry's Fastify integration reports request errors on its own, without our tags and scrubbing
 * order (and Dedupe then drops our event): the error handler of the app reports instead.
 */
const REPLACED_INTEGRATIONS = new Set(["Fastify"]);

export function createErrorReporter(options: ErrorReporterOptions): ErrorReporter {
  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    sendDefaultPii: false,
    // Errors only: no tracing, no profiling.
    tracesSampleRate: 0,
    includeLocalVariables: false,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
    ...(options.transport ? { transport: options.transport } : {}),
    integrations: (defaults) =>
      defaults.filter(
        (i) =>
          !REPLACED_INTEGRATIONS.has(i.name) &&
          !(options.processHandlers === false && PROCESS_INTEGRATIONS.has(i.name)),
      ),
  });
  return {
    captureRequestError(err, request) {
      Sentry.withScope((scope) => {
        const tags = requestTags(request);
        if (tags.tenant) scope.setTag("tenant", tags.tenant);
        if (tags.project) scope.setTag("project", tags.project);
        if (tags.userId) scope.setUser({ id: tags.userId });
        scope.setTag("request_id", request.id);
        scope.setTag("method", request.method);
        // The route pattern (`/projects/:projectId`), not the URL: no query string, no values.
        scope.setTag("route", request.routeOptions.url ?? "unknown");
        Sentry.captureException(err);
      });
    },
    captureJobError(err, tags) {
      Sentry.withScope((scope) => {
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

export interface RequestTags {
  tenant?: string;
  project?: string;
  userId?: string;
}

/**
 * Tenant and project of a request, when known: from the route parameters (`:tenantId`,
 * `:projectId`), otherwise from the signed-in user's memberships — a mobile user has exactly one
 * project (RFC-0), an admin user may have one. Unknown stays unset.
 */
export function requestTags(request: FastifyRequest): RequestTags {
  const params = (request.params ?? {}) as Record<string, unknown>;
  const tags: RequestTags = {};
  if (typeof params.tenantId === "string") tags.tenant = params.tenantId;
  if (typeof params.projectId === "string") tags.project = params.projectId;
  let user: ReturnType<typeof currentUser> | undefined;
  try {
    user = currentUser(request);
  } catch {
    // Unguarded route or the guard has not run yet (failed before it): no user.
  }
  if (!user) return tags;
  tags.userId = user.id;
  const membership =
    user.memberships.find((m) => m.projectId === tags.project) ??
    (tags.project === undefined && tags.tenant === undefined && user.memberships.length === 1
      ? user.memberships[0]
      : undefined);
  if (membership) {
    tags.project ??= membership.projectId;
    tags.tenant ??= membership.tenantId;
  }
  return tags;
}

export const FILTERED = "[Filtered]";

/** Keys whose values never leave the API in an event, at any depth. */
const SENSITIVE_KEY =
  /pass(word)?|token|secret|authorization|cookie|session|e-?mail|^(user_?name|full_?name|first_?name|last_?name|middle_?name|display_?name|surname|patronymic)$|^dsn$|^key$/i;
/**
 * `name` is a person's name (`user.name`, `member.name`, #38) everywhere but in the contexts the
 * SDK describes the machine with: `os.name`, `browser.name`, `runtime.name`, `gpu.name`.
 */
const NAMED_THINGS = new Set(["os", "client_os", "browser", "runtime", "gpu"]);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** A JWT (three base64url parts) or a Bearer credential. */
const TOKEN = /\beyJ[\w-]+\.[\w-]+\.[\w-]+|\bBearer\s+[\w.~+/-]+=*/g;
/**
 * A refresh token (`newRefreshToken` of auth/tokens.ts: 32 random bytes, base64url) — exactly 43
 * base64url characters standing alone, with both upper and lower case letters (a random token lacks
 * one of them with a chance of ~1e-10). Its hash has the same shape and goes too; names of database
 * constraints (snake_case, some of exactly 43 characters) and UUIDs (36) stay.
 */
/** The API key of a project (ADR-0133 п. 1): `sfa_` and 43 base64url characters. */
const API_KEY = /\bsfa_[\w-]{43}(?![\w-])/g;
/** The webhook secret of a project (ADR-0134 п. 2): `whsec_` and 43 base64url characters. */
const WEBHOOK_SECRET = /\bwhsec_[\w-]{43}(?![\w-])/g;
const REFRESH_TOKEN = /(?<![\w-])(?=[\w-]*[A-Z])(?=[\w-]*[a-z])[\w-]{43}(?![\w-])/g;
/**
 * The parameters Drizzle appends to a failed query (`DrizzleQueryError`: "Failed query: …\nparams:
 * …") are the values of the row: emails, names, password hashes. The query itself has only `$n`.
 */
const QUERY_PARAMS = /(\nparams: )[\s\S]*$/;
/** Headers that are safe to keep if an integration attaches them. */
const SAFE_HEADERS = new Set(["user-agent", "content-type", "content-length", "x-request-id"]);
const MAX_DEPTH = 8;

/** Query parameters, emails and tokens inside free text (error messages, breadcrumbs). */
export function scrubText(text: string): string {
  return text
    .replace(QUERY_PARAMS, `$1${FILTERED}`)
    .replace(TOKEN, FILTERED)
    .replace(API_KEY, FILTERED)
    .replace(WEBHOOK_SECRET, FILTERED)
    .replace(REFRESH_TOKEN, FILTERED)
    .replace(EMAIL, FILTERED);
}

function sensitive(key: string, parent: string | undefined): boolean {
  if (SENSITIVE_KEY.test(key)) return true;
  return key.toLowerCase() === "name" && !(parent !== undefined && NAMED_THINGS.has(parent));
}

function scrubValue(value: unknown, depth = 0, parent?: string): unknown {
  if (typeof value === "string") return scrubText(value);
  if (value === null || typeof value !== "object" || depth >= MAX_DEPTH) return value;
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1, parent));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      sensitive(k, parent) ? FILTERED : scrubValue(v, depth + 1, k),
    ]),
  );
}

function scrubUrl(url: string): string {
  // Query strings may carry anything; the path is enough to find the route.
  return scrubText(url.split("?")[0] ?? url);
}

/**
 * Removes passwords, tokens, Authorization, cookies, emails, people's names and query parameters
 * from an event.
 */
export function scrubEvent<E extends Sentry.Event>(event: E): E {
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  if (event.request) {
    const { headers, url, method } = event.request;
    event.request = {
      ...(method ? { method } : {}),
      ...(url ? { url: scrubUrl(url) } : {}),
      ...(headers
        ? {
            headers: Object.fromEntries(
              Object.entries(headers).filter(([name]) => SAFE_HEADERS.has(name.toLowerCase())),
            ),
          }
        : {}),
    };
  }
  if (event.message) event.message = scrubText(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = scrubText(exception.value);
    for (const frame of exception.stacktrace?.frames ?? []) delete frame.vars;
  }
  if (event.extra) event.extra = scrubValue(event.extra) as typeof event.extra;
  if (event.contexts) event.contexts = scrubValue(event.contexts) as typeof event.contexts;
  if (event.tags) event.tags = scrubValue(event.tags) as typeof event.tags;
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb);
  return event;
}

export function scrubBreadcrumb(breadcrumb: Sentry.Breadcrumb): Sentry.Breadcrumb {
  const out = { ...breadcrumb };
  if (out.message) out.message = scrubText(out.message);
  if (out.data) {
    const data = scrubValue(out.data) as Record<string, unknown>;
    if (typeof data.url === "string") data.url = scrubUrl(data.url);
    out.data = data;
  }
  return out;
}
