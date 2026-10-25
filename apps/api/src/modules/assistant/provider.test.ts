// ADR-0122 п. 2, 3, 11: the request to Claude and its answer, against a local server that speaks the
// Messages API (no network, no key).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  type AnswerRequest,
  claudeProvider,
  MAX_ANSWER_TOKENS,
  ProviderError,
  type ProviderEvent,
  providerError,
} from "./provider.ts";

type Handler = (req: IncomingMessage, body: string, res: ServerResponse) => void;

let server: Server;
let baseURL = "";
let handler: Handler = () => {};
let requests: { headers: IncomingMessage["headers"]; body: Record<string, unknown> }[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      requests.push({ headers: req.headers, body: JSON.parse(body || "{}") });
      handler(req, body, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  requests = [];
});

/** An answer of the Messages API as a stream: these pieces of text, then this stop reason. */
function streams(texts: string[], stopReason = "end_turn"): Handler {
  return (_req, _body, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type: string, data: object) =>
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send("message_start", {
      message: {
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: "claude-test",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: 12,
          output_tokens: 1,
          cache_read_input_tokens: 20_000,
          cache_creation_input_tokens: 0,
        },
      },
    });
    send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    for (const text of texts)
      send("content_block_delta", { index: 0, delta: { type: "text_delta", text } });
    send("content_block_stop", { index: 0 });
    send("message_delta", {
      delta: { stop_reason: stopReason, stop_sequence: null },
      usage: { output_tokens: 42 },
    });
    send("message_stop", {});
    res.end();
  };
}

function fails(status: number): Handler {
  return (_req, _body, res) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ type: "error", error: { type: "some_error", message: "no" } }));
  };
}

const request = (signal = new AbortController().signal): AnswerRequest => ({
  prefix: "PREFIX",
  context: "CONTEXT",
  turns: [
    { role: "user", text: "first?" },
    { role: "assistant", text: "first." },
    { role: "user", text: "second?" },
  ],
  signal,
});

const provider = () =>
  claudeProvider({ apiKey: "test-key", model: "claude-test", baseURL, maxRetries: 0 });

async function collect(events: AsyncIterable<ProviderEvent>): Promise<ProviderEvent[]> {
  const out: ProviderEvent[] = [];
  for await (const e of events) out.push(e);
  return out;
}

describe("claudeProvider", () => {
  test("the request: model, effort, the cached prefix, the context after it, the turns", async () => {
    handler = streams(["Hello"]);
    await collect(provider().answer(request()));
    const [sent] = requests;
    expect(sent?.headers.authorization).toBe("Bearer test-key");
    expect(sent?.body).toMatchObject({
      model: "claude-test",
      max_tokens: MAX_ANSWER_TOKENS,
      stream: true,
      output_config: { effort: "low" },
      system: [
        { type: "text", text: "PREFIX", cache_control: { type: "ephemeral", ttl: "1h" } },
        { type: "text", text: "CONTEXT" },
      ],
      messages: [
        { role: "user", content: "first?" },
        { role: "assistant", content: "first." },
        { role: "user", content: "second?" },
      ],
    });
    expect(sent?.body).not.toHaveProperty("thinking");
  });

  test("the text as it comes, then the end with the tokens", async () => {
    handler = streams(["Hel", "lo"]);
    expect(await collect(provider().answer(request()))).toEqual([
      { type: "text", text: "Hel" },
      { type: "text", text: "lo" },
      {
        type: "end",
        end: "complete",
        usage: { input: 12, cacheRead: 20_000, cacheWrite: 0, output: 42 },
      },
    ]);
  });

  test.each([
    ["max_tokens", "truncated"],
    ["refusal", "refused"],
  ])("stop reason %s: %s", async (stopReason, end) => {
    handler = streams(["Part"], stopReason);
    const events = await collect(provider().answer(request()));
    expect(events.at(-1)).toMatchObject({ type: "end", end });
  });

  test.each([
    [401, "key"],
    [403, "key"],
    [429, "unavailable"],
    [500, "unavailable"],
    [529, "unavailable"],
  ])("HTTP %i: a provider error «%s», without the request", async (status, kind) => {
    handler = fails(status);
    const err = await collect(provider().answer(request())).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err).toMatchObject({ kind });
    expect(String((err as Error).message)).not.toContain("test-key");
    expect(String((err as Error).message)).not.toContain("second?");
  });

  test("no connection: unavailable", async () => {
    const down = claudeProvider({
      apiKey: "k",
      model: "m",
      baseURL: "http://127.0.0.1:1",
      maxRetries: 0,
    });
    await expect(collect(down.answer(request()))).rejects.toMatchObject({ kind: "unavailable" });
  });

  test("aborted by the client: the abort, not a provider error", async () => {
    handler = () => {};
    const controller = new AbortController();
    const pending = collect(provider().answer(request(controller.signal)));
    controller.abort();
    const err = await pending.catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(ProviderError);
  });

  test("other errors pass as they are", () => {
    const err = new Error("bug");
    expect(providerError(err)).toBe(err);
  });
});
