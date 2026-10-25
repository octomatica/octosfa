// The help assistant of the admin (issue 144, task A.3, ADR-0122): the conversation of the panel. It
// lives in the memory of the tab until «New conversation» or a reload (В2): the server keeps
// nothing. An answer comes as Server-Sent Events of `POST /assistant/answer`, read through the
// generated client with `parseAs: "stream"` (ADR-0122 п. 1).
import type { AdminClient, components } from "@sfa/api-client";

type Schemas = components["schemas"];
export type AssistantStatus = Schemas["AssistantStatus"];
export type AssistantEvent = Schemas["AssistantEvent"];
type Done = Extract<AssistantEvent, { type: "done" }>;
export type AnswerArticle = Done["articles"][number];
export type AnswerScreen = Done["screens"][number];
export type AssistantTurn = Schemas["AssistantTurnInput"];

/** Limits of the request, as the API checks them (ADR-0122 п. 8, «Решения реализации»). */
export const MAX_QUESTION_CHARS = 1_000;
export const MAX_HISTORY_TURNS = 10;
export const MAX_HISTORY_CHARS = 16_000;

/**
 * Why an answer did not come: the limit of the user today or of the client this month (В3); the
 * provider is unavailable or declined, the assistant is off, the network failed (п. 11); the user
 * stopped it or closed the panel.
 */
export type AnswerProblem = "limit_user" | "limit_client" | "unavailable" | "stopped";

export interface Exchange {
  id: number;
  question: string;
  /** Markdown as it streams; links to articles are `help:<id>`, others the server removed. */
  answer: string;
  status: "streaming" | "done" | "failed";
  problem?: AnswerProblem | undefined;
  articles: AnswerArticle[];
  screens: AnswerScreen[];
  truncated: boolean;
  rating?: "up" | "down" | undefined;
}

/** The screen the question is asked on: the assistant takes it into account (В1). */
export interface Where {
  projectId?: string | undefined;
  /** The route of the screen as in the router: `/projects/$projectId/outlets`. */
  route?: string | undefined;
}

/** The article of a link of an answer (`help:<id>`); anything else is not a link. */
export function helpLinkId(href: string | undefined): string | undefined {
  const id = href?.startsWith("help:") ? href.slice("help:".length) : undefined;
  return id && /^[a-z0-9][a-z0-9/-]*$/.test(id) ? id : undefined;
}

/** The events of a `text/event-stream` body: one JSON per `data:` of an event. */
export async function* readEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<AssistantEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const take = function* (): Generator<AssistantEvent> {
    for (let end = buffer.indexOf("\n\n"); end !== -1; end = buffer.indexOf("\n\n")) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trimStart())
        .join("\n");
      if (data) yield JSON.parse(data) as AssistantEvent;
    }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      yield* take();
    }
    buffer += `${decoder.decode()}\n\n`;
    yield* take();
  } finally {
    reader.releaseLock();
  }
}

/**
 * The earlier turns sent with a question: answered questions only, newest kept, at most 10 turns
 * and 16000 characters together — the API refuses more.
 */
export function historyOf(exchanges: readonly Exchange[]): AssistantTurn[] {
  const kept: AssistantTurn[][] = [];
  let chars = 0;
  for (const e of [...exchanges].reverse()) {
    if (kept.length * 2 >= MAX_HISTORY_TURNS) break;
    if (e.status !== "done" || e.answer.trim() === "") continue;
    const size = e.question.length + e.answer.length;
    if (chars + size > MAX_HISTORY_CHARS) break;
    chars += size;
    kept.unshift([
      { role: "user", text: e.question },
      { role: "assistant", text: e.answer },
    ]);
  }
  return kept.flat();
}

/** The conversation of the panel: one per signed-in user and tab. */
export class Conversation {
  private exchanges: readonly Exchange[] = [];
  private readonly listeners = new Set<() => void>();
  private controller: AbortController | undefined;
  private nextId = 1;

  constructor(private readonly client: AdminClient) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The exchanges, oldest first; a new array on every change. */
  get = (): readonly Exchange[] => this.exchanges;

  /** An answer is coming: no new question until it ends. */
  get busy(): boolean {
    return this.exchanges.some((e) => e.status === "streaming");
  }

  private update(id: number, change: Partial<Exchange> | ((e: Exchange) => Partial<Exchange>)) {
    if (!this.exchanges.some((e) => e.id === id)) return;
    this.exchanges = this.exchanges.map((e) =>
      e.id === id ? { ...e, ...(typeof change === "function" ? change(e) : change) } : e,
    );
    for (const listener of this.listeners) listener();
  }

  async ask(question: string, where: Where): Promise<void> {
    const text = question.trim().slice(0, MAX_QUESTION_CHARS);
    if (!text || this.busy) return;
    const history = historyOf(this.exchanges);
    const id = this.nextId++;
    this.exchanges = [
      ...this.exchanges,
      {
        id,
        question: text,
        answer: "",
        status: "streaming",
        articles: [],
        screens: [],
        truncated: false,
      },
    ];
    for (const listener of this.listeners) listener();
    const controller = new AbortController();
    this.controller = controller;
    const fail = (problem: AnswerProblem) => this.update(id, { status: "failed", problem });
    try {
      const { data, error, response } = await this.client.POST("/api/admin/v1/assistant/answer", {
        body: {
          question: text,
          history,
          ...(where.projectId ? { project_id: where.projectId } : {}),
          ...(where.route ? { route: where.route } : {}),
        },
        parseAs: "stream",
        signal: controller.signal,
      });
      if (!data) {
        const limit =
          response.status === 429 && error && "code" in error && error.code === "assistant_limit";
        return fail(
          limit ? (error.scope === "client" ? "limit_client" : "limit_user") : "unavailable",
        );
      }
      for await (const event of readEvents(data)) {
        if (event.type === "delta") this.update(id, (e) => ({ answer: e.answer + event.text }));
        else if (event.type === "done")
          return this.update(id, {
            status: "done",
            articles: event.articles,
            screens: event.screens,
            truncated: event.truncated,
          });
        else return fail("unavailable");
      }
      // The stream ended without `done`: the API or the network dropped it.
      fail(controller.signal.aborted ? "stopped" : "unavailable");
    } catch {
      fail(controller.signal.aborted ? "stopped" : "unavailable");
    } finally {
      if (this.controller === controller) this.controller = undefined;
    }
  }

  /** Stops the answer coming: the API stops the request to the model too. */
  stop(): void {
    this.controller?.abort();
  }

  /** «New conversation»: the earlier questions are forgotten. */
  reset(): void {
    this.stop();
    this.exchanges = [];
    for (const listener of this.listeners) listener();
  }

  /** 👍/👎 under an answer (В6): once; only the rating and the articles reach the API's log. */
  async rate(id: number, rating: "up" | "down"): Promise<void> {
    const exchange = this.exchanges.find((e) => e.id === id);
    if (exchange?.status !== "done" || exchange.rating) return;
    this.update(id, { rating });
    try {
      await this.client.POST("/api/admin/v1/assistant/feedback", {
        // The API takes at most 10 articles (as many as turns of a conversation).
        body: { rating, articles: exchange.articles.slice(0, MAX_HISTORY_TURNS).map((a) => a.id) },
      });
    } catch {
      // A rating is a hint for the help writers, not worth an error on the screen.
    }
  }
}
