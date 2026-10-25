// The conversation of the assistant panel (#144, task A.3, ADR-0122): the events of the stream, the
// history sent with a question, limits and failures, «Stop», «New conversation» and the rating.
import { describe, expect, test } from "vitest";
import { FakeServer, fakeApi, json } from "@/testing/fake-api";
import {
  type AssistantEvent,
  Conversation,
  type Exchange,
  helpLinkId,
  historyOf,
  MAX_HISTORY_CHARS,
  readEvents,
} from "./assistant";

const API = "/api/admin/v1/assistant";

const sse = (...events: AssistantEvent[]) =>
  events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
const stream = (body: BodyInit) =>
  new Response(body, { headers: { "content-type": "text/event-stream" } });
const done = (over: Partial<Extract<AssistantEvent, { type: "done" }>> = {}): AssistantEvent => ({
  type: "done",
  articles: [],
  screens: [],
  truncated: false,
  ...over,
});

function chunks(...parts: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part));
      controller.close();
    },
  });
}

async function all(body: ReadableStream<Uint8Array>) {
  const events: AssistantEvent[] = [];
  for await (const event of readEvents(body)) events.push(event);
  return events;
}

async function conversation(server: FakeServer) {
  const api = fakeApi(server);
  return new Conversation(api.client);
}

const exchange = (question: string, answer: string, over: Partial<Exchange> = {}): Exchange => ({
  id: 1,
  question,
  answer,
  status: "done",
  articles: [],
  screens: [],
  truncated: false,
  ...over,
});

describe("readEvents", () => {
  test("events split across chunks, CRLF and comments", async () => {
    const events = await all(
      chunks(
        'data: {"type":"delta",',
        '"text":"Hel"}\n\n: ping\n\ndata: {"type":"delta","text":"lo"}\r\n\r\n',
        'data: {"type":"done","articles":[],"screens":[],"truncated":false}',
      ),
    );
    expect(events).toEqual([{ type: "delta", text: "Hel" }, { type: "delta", text: "lo" }, done()]);
  });
});

describe("helpLinkId", () => {
  test.each([
    ["help:project-admin/outlets", "project-admin/outlets"],
    ["help:faq", "faq"],
    ["https://example.com", undefined],
    ["help:", undefined],
    ["help:../x", undefined],
    ["javascript:alert(1)", undefined],
    [undefined, undefined],
  ])("%s → %s", (href, id) => {
    expect(helpLinkId(href)).toBe(id);
  });
});

describe("historyOf", () => {
  test("answered questions, oldest first; failed and empty answers left out", () => {
    expect(
      historyOf([
        exchange("one", "first"),
        exchange("two", "", { status: "failed", problem: "unavailable" }),
        exchange("three", "partial", { status: "failed", problem: "stopped" }),
        exchange("four", "fourth"),
      ]),
    ).toEqual([
      { role: "user", text: "one" },
      { role: "assistant", text: "first" },
      { role: "user", text: "four" },
      { role: "assistant", text: "fourth" },
    ]);
  });

  test("at most 10 turns and 16000 characters: the oldest go first", () => {
    const many = Array.from({ length: 7 }, (_, i) => exchange(`q${i}`, `a${i}`));
    expect(historyOf(many).map((t) => t.text)).toEqual([
      "q2",
      "a2",
      "q3",
      "a3",
      "q4",
      "a4",
      "q5",
      "a5",
      "q6",
      "a6",
    ]);
    const long = "x".repeat(MAX_HISTORY_CHARS / 2);
    expect(historyOf([exchange("old", long), exchange("new", long)]).map((t) => t.text)).toEqual([
      "new",
      long,
    ]);
  });
});

describe("Conversation", () => {
  test("the answer streams in; the question goes with the screen and the history", async () => {
    const server = new FakeServer().on(`POST ${API}/answer`, () =>
      stream(
        sse(
          { type: "delta", text: "Open [Outlets](help:project-admin/outlets)" },
          { type: "delta", text: " and import." },
          done({
            articles: [{ id: "project-admin/outlets", title: "Outlets" }],
            screens: [{ path: "/projects/p1/outlets", title: "Outlets" }],
          }),
        ),
      ),
    );
    const c = await conversation(server);
    const seen: string[] = [];
    c.subscribe(() => seen.push(c.get().at(-1)?.answer ?? ""));
    await c.ask("  How to import outlets?  ", {
      projectId: "p1",
      route: "/projects/$projectId/outlets",
    });
    expect(seen).toContain("Open [Outlets](help:project-admin/outlets)");
    expect(c.get()).toEqual([
      expect.objectContaining({
        question: "How to import outlets?",
        answer: "Open [Outlets](help:project-admin/outlets) and import.",
        status: "done",
        articles: [{ id: "project-admin/outlets", title: "Outlets" }],
        screens: [{ path: "/projects/p1/outlets", title: "Outlets" }],
      }),
    ]);
    expect(c.busy).toBe(false);
    expect(await server.requests[0]?.json()).toEqual({
      question: "How to import outlets?",
      history: [],
      project_id: "p1",
      route: "/projects/$projectId/outlets",
    });

    await c.ask("And with errors?", {});
    expect(await server.requests[1]?.json()).toEqual({
      question: "And with errors?",
      history: [
        { role: "user", text: "How to import outlets?" },
        { role: "assistant", text: "Open [Outlets](help:project-admin/outlets) and import." },
      ],
    });
  });

  test.each([
    ["user", "limit_user"],
    ["client", "limit_client"],
  ] as const)("429 of the %s limit", async (scope, problem) => {
    const server = new FakeServer().on(`POST ${API}/answer`, () =>
      json(429, {
        statusCode: 429,
        error: "Too Many Requests",
        message: "limit",
        code: "assistant_limit",
        scope,
      }),
    );
    const c = await conversation(server);
    await c.ask("Q", {});
    expect(c.get()[0]).toMatchObject({ status: "failed", problem });
  });

  test.each([
    ["a refusal of the API", () => json(500, { message: "boom" })],
    ["the assistant off", () => json(404, { message: "Not found" })],
    [
      "an error event after some text",
      () => stream(sse({ type: "delta", text: "Part" }, { type: "error", code: "refused" })),
    ],
    ["a stream cut before done", () => stream(sse({ type: "delta", text: "Part" }))],
    [
      "the network",
      () => {
        throw new TypeError("Failed to fetch");
      },
    ],
  ])("%s: unavailable, the text so far stays", async (_, handler) => {
    const c = await conversation(new FakeServer().on(`POST ${API}/answer`, handler));
    await c.ask("Q", {});
    expect(c.get()[0]).toMatchObject({ status: "failed", problem: "unavailable" });
  });

  test("an answer that reached its limit is truncated", async () => {
    const server = new FakeServer().on(`POST ${API}/answer`, () =>
      stream(sse({ type: "delta", text: "Long" }, done({ truncated: true }))),
    );
    const c = await conversation(server);
    await c.ask("Q", {});
    expect(c.get()[0]).toMatchObject({ status: "done", truncated: true });
  });

  /** An answer that never ends, until the request is aborted. */
  const endless = (request: Request) =>
    stream(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(sse({ type: "delta", text: "Writing" })));
          request.signal.addEventListener("abort", () =>
            controller.error(new DOMException("aborted", "AbortError")),
          );
        },
      }),
    );

  test("«Stop» ends the answer; one question at a time", async () => {
    const c = await conversation(new FakeServer().on(`POST ${API}/answer`, endless));
    const asked = c.ask("Q", {});
    await expect.poll(() => c.get()[0]?.answer).toBe("Writing");
    expect(c.busy).toBe(true);
    await c.ask("Another", {});
    expect(c.get()).toHaveLength(1);
    c.stop();
    await asked;
    expect(c.get()[0]).toMatchObject({ status: "failed", problem: "stopped", answer: "Writing" });
    expect(historyOf(c.get())).toEqual([]);
  });

  test("«New conversation» forgets the questions and stops the answer", async () => {
    const c = await conversation(new FakeServer().on(`POST ${API}/answer`, endless));
    const asked = c.ask("Q", {});
    await expect.poll(() => c.get()[0]?.answer).toBe("Writing");
    c.reset();
    await asked;
    expect(c.get()).toEqual([]);
    expect(c.busy).toBe(false);
  });

  test("an empty question is not sent", async () => {
    const server = new FakeServer();
    const c = await conversation(server);
    await c.ask("   ", {});
    expect(server.calls()).toEqual([]);
  });

  test("a rating once, with the articles of the answer only", async () => {
    const server = new FakeServer()
      .on(`POST ${API}/answer`, () =>
        stream(sse(done({ articles: [{ id: "faq", title: "FAQ" }] }))),
      )
      .on(`POST ${API}/feedback`, () => new Response(null, { status: 204 }));
    const c = await conversation(server);
    await c.ask("Q", {});
    // An answer with no text is not in the history, but is rated like any other.
    const id = c.get()[0]?.id ?? 0;
    await c.rate(id, "down");
    await c.rate(id, "up");
    expect(c.get()[0]?.rating).toBe("down");
    const feedback = server.requests.filter((r) => r.url.endsWith("/feedback"));
    expect(feedback).toHaveLength(1);
    expect(await feedback[0]?.json()).toEqual({ rating: "down", articles: ["faq"] });
  });

  test("a rating sends at most 10 articles, as the API takes", async () => {
    const articles = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, title: `A${i}` }));
    const server = new FakeServer()
      .on(`POST ${API}/answer`, () => stream(sse(done({ articles }))))
      .on(`POST ${API}/feedback`, () => new Response(null, { status: 204 }));
    const c = await conversation(server);
    await c.ask("Q", {});
    await c.rate(c.get()[0]?.id ?? 0, "up");
    const body = await server.requests.find((r) => r.url.endsWith("/feedback"))?.json();
    expect(body.articles).toHaveLength(10);
  });

  test("a failed rating is kept on the screen; an answer still coming is not rated", async () => {
    const server = new FakeServer().on(`POST ${API}/answer`, () => stream(sse(done())));
    server.on(`POST ${API}/feedback`, () => {
      throw new TypeError("Failed to fetch");
    });
    const c = await conversation(server);
    await c.ask("Q", {});
    await c.rate(c.get()[0]?.id ?? 0, "up");
    expect(c.get()[0]?.rating).toBe("up");
    await c.rate(999, "up");
  });
});
