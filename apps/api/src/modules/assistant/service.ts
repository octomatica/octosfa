// The assistant (ADR-0122): who may ask, what the model is given, and the answer as events of the
// stream — text checked for links, then the articles and screens of the answer.
import {
  articleForRoute,
  type HelpRole,
  helpRoles,
  ROUTE_ROLES,
  screenPath,
  visibleArticles,
} from "@sfa/help";
import type { Locale } from "../../i18n/index.ts";
import type { CurrentUser } from "../auth/index.ts";
import type { AdminProjectScope } from "../projects/index.ts";
import { type HelpLibrary, headingsOf, helpPrefix } from "./knowledge.ts";
import { type AssistantLimits, type LimitScope, QuestionLimiter } from "./limits.ts";
import { LinkFilter } from "./links.ts";
import {
  type AnswerEnd,
  type AssistantProvider,
  PROVIDER_TIMEOUT_MS,
  ProviderError,
  type Turn,
  type Usage,
} from "./provider.ts";

/** Suggestions of a screen: the first headings of its article. */
export const SUGGESTIONS = 3;
/** Buttons to screens under an answer. */
export const MAX_SCREENS = 3;

export type AssistantEvent =
  | { type: "delta"; text: string }
  | {
      type: "done";
      articles: { id: string; title: string }[];
      screens: { path: string; title: string }[];
      truncated: boolean;
    }
  | { type: "error"; code: "unavailable" | "refused" };

/** What the log gets of an answer (ADR-0122 п. 6): numbers and ids, never the text. */
export interface AnswerSummary {
  tenantId: string | undefined;
  model: string;
  outcome: AnswerEnd | "unavailable" | "key_refused" | "aborted";
  usage: Usage | undefined;
  durationMs: number;
  articles: string[];
}

export interface Question {
  user: CurrentUser;
  locale: Locale;
  question: string;
  /** Earlier turns, oldest first, starting with the user's and ending with the assistant's. */
  history: Turn[];
  projectId: string | undefined;
  /** The route of the current screen (`/projects/$projectId/outlets`). */
  route: string | undefined;
  /** Aborted when the client goes away: the request to the model stops too. */
  signal?: AbortSignal | undefined;
}

export type Start =
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "limit"; scope: LimitScope }
  | { ok: true; events: AsyncGenerator<AssistantEvent> };

export interface AssistantDeps {
  /** Unset — no key: the assistant is off (ADR-0122 п. 8). */
  provider: AssistantProvider | undefined;
  library: () => HelpLibrary;
  limits: AssistantLimits;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** The key is refused, or an answer failed on our side: an alert in Sentry. */
  onError?: ((err: unknown) => void) | undefined;
  now: () => Date;
  /**
   * Longest wait for the next event of the provider: the timeout of the SDK ends with the headers
   * of the answer, this one covers the stream (ADR-0122 п. 11).
   */
  idleMs?: number | undefined;
}

interface Where {
  tenantId: string | undefined;
  roles: Set<HelpRole>;
}

export class AssistantService {
  readonly #deps: AssistantDeps;
  readonly #limiter: QuestionLimiter;
  readonly #prefixes = new Map<Locale, string>();

  constructor(deps: AssistantDeps) {
    this.#deps = deps;
    this.#limiter = new QuestionLimiter(deps.limits, deps.now);
  }

  get enabled(): boolean {
    return this.#deps.provider !== undefined;
  }

  /**
   * The tenant and help roles of the user where they are: in a project they see — its client and
   * their roles there; outside a project — their client if they have only one, and all their roles.
   * `undefined` — a project the user does not see.
   */
  async where(user: CurrentUser, projectId: string | undefined): Promise<Where | undefined> {
    const memberships = user.memberships.map((m) => ({ projectId: m.projectId, role: m.role }));
    if (projectId !== undefined) {
      const scope = await this.#deps.adminScope(user, projectId);
      if (!scope) return undefined;
      return {
        tenantId: scope.tenantId,
        roles: helpRoles(user.isPlatformAdmin, memberships, projectId),
      };
    }
    const tenants = new Set(user.memberships.map((m) => m.tenantId));
    return {
      tenantId: !user.isPlatformAdmin && tenants.size === 1 ? [...tenants][0] : undefined,
      roles: helpRoles(user.isPlatformAdmin, memberships),
    };
  }

  /** Suggestions of the screen: the headings of its article for the roles of the user. */
  suggestions(locale: Locale, roles: ReadonlySet<HelpRole>, route: string | undefined): string[] {
    if (route === undefined) return [];
    const visible = visibleArticles(this.#deps.library().articles(locale), roles);
    const article = articleForRoute(visible, route);
    return article ? headingsOf(article).slice(0, SUGGESTIONS) : [];
  }

  async ask(q: Question, log: (summary: AnswerSummary) => void): Promise<Start> {
    const provider = this.#deps.provider;
    if (!provider) return { ok: false, reason: "not_found" };
    const where = await this.where(q.user, q.projectId);
    if (!where) return { ok: false, reason: "not_found" };
    // The help is read before the stream starts: a broken one is a 500 of the request, not a cut
    // answer.
    const library = this.#deps.library();
    const prefix = this.#prefix(q.locale);
    const limit = this.#limiter.take(q.user.id, where.tenantId);
    if (limit) return { ok: false, reason: "limit", scope: limit };
    return {
      ok: true,
      events: this.#answer(provider, library, prefix, q, where, log),
    };
  }

  async *#answer(
    provider: AssistantProvider,
    library: HelpLibrary,
    prefix: string,
    q: Question,
    { tenantId, roles }: Where,
    log: (summary: AnswerSummary) => void,
  ): AsyncGenerator<AssistantEvent> {
    const visible = visibleArticles(library.articles(q.locale), roles);
    const readable = new Set(visible.map((a) => a.id));
    const links = new LinkFilter((id) => readable.has(id));
    const controller = new AbortController();
    const abort = () => controller.abort();
    q.signal?.addEventListener("abort", abort, { once: true });
    if (q.signal?.aborted) controller.abort();
    // The provider went silent mid-answer: the request stops and the user is told.
    let silent = false;
    let idle: NodeJS.Timeout | undefined;
    const wait = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        silent = true;
        controller.abort();
      }, this.#deps.idleMs ?? PROVIDER_TIMEOUT_MS);
    };
    const started = this.#deps.now().getTime();
    const summary: AnswerSummary = {
      tenantId,
      model: provider.model,
      outcome: "aborted",
      usage: undefined,
      durationMs: 0,
      articles: [],
    };
    try {
      wait();
      for await (const event of provider.answer({
        prefix,
        context: context(q, roles, visible),
        turns: [...q.history, { role: "user", text: q.question }],
        signal: controller.signal,
      })) {
        wait();
        if (event.type === "text") {
          const text = links.push(event.text);
          if (text !== "") yield { type: "delta", text };
          continue;
        }
        summary.usage = event.usage;
        summary.outcome = event.end;
        const rest = links.end();
        if (rest !== "") yield { type: "delta", text: rest };
        if (event.end === "refused") {
          yield { type: "error", code: "refused" };
          return;
        }
        const linked = links.linked.flatMap((id) => {
          const a = library.article(q.locale, id);
          return a ? [a] : [];
        });
        yield {
          type: "done",
          articles: linked.map((a) => ({ id: a.id, title: a.title })),
          screens: screensOf(linked, roles, q.projectId),
          truncated: event.end === "truncated",
        };
        return;
      }
      // The stream ended without the end of the message (or the client went away).
      if (controller.signal.aborted && !silent) return;
      summary.outcome = "unavailable";
      yield { type: "error", code: "unavailable" };
    } catch (err) {
      if (silent) {
        summary.outcome = "unavailable";
        yield { type: "error", code: "unavailable" };
        return;
      }
      if (controller.signal.aborted) return;
      summary.outcome =
        err instanceof ProviderError && err.kind === "key" ? "key_refused" : "unavailable";
      // A refused key and a bug go to Sentry; a provider that is down is only logged.
      if (!(err instanceof ProviderError) || err.kind === "key") this.#deps.onError?.(err);
      yield { type: "error", code: "unavailable" };
    } finally {
      // The client went away mid-answer: the generator is closed, the request to the model too.
      clearTimeout(idle);
      q.signal?.removeEventListener("abort", abort);
      controller.abort();
      summary.durationMs = this.#deps.now().getTime() - started;
      summary.articles = [...links.linked];
      log(summary);
    }
  }

  #prefix(locale: Locale): string {
    let prefix = this.#prefixes.get(locale);
    if (prefix === undefined) {
      prefix = helpPrefix(this.#deps.library(), locale);
      this.#prefixes.set(locale, prefix);
    }
    return prefix;
  }
}

/**
 * What changes per request, after the cached prefix: the roles of the user and the current screen.
 * A route is named only if it is a screen of the admin, so nothing the client sends reaches the
 * model but the question and the conversation.
 */
export function context(
  q: Pick<Question, "route">,
  roles: ReadonlySet<HelpRole>,
  visible: Parameters<typeof articleForRoute>[0],
): string {
  const lines = [
    `The roles of the user here: ${roles.size === 0 ? "none" : [...roles].join(", ")}.`,
  ];
  const route = q.route !== undefined && q.route in ROUTE_ROLES ? q.route : undefined;
  if (route === undefined) lines.push("The current screen is not known.");
  else {
    const article = articleForRoute(visible, route);
    lines.push(
      article
        ? `The current screen: ${route}, described in the article "${article.title}" (${article.id}).`
        : `The current screen: ${route}.`,
    );
  }
  return lines.join("\n");
}

/**
 * Buttons to the screens of the linked articles (ADR-0122 п. 5): the first route of each article
 * open to the roles of the user, with every parameter known — only `$projectId`, of the current
 * project. One per address, at most {@link MAX_SCREENS}.
 */
export function screensOf(
  articles: readonly { routes: string[]; title: string }[],
  roles: ReadonlySet<HelpRole>,
  projectId: string | undefined,
): { path: string; title: string }[] {
  const params: Record<string, string> = projectId === undefined ? {} : { projectId };
  const screens: { path: string; title: string }[] = [];
  for (const article of articles) {
    for (const route of article.routes) {
      const path = screenPath(route, roles, params);
      if (path === undefined) continue;
      if (!screens.some((s) => s.path === path)) screens.push({ path, title: article.title });
      break;
    }
    if (screens.length === MAX_SCREENS) break;
  }
  return screens;
}
