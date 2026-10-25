// Task A.2, ADR-0122: the help assistant of the admin API on a fake model, against Postgres in a
// container — who may ask, what reaches the model, the stream of the answer with checked links and
// screens, limits, failures of the provider, and a log without the text. Scenarios A-2, A-5, A-6,
// A-7 (API part).
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { SURFACES } from "../../app.ts";
import type { ErrorReporter } from "../../errors.ts";
import type { AssistantProvider, ProviderEvent } from "./index.ts";
import { ProviderError } from "./index.ts";
import type { AnswerRequest } from "./provider.ts";

const ADMIN = SURFACES.admin.prefix;
const OUTLETS_ROUTE = "/projects/$projectId/outlets";
const USAGE = { input: 30, cacheRead: 24_000, cacheWrite: 0, output: 120 };
/** Personal data in a question (A-7): never in the log. */
const SECRET_QUESTION = "How do I add jan.kowalski@example.test, phone +48 600 100 200?";

/** A model that answers what the test says and keeps what it was asked. */
class FakeModel implements AssistantProvider {
  readonly model = "claude-fake";
  requests: AnswerRequest[] = [];
  hang = false;
  aborted = false;
  script: (request: AnswerRequest) => (ProviderEvent | Error)[] = () => [
    { type: "text", text: "Answer." },
    { type: "end", end: "complete", usage: USAGE },
  ];

  async *answer(request: AnswerRequest): AsyncIterable<ProviderEvent> {
    this.requests.push(request);
    for (const event of this.script(request)) {
      if (event instanceof Error) throw event;
      yield event;
    }
    if (this.hang) {
      // A slow answer: it ends only when the request to the model is aborted.
      await new Promise((resolve) => request.signal.addEventListener("abort", resolve));
      this.aborted = true;
    }
  }
}

const reported: { err: unknown; job: string }[] = [];
const errors: ErrorReporter = {
  captureRequestError: () => {},
  captureJobError: (err, tags) => reported.push({ err, job: tags.job }),
  close: async () => {},
};

const model = new FakeModel();
let h: Harness;
let off: Harness;
const tokens = { platform: "", admin: "", observer: "", supervisor: "" };

async function signIn(on: Harness, email: string): Promise<string> {
  const res = await on.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().access_token;
}

const LOGIN = { perEmail: 1000, perIp: 1000, windowSeconds: 60 };

beforeAll(async () => {
  h = await harness(LOGIN, {
    assistant: model,
    assistantLimits: { userDaily: 3, clientMonthly: 5 },
    assistantIdleMs: 300,
    errors,
  });
  off = await harness(LOGIN);
});

afterAll(async () => {
  await Promise.all([h?.close(), off?.close()]);
});

beforeEach(async () => {
  // A new month: the limits of the last test are gone; the tokens are signed in again on it.
  h.advance(32 * 86_400);
  model.requests = [];
  model.script = new FakeModel().script;
  model.hang = false;
  model.aborted = false;
  reported.length = 0;
  tokens.platform = await signIn(h, USERS.platformAdmin.email);
  tokens.admin = await signIn(h, USERS.projectAdmin.email);
  tokens.observer = await signIn(h, USERS.observer.email);
  tokens.supervisor = await signIn(h, USERS.supervisor.email);
});

function status(token: string, query = "", lang = "en", on = h) {
  return on.app.inject({
    method: "GET",
    url: `${ADMIN}/assistant${query}`,
    headers: { authorization: `Bearer ${token}`, "accept-language": lang },
  });
}

function ask(token: string, payload: Record<string, unknown>, lang = "en", on = h) {
  return on.app.inject({
    method: "POST",
    url: `${ADMIN}/assistant/answer`,
    headers: { authorization: `Bearer ${token}`, "accept-language": lang },
    payload: { project_id: IDS.project, route: OUTLETS_ROUTE, ...payload },
  });
}

/** The events of a stream of Server-Sent Events. */
function events(body: string): Record<string, unknown>[] {
  return body
    .split("\n\n")
    .filter((chunk) => chunk !== "")
    .map((chunk) => {
      expect(chunk.startsWith("data: ")).toBe(true);
      return JSON.parse(chunk.slice("data: ".length));
    });
}

const text = (body: string) =>
  events(body)
    .filter((e) => e.type === "delta")
    .map((e) => e.text)
    .join("");

describe("GET /assistant", () => {
  test("A-6: no key of the provider — off, no suggestions", async () => {
    const token = await signIn(off, USERS.projectAdmin.email);
    const res = await status(token, `?project_id=${IDS.project}&route=${OUTLETS_ROUTE}`, "en", off);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ enabled: false, suggestions: [] });
  });

  test("on: the headings of the article of the screen, in the language of the interface", async () => {
    const res = await status(
      tokens.admin,
      `?project_id=${IDS.project}&route=${encodeURIComponent(OUTLETS_ROUTE)}`,
      "ru",
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      enabled: true,
      suggestions: [
        "Загрузить точки из файла",
        "Добавить точку вручную",
        "Назначить полевых сотрудников",
      ],
    });
  });

  test("a screen of another role or without an article: no suggestions", async () => {
    const res = await status(tokens.observer, `?project_id=${IDS.project}&route=${OUTLETS_ROUTE}`);
    expect(res.json()).toEqual({ enabled: true, suggestions: [] });
    const none = await status(tokens.admin, "?route=/nowhere");
    expect(none.json()).toEqual({ enabled: true, suggestions: [] });
    const outside = await status(tokens.admin);
    expect(outside.json()).toEqual({ enabled: true, suggestions: [] });
  });

  test("a project the user does not see: 404; signed out: 401", async () => {
    const res = await status(tokens.admin, `?project_id=${IDS.otherProject}`);
    expect(res.statusCode).toBe(404);
    expect((await h.app.inject({ method: "GET", url: `${ADMIN}/assistant` })).statusCode).toBe(401);
  });
});

describe("POST /assistant/answer", () => {
  test("the answer streams; the model gets the prefix of the language, the roles and the screen", async () => {
    model.script = () => [
      { type: "text", text: "Open " },
      { type: "text", text: "[Outlets](help:project-" },
      { type: "text", text: "admin/outlets) and choose **Import**." },
      { type: "end", end: "complete", usage: USAGE },
    ];
    const res = await ask(tokens.admin, { question: "  How do I import outlets?  " }, "ru");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["content-type"]).toBe("text/event-stream; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("no-cache");
    expect(res.headers["x-accel-buffering"]).toBe("no");
    expect(events(res.body)).toEqual([
      { type: "delta", text: "Open " },
      { type: "delta", text: "[Outlets](help:project-admin/outlets) and choose **Import**." },
      {
        type: "done",
        articles: [{ id: "project-admin/outlets", title: "Точки" }],
        screens: [{ path: `/projects/${IDS.project}/outlets`, title: "Точки" }],
        truncated: false,
      },
    ]);
    const [sent] = model.requests;
    expect(sent?.prefix).toContain("Write in Russian");
    expect(sent?.prefix).toContain('<article id="project-admin/outlets" title="Точки"');
    expect(sent?.context).toBe(
      [
        "The roles of the user here: project_admin.",
        `The current screen: ${OUTLETS_ROUTE}, described in the article "Точки" (project-admin/outlets).`,
      ].join("\n"),
    );
    expect(sent?.turns).toEqual([{ role: "user", text: "How do I import outlets?" }]);
  });

  test("the prefix is the same for every user and request of a language (the cache)", async () => {
    await ask(tokens.admin, { question: "a?" });
    await ask(tokens.observer, { question: "b?", project_id: undefined, route: "/x" });
    const [a, b] = model.requests;
    expect(a?.prefix).toBe(b?.prefix);
    expect(b?.context).toBe(
      "The roles of the user here: observer.\nThe current screen is not known.",
    );
  });

  test("the conversation goes to the model before the question (A-3)", async () => {
    const history = [
      { role: "user", text: "How do I import outlets?" },
      { role: "assistant", text: "Choose Import." },
    ];
    const res = await ask(tokens.admin, { question: "And if the file has errors?", history });
    expect(res.statusCode, res.body).toBe(200);
    expect(model.requests[0]?.turns).toEqual([
      ...history,
      { role: "user", text: "And if the file has errors?" },
    ]);
  });

  test.each([
    ["not alternating", [{ role: "assistant", text: "x" }]],
    ["without the answer", [{ role: "user", text: "x" }]],
    [
      "too long",
      Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: "x" })),
    ],
    [
      "longer than 16000 characters together",
      [
        { role: "user", text: "x".repeat(1_000) },
        { role: "assistant", text: "x".repeat(15_001) },
      ],
    ],
  ])("history %s: 400", async (_, history) => {
    const res = await ask(tokens.admin, { question: "q?", history });
    expect(res.statusCode).toBe(400);
    expect(model.requests).toEqual([]);
  });

  test.each([
    ["empty", "   "],
    ["too long", "x".repeat(1001)],
  ])("a question %s: 400", async (_, question) => {
    expect((await ask(tokens.admin, { question })).statusCode).toBe(400);
  });

  test("A-2, A-4: made-up links, other sites and articles of another role leave only their text", async () => {
    model.script = () => [
      {
        type: "text",
        text: "See [Builder](help:project-admin/visit-builder), [1C](https://1c.example/), [here](/projects/x/builder), <https://1c.example/>, [x][r] and [Reports](help:observer/reports).\n\n[r]: https://1c.example/",
      },
      { type: "end", end: "complete", usage: USAGE },
    ];
    const res = await ask(tokens.observer, { question: "How do I change the template?" });
    // Any other Markdown that could link (an autolink, a reference) goes out escaped: text.
    expect(text(res.body)).toBe(
      "See Builder, 1C, here, \\<https://1c.example/>, \\[x\\]\\[r\\] and [Reports](help:observer/reports).\n\n\\[r\\]: https://1c.example/",
    );
    expect(events(res.body).at(-1)).toEqual({
      type: "done",
      articles: [{ id: "observer/reports", title: "Reports" }],
      screens: [{ path: `/projects/${IDS.project}/reports`, title: "Reports" }],
      truncated: false,
    });
  });

  test("a screen needs every parameter of its route: outside a project, no button", async () => {
    model.script = () => [
      {
        type: "text",
        text: "[Template](help:supervisor/visit-template) [Visits](help:supervisor/visits)",
      },
      { type: "end", end: "complete", usage: USAGE },
    ];
    const outside = await ask(tokens.supervisor, { question: "q?", project_id: undefined });
    // No project: `$projectId` is not known, so no screen of a project is a button.
    expect(events(outside.body).at(-1)).toMatchObject({ screens: [] });
    const inside = await ask(tokens.supervisor, { question: "q?" });
    expect(events(inside.body).at(-1)).toMatchObject({
      screens: [
        { path: `/projects/${IDS.project}/template`, title: "The visit template" },
        { path: `/projects/${IDS.project}/visits`, title: "Visits of your team" },
      ],
    });
  });

  test("Platform admin outside a project: platform articles and screens", async () => {
    model.script = () => [
      { type: "text", text: "[Access log](help:platform-admin/access-log)" },
      { type: "end", end: "complete", usage: USAGE },
    ];
    const res = await ask(tokens.platform, {
      question: "q?",
      project_id: undefined,
      route: "/access-log",
    });
    expect(events(res.body).at(-1)).toMatchObject({
      articles: [{ id: "platform-admin/access-log" }],
      screens: [{ path: "/access-log" }],
    });
    expect(model.requests[0]?.context).toContain("The roles of the user here: platform_admin.");
  });

  test("the answer reached its limit: the text stays, done is truncated", async () => {
    model.script = () => [
      { type: "text", text: "Long [part" },
      { type: "end", end: "truncated", usage: USAGE },
    ];
    const res = await ask(tokens.admin, { question: "q?" });
    expect(events(res.body)).toEqual([
      { type: "delta", text: "Long " },
      { type: "delta", text: "\\[part" },
      { type: "done", articles: [], screens: [], truncated: true },
    ]);
  });

  test("the provider declined: the text so far, then error refused", async () => {
    model.script = () => [
      { type: "text", text: "Hm" },
      { type: "end", end: "refused", usage: USAGE },
    ];
    const res = await ask(tokens.admin, { question: "q?" });
    expect(events(res.body)).toEqual([
      { type: "delta", text: "Hm" },
      { type: "error", code: "refused" },
    ]);
  });

  test("A-6: the provider is down — error unavailable, only logged", async () => {
    model.script = () => [
      { type: "text", text: "Par" },
      new ProviderError("unavailable", "assistant provider failed (529)"),
    ];
    const res = await ask(tokens.admin, { question: "q?" });
    expect(res.statusCode).toBe(200);
    expect(events(res.body)).toEqual([
      { type: "delta", text: "Par" },
      { type: "error", code: "unavailable" },
    ]);
    expect(reported).toEqual([]);
  });

  test("the key is refused: error unavailable and an alert in Sentry, without the question", async () => {
    model.script = () => [new ProviderError("key", "assistant provider refused the API key (401)")];
    const res = await ask(tokens.admin, { question: SECRET_QUESTION });
    expect(events(res.body)).toEqual([{ type: "error", code: "unavailable" }]);
    expect(reported.map((r) => r.job)).toEqual(["assistant.answer"]);
    expect(String(reported[0]?.err)).not.toContain("kowalski");
  });

  test("the provider goes silent mid-answer: the request stops, error unavailable, only logged", async () => {
    model.script = () => [{ type: "text", text: "Par" }];
    model.hang = true;
    const before = h.sink.raw.length;
    const res = await ask(tokens.admin, { question: "q?" });
    expect(events(res.body)).toEqual([
      { type: "delta", text: "Par" },
      { type: "error", code: "unavailable" },
    ]);
    expect(model.aborted).toBe(true);
    expect(reported).toEqual([]);
    expect(h.sink.lines.slice(before).find((l) => l.event === "assistant.answered")).toMatchObject({
      outcome: "unavailable",
    });
  });

  test("a bug of ours: error unavailable and an alert", async () => {
    model.script = () => [new TypeError("bug")];
    const res = await ask(tokens.admin, { question: "q?" });
    expect(events(res.body)).toEqual([{ type: "error", code: "unavailable" }]);
    expect(reported).toHaveLength(1);
  });

  test("the stream ends without its end: error unavailable", async () => {
    model.script = () => [{ type: "text", text: "a" }];
    const res = await ask(tokens.admin, { question: "q?" });
    expect(events(res.body).at(-1)).toEqual({ type: "error", code: "unavailable" });
  });

  test("A-6: no key of the provider — 404", async () => {
    const token = await signIn(off, USERS.projectAdmin.email);
    expect((await ask(token, { question: "q?" }, "en", off)).statusCode).toBe(404);
  });

  test("a project the user does not see: 404, nothing asked", async () => {
    const res = await ask(tokens.admin, { question: "q?", project_id: IDS.otherProject });
    expect(res.statusCode).toBe(404);
    expect(model.requests).toEqual([]);
  });

  test("A-7: the log has numbers and ids, never the question or the answer", async () => {
    model.script = () => [
      { type: "text", text: "Write to jan.kowalski@example.test via [FAQ](help:faq)" },
      { type: "end", end: "complete", usage: USAGE },
    ];
    const before = h.sink.raw.length;
    const res = await ask(tokens.admin, { question: SECRET_QUESTION });
    expect(res.statusCode).toBe(200);
    const lines = h.sink.raw.slice(before);
    expect(lines.join("\n")).not.toContain("kowalski");
    expect(lines.join("\n")).not.toContain("600 100");
    const line = h.sink.lines.slice(before).find((l) => l.event === "assistant.answered");
    expect(line).toMatchObject({
      user_id: USERS.projectAdmin.id,
      tenant_id: IDS.tenant,
      locale: "en",
      model: "claude-fake",
      outcome: "complete",
      input_tokens: 30,
      cache_read_tokens: 24_000,
      cache_write_tokens: 0,
      output_tokens: 120,
      articles: ["faq"],
    });
    expect(typeof line?.duration_ms).toBe("number");
  });
});

describe("the client goes away", () => {
  test("closing the stream aborts the request to the model; the log says aborted", async () => {
    model.hang = true;
    model.script = () => [{ type: "text", text: "Begin" }];
    const address = await h.app.listen({ host: "127.0.0.1", port: 0 });
    const before = h.sink.raw.length;
    const controller = new AbortController();
    const res = await fetch(`${address}${ADMIN}/assistant/answer`, {
      method: "POST",
      headers: { authorization: `Bearer ${tokens.admin}`, "content-type": "application/json" },
      body: JSON.stringify({ question: "q?" }),
      signal: controller.signal,
    });
    const reader = res.body?.getReader();
    const first = await reader?.read();
    expect(new TextDecoder().decode(first?.value)).toContain("Begin");
    controller.abort();
    await expect.poll(() => model.aborted).toBe(true);
    await expect
      .poll(() => h.sink.lines.slice(before).find((l) => l.event === "assistant.answered"))
      .toMatchObject({ outcome: "aborted" });
  });
});

describe("limits (A-5)", () => {
  test("the user: 429 after the questions of the day, the model is not asked; next day again", async () => {
    for (let i = 0; i < 3; i++)
      expect((await ask(tokens.admin, { question: "q?" })).statusCode).toBe(200);
    const res = await ask(tokens.admin, { question: "q?" }, "ru");
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({
      statusCode: 429,
      error: "Too Many Requests",
      message: "Лимит вопросов на сегодня исчерпан. Ответ можно найти в Справке",
      code: "assistant_limit",
      scope: "user",
    });
    expect(model.requests).toHaveLength(3);
    h.advance(86_400);
    const token = await signIn(h, USERS.projectAdmin.email);
    expect((await ask(token, { question: "q?" })).statusCode).toBe(200);
  });

  test("the client: 429 after the questions of the month over its users", async () => {
    for (const token of [
      tokens.admin,
      tokens.admin,
      tokens.admin,
      tokens.observer,
      tokens.observer,
    ])
      expect((await ask(token, { question: "q?" })).statusCode).toBe(200);
    const res = await ask(tokens.supervisor, { question: "q?" });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ code: "assistant_limit", scope: "client" });
  });

  test("Platform admin outside a project: only the limit of the user", async () => {
    for (let i = 0; i < 3; i++)
      expect(
        (await ask(tokens.platform, { question: "q?", project_id: undefined })).statusCode,
      ).toBe(200);
    // The client still has its questions: the Platform admin outside a project counted for none.
    for (let i = 0; i < 3; i++)
      expect((await ask(tokens.admin, { question: "q?" })).statusCode).toBe(200);
  });
});

describe("POST /assistant/feedback", () => {
  test("the rating and the articles go to the log: 204", async () => {
    const before = h.sink.raw.length;
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/assistant/feedback`,
      headers: { authorization: `Bearer ${tokens.observer}` },
      payload: { rating: "down", articles: ["observer/reports"] },
    });
    expect(res.statusCode, res.body).toBe(204);
    expect(h.sink.lines.slice(before).find((l) => l.event === "assistant.feedback")).toMatchObject({
      user_id: USERS.observer.id,
      rating: "down",
      articles: ["observer/reports"],
    });
  });

  test("off: 404; a wrong rating: 400", async () => {
    const token = await signIn(off, USERS.observer.email);
    const offRes = await off.app.inject({
      method: "POST",
      url: `${ADMIN}/assistant/feedback`,
      headers: { authorization: `Bearer ${token}` },
      payload: { rating: "up", articles: [] },
    });
    expect(offRes.statusCode).toBe(404);
    const bad = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/assistant/feedback`,
      headers: { authorization: `Bearer ${tokens.observer}` },
      payload: { rating: "meh", articles: [] },
    });
    expect(bad.statusCode).toBe(400);
    // Only ids of articles reach the log (A-7), never free text.
    const text = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/assistant/feedback`,
      headers: { authorization: `Bearer ${tokens.observer}` },
      payload: { rating: "up", articles: ["jan.kowalski@example.test"] },
    });
    expect(text.statusCode).toBe(400);
  });
});
