// Module `assistant`: the help assistant of the admin (#144, ADR-0122) — answers about the admin
// from the help articles (`docs/help/`) alone, through Claude; no data of the client goes to the
// model, the conversation is not stored. This file is the public service of the module: other
// modules import only from here (checked by src/modules/boundaries.test.ts).
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth, CurrentUser } from "../auth/index.ts";
import type { AdminProjectScope } from "../projects/index.ts";
import { type HelpLibrary, readHelp } from "./knowledge.ts";
import type { AssistantLimits } from "./limits.ts";
import { type AssistantProvider, claudeProvider } from "./provider.ts";
import { adminRoutes } from "./routes.ts";
import { AssistantService } from "./service.ts";

export type { AssistantLimits } from "./limits.ts";
export type { AssistantProvider, ProviderEvent } from "./provider.ts";
export { ProviderError } from "./provider.ts";

export interface AssistantOptions {
  auth: Auth;
  /** The tenant of a project and whether the user sees it (`adminScope` of `projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /**
   * `ANTHROPIC_API_KEY` and `ASSISTANT_MODEL`; unset key — the assistant is off: `enabled: false`,
   * the answer 404. Tests pass `provider` instead.
   */
  claude?: { apiKey: string; model: string } | undefined;
  provider?: AssistantProvider | undefined;
  limits: AssistantLimits;
  /** The articles; `docs/help/` of the image unless a test gives its own. */
  library?: HelpLibrary | undefined;
  /** A refused key or a failure of an answer on our side: Sentry. */
  onError?: ((err: unknown) => void) | undefined;
  now?: (() => Date) | undefined;
  /** Tests: a shorter wait for the next event of the provider. */
  idleMs?: number | undefined;
}

export interface Assistant {
  /** `GET /assistant`, `POST /assistant/answer`, `POST /assistant/feedback` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
}

export function createAssistant(options: AssistantOptions): Assistant {
  let library = options.library;
  const service = new AssistantService({
    provider: options.provider ?? (options.claude ? claudeProvider(options.claude) : undefined),
    // Read on first use: the operator tools and the OpenAPI generation never need the articles.
    library: () => {
      library ??= readHelp();
      return library;
    },
    limits: options.limits,
    adminScope: options.adminScope,
    onError: options.onError,
    now: options.now ?? (() => new Date()),
    idleMs: options.idleMs,
  });
  return { adminRoutes: adminRoutes(service, options.auth) };
}
