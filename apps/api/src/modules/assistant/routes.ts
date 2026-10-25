// HTTP of `assistant` under the admin prefix (`/api/admin/v1`, ADR-0122 п. 1): whether the assistant
// is on with the suggestions of the screen, the answer as Server-Sent Events, and the rating of an
// answer. The log gets numbers and ids only, never the question or the answer (п. 6).
import { Readable } from "node:stream";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { currentLocale, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { AssistantEvent, AssistantService } from "./service.ts";

/** Turns of the conversation sent with a question. */
export const MAX_HISTORY = 10;
export const MAX_QUESTION_CHARS = 1_000;
/** An earlier answer, as long as the longest one the model can write. */
const MAX_TURN_CHARS = 20_000;
/** All earlier turns together, about 4 thousand tokens: the client drops the oldest beyond it. */
export const MAX_HISTORY_CHARS = 16_000;
/** An id of a help article, as the model links it (`help:<id>`). */
const ArticleId = z
  .string()
  .max(200)
  .regex(/^[a-z0-9][a-z0-9/-]*$/);

const ProjectId = z.uuid().meta({
  description: "The project of the current screen: the client of its limit and the roles there",
});
const Route = z.string().max(200).meta({
  description:
    "The route of the current screen as in the admin router (`/projects/$projectId/outlets`)",
});

const StatusQuery = z.object({ project_id: ProjectId.optional(), route: Route.optional() });

const AssistantStatus = z
  .object({
    enabled: z.boolean().meta({
      description:
        "`false` — no button: the environment has no key of the provider (ADR-0122 п. 8)",
    }),
    suggestions: z.array(z.string()).meta({
      description:
        "Questions to offer on the screen: the headings of its help article for the roles of the user, at most 3",
    }),
  })
  .meta({ id: "AssistantStatus" });

const AssistantTurn = z
  .object({
    role: z.enum(["user", "assistant"]),
    text: z.string().min(1).max(MAX_TURN_CHARS),
  })
  .meta({ id: "AssistantTurn" });

const AssistantAnswerRequest = z
  .strictObject({
    question: z.string().trim().min(1).max(MAX_QUESTION_CHARS),
    history: z
      .array(AssistantTurn)
      .max(MAX_HISTORY)
      .refine(
        (turns) =>
          turns.length % 2 === 0 &&
          turns.every((t, i) => t.role === (i % 2 === 0 ? "user" : "assistant")),
        { error: () => messages().assistant.historyOrder },
      )
      .refine((turns) => turns.reduce((n, t) => n + t.text.length, 0) <= MAX_HISTORY_CHARS, {
        error: () => messages().assistant.historyLength,
      })
      .default([])
      .meta({
        description:
          "Earlier turns of the conversation, oldest first: a question of the user, then the answer, and so on; at most 16000 characters together",
      }),
    project_id: ProjectId.optional(),
    route: Route.optional(),
  })
  .meta({ id: "AssistantAnswerRequest" });

const Article = z.object({ id: z.string(), title: z.string() });

const AssistantEventSchema = z
  .discriminatedUnion("type", [
    z.object({ type: z.literal("delta"), text: z.string() }).meta({
      description: "The next piece of the answer, Markdown; links to articles as `help:<id>`",
    }),
    z
      .object({
        type: z.literal("done"),
        articles: z.array(Article).meta({ description: "Articles the answer links, in order" }),
        screens: z.array(z.object({ path: z.string(), title: z.string() })).meta({
          description:
            "Buttons to screens of these articles open to the user: `path` is an address of the admin",
        }),
        truncated: z.boolean().meta({
          description: "The answer reached its length limit: ask to narrow the question",
        }),
      })
      .meta({ description: "The answer is complete" }),
    z.object({ type: z.literal("error"), code: z.enum(["unavailable", "refused"]) }).meta({
      description:
        "The answer stopped: the provider is unavailable or declined; the text so far stays",
    }),
  ])
  .meta({
    id: "AssistantEvent",
    description:
      "An event of the stream of `text/event-stream`: each comes as one `data:` line with this JSON",
  });

const AssistantRefusal = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.literal("assistant_limit"),
    scope: z.enum(["user", "client"]).meta({
      description: "`user` — the questions of the user today; `client` — of the client this month",
    }),
  })
  .meta({ id: "AssistantRefusal" });

const AssistantFeedbackRequest = z
  .strictObject({
    rating: z.enum(["up", "down"]),
    articles: z
      .array(ArticleId)
      .max(MAX_HISTORY)
      .meta({ description: "`articles` of the `done` event of the answer rated" }),
  })
  .meta({ id: "AssistantFeedbackRequest" });

const notFound = () => ({
  statusCode: 404,
  error: "Not Found",
  message: messages().common.notFound,
});

const sse = (event: AssistantEvent) => `data: ${JSON.stringify(event)}\n\n`;

export function adminRoutes(service: AssistantService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");

    app.get(
      "/assistant",
      {
        preHandler: signedIn,
        schema: {
          summary: "Whether the help assistant is on, and the suggestions of the screen (ADR-0122)",
          querystring: StatusQuery,
          response: { 200: AssistantStatus, 401: ErrorResponse, 404: ErrorResponse },
        },
      },
      async (request, reply) => {
        const where = await service.where(currentUser(request), request.query.project_id);
        if (!where) return reply.code(404).send(notFound());
        if (!service.enabled) return { enabled: false, suggestions: [] };
        return {
          enabled: true,
          suggestions: service.suggestions(currentLocale(), where.roles, request.query.route),
        };
      },
    );

    app.post(
      "/assistant/answer",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Ask the help assistant: the answer streams as Server-Sent Events (ADR-0122 п. 1); the question is not stored",
          body: AssistantAnswerRequest,
          response: {
            200: {
              description: "Events of the answer: `delta`…, then `done` or `error`",
              content: { "text/event-stream": { schema: AssistantEventSchema } },
            },
            400: ErrorResponse,
            401: ErrorResponse,
            404: ErrorResponse,
            429: AssistantRefusal,
          },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        const locale = currentLocale();
        const abort = new AbortController();
        // The client closed the panel or the tab: stop the answer and the request to the model.
        reply.raw.on("close", () => {
          if (!reply.raw.writableFinished) abort.abort();
        });
        const start = await service.ask(
          {
            user,
            locale,
            question: request.body.question,
            history: request.body.history,
            projectId: request.body.project_id,
            route: request.body.route,
            signal: abort.signal,
          },
          (summary) =>
            request.log.info(
              {
                event: "assistant.answered",
                user_id: user.id,
                tenant_id: summary.tenantId,
                locale,
                model: summary.model,
                outcome: summary.outcome,
                input_tokens: summary.usage?.input,
                cache_read_tokens: summary.usage?.cacheRead,
                cache_write_tokens: summary.usage?.cacheWrite,
                output_tokens: summary.usage?.output,
                duration_ms: summary.durationMs,
                articles: summary.articles,
              },
              "assistant answered",
            ),
        );
        if (!start.ok) {
          if (start.reason === "not_found") return reply.code(404).send(notFound());
          request.log.info(
            { event: "assistant.limit", user_id: user.id, scope: start.scope },
            "assistant limit reached",
          );
          const m = messages().assistant;
          return reply.code(429).send({
            statusCode: 429,
            error: "Too Many Requests",
            message: start.scope === "user" ? m.limitUser : m.limitClient,
            code: "assistant_limit",
            scope: start.scope,
          });
        }
        const events = start.events;
        const body = Readable.from(
          (async function* () {
            for await (const event of events) yield sse(event);
          })(),
        );
        return (
          reply
            .type("text/event-stream; charset=utf-8")
            .header("cache-control", "no-cache")
            // nginx of staging: pass the events at once, not buffered.
            .header("x-accel-buffering", "no")
            // A stream is sent as it is, never serialized: the schema documents its events.
            .send(body as never)
        );
      },
    );

    app.post(
      "/assistant/feedback",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Rate an answer 👍/👎 (ADR-0122 п. 6): only the rating and the articles of the answer go to the log",
          body: AssistantFeedbackRequest,
          response: {
            204: z.null().meta({ description: "Noted" }),
            400: ErrorResponse,
            401: ErrorResponse,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        if (!service.enabled) return reply.code(404).send(notFound());
        request.log.info(
          {
            event: "assistant.feedback",
            user_id: currentUser(request).id,
            rating: request.body.rating,
            articles: request.body.articles,
          },
          "assistant answer rated",
        );
        return reply.code(204).send(null);
      },
    );
  };
}
