// Error reporting to Sentry (task 0.11, RFC-3 «Наблюдаемость и безопасность»): environment,
// release, tags `tenant` and `project` when the screen knows them. Events never carry passwords,
// tokens, the Authorization header, emails or names of people (S0-E2): no user but its id, no
// request headers or bodies, emails and tokens cut out of messages and breadcrumbs.
import * as Sentry from "@sentry/react";
import type { SessionUser } from "./session";

export interface ReportingOptions {
  dsn: string;
  environment: string;
  release: string | undefined;
  /** Tests: a transport that keeps the envelopes instead of sending them. */
  transport?: Sentry.BrowserOptions["transport"];
}

/** Starts Sentry; without a DSN (local, tests, e2e) reporting stays off. Returns whether it is on. */
export function initErrorReporting(options: ReportingOptions | undefined): boolean {
  if (!options) return false;
  Sentry.init({
    dsn: options.dsn,
    environment: options.environment,
    release: options.release,
    sendDefaultPii: false,
    // Errors only: no tracing, no session replay.
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
    ...(options.transport ? { transport: options.transport } : {}),
  });
  return true;
}

export interface ContextTags {
  tenant?: string;
  project?: string;
}

/**
 * Tenant and project of the current screen, when known: from the route parameters
 * (`/tenants/$tenantId`), otherwise from a user with exactly one project.
 */
export function contextTags(
  user: SessionUser | undefined,
  params: Record<string, string | undefined>,
): ContextTags {
  const tags: ContextTags = {};
  if (params.tenantId) tags.tenant = params.tenantId;
  if (params.projectId) tags.project = params.projectId;
  const projects = new Set(user?.memberships.map((m) => m.project_id));
  const only = projects.size === 1 ? user?.memberships[0] : undefined;
  if (only && (tags.tenant === undefined || tags.tenant === only.tenant_id)) {
    tags.tenant ??= only.tenant_id;
    tags.project ??= only.project_id;
  }
  return tags;
}

/** Puts the user id and the screen's tags on the events that follow. */
export function setReportingContext(
  user: SessionUser | undefined,
  params: Record<string, string | undefined>,
): void {
  const tags = contextTags(user, params);
  Sentry.setUser(user ? { id: user.id } : null);
  Sentry.setTag("tenant", tags.tenant);
  Sentry.setTag("project", tags.project);
}

export const FILTERED = "[Filtered]";

/** Keys whose values never leave the page in an event, at any depth. */
const SENSITIVE_KEY =
  /pass(word)?|token|secret|authorization|cookie|session|e-?mail|^(user_?name|full_?name|first_?name|last_?name|middle_?name|display_?name|surname|patronymic)$|^dsn$/i;
/**
 * `name` is a person's name (`user.name`, `member.name`, #38) everywhere but in the contexts the
 * SDK describes the machine with: `os.name`, `browser.name`, `runtime.name`, `gpu.name`.
 */
const NAMED_THINGS = new Set(["os", "client_os", "browser", "runtime", "gpu"]);
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** A JWT (three base64url parts) or a Bearer credential. */
const TOKEN = /\beyJ[\w-]+\.[\w-]+\.[\w-]+|\bBearer\s+[\w.~+/-]+=*/g;
/**
 * A refresh token of the API (32 random bytes, base64url): exactly 43 such characters alone, with
 * both upper and lower case letters (snake_case identifiers of that length stay).
 */
const REFRESH_TOKEN = /(?<![\w-])(?=[\w-]*[A-Z])(?=[\w-]*[a-z])[\w-]{43}(?![\w-])/g;
const MAX_DEPTH = 8;

/** Emails and tokens inside free text (error messages, breadcrumbs). */
export function scrubText(text: string): string {
  return text.replace(TOKEN, FILTERED).replace(REFRESH_TOKEN, FILTERED).replace(EMAIL, FILTERED);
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
  // Query strings and fragments may carry anything; the path is enough to find the screen.
  return scrubText(url.split(/[?#]/)[0] ?? url);
}

/** Removes passwords, tokens, Authorization, cookies, emails and people's names from an event. */
export function scrubEvent<E extends Sentry.Event>(event: E): E {
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  if (event.request) {
    // The browser SDK adds the page URL and the User-Agent; nothing else is kept.
    const { url, headers } = event.request;
    const userAgent = headers?.["User-Agent"];
    event.request = {
      ...(url ? { url: scrubUrl(url) } : {}),
      ...(userAgent ? { headers: { "User-Agent": userAgent } } : {}),
    };
  }
  if (event.message) event.message = scrubText(event.message);
  for (const exception of event.exception?.values ?? []) {
    if (exception.value) exception.value = scrubText(exception.value);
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
    for (const key of ["url", "from", "to"]) {
      if (typeof data[key] === "string") data[key] = scrubUrl(data[key]);
    }
    out.data = data;
  }
  return out;
}
