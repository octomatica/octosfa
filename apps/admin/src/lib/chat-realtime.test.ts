// The messenger WebSocket client (task M.8, ADR-0103 п. 2, 8–10, ADR-0108 п. 2): auth first, events
// to the screens, keeping the token, reconnecting on 4401 and 1012 and after a failure, not on 4403.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  BACKOFF_MS,
  ChatRealtime,
  CLOSE,
  PING_MS,
  PONG_TIMEOUT_MS,
  parseFrame,
  type RealtimeEvent,
  realtimeUrl,
  type SocketLike,
} from "./chat-realtime";

const PROJECT = "0a000000-0000-4000-8000-000000000002";
const USER = "0c000000-0000-4000-8000-000000000001";
const CHAT = "0f000000-0000-4000-8000-000000000001";
const MESSAGE = "0f100000-0000-4000-8000-000000000001";

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  readonly sent: Record<string, unknown>[] = [];
  closedWith: number | undefined;

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code = 1005) {
    this.closedWith = code;
    this.onclose?.({ code });
  }
  /** The server: a frame or a close. */
  frame(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) });
  }
  serverClose(code: number) {
    this.onclose?.({ code });
  }
}

function setup(tokens: (renew: boolean) => string | undefined = (r) => (r ? "renewed" : "t1")) {
  const sockets: FakeSocket[] = [];
  const events: RealtimeEvent[] = [];
  const asked: boolean[] = [];
  let ready = 0;
  let refused = 0;
  const client = new ChatRealtime({
    url: "wss://api.example.test/api/admin/v1/realtime",
    projectId: PROJECT,
    token: async (renew) => {
      asked.push(renew);
      return tokens(renew);
    },
    onReady: () => {
      ready += 1;
    },
    onEvent: (e) => events.push(e),
    onRefused: () => {
      refused += 1;
    },
    createSocket: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
  });
  return {
    client,
    sockets,
    events,
    asked,
    ready: () => ready,
    refused: () => refused,
    last: () => sockets.at(-1) as FakeSocket,
  };
}

const READY = (inMs = 900_000) => ({
  type: "ready",
  user_id: USER,
  expires_at: new Date(Date.now() + inMs).toISOString(),
});

/** Lets the awaited token and the socket of `start` happen. */
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-24T09:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("address and frames", () => {
  test("ws of the API origin, or of the page when the API is on it", () => {
    expect(realtimeUrl("https://api.example.test", "https://admin.example.test")).toBe(
      "wss://api.example.test/api/admin/v1/realtime",
    );
    expect(realtimeUrl("", "http://localhost:4173")).toBe(
      "ws://localhost:4173/api/admin/v1/realtime",
    );
  });

  test("frames of the contract only; an unknown type or not JSON is skipped", () => {
    expect(parseFrame(JSON.stringify({ type: "chat.changed", chat_id: CHAT }))).toEqual({
      type: "chat.changed",
      chat_id: CHAT,
    });
    expect(parseFrame(JSON.stringify({ type: "typing", chat_id: CHAT }))).toBeUndefined();
    expect(parseFrame("{")).toBeUndefined();
    expect(parseFrame(new ArrayBuffer(2))).toBeUndefined();
  });
});

describe("connection", () => {
  test("auth is the first frame; ready reads what was missed; events go to the screens", async () => {
    const s = setup();
    s.client.start();
    await flush();
    s.last().onopen?.();
    expect(s.last().sent).toEqual([{ type: "auth", token: "t1", project_id: PROJECT }]);
    s.last().frame(READY());
    expect(s.ready()).toBe(1);
    const created = {
      type: "message.created",
      chat_id: CHAT,
      message_id: MESSAGE,
      seq: 3,
      author_id: USER,
    };
    s.last().frame(created);
    s.last().frame({ type: "pong" });
    expect(s.events).toEqual([created]);
    s.client.stop();
    expect(s.last().closedWith).toBe(1000);
  });

  test("ping every 25 s; no pong in 10 s — let go without waiting for close, connected again", async () => {
    const s = setup();
    s.client.start();
    await flush();
    // A half-open connection: the browser would report close only minutes later.
    const first = s.last();
    first.close = (code = 1005) => {
      first.closedWith = code;
    };
    s.last().onopen?.();
    s.last().frame(READY());
    await vi.advanceTimersByTimeAsync(PING_MS);
    expect(s.last().sent.at(-1)).toEqual({ type: "ping" });
    s.last().frame({ type: "pong" });
    await vi.advanceTimersByTimeAsync(PING_MS);
    expect(s.sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(PONG_TIMEOUT_MS);
    expect(s.sockets[0]?.closedWith).toBe(1005);
    await vi.advanceTimersByTimeAsync(BACKOFF_MS[0]);
    expect(s.sockets).toHaveLength(2);
    s.client.stop();
  });

  test("the token is renewed on the open connection a minute before it expires", async () => {
    const s = setup();
    s.client.start();
    await flush();
    s.last().onopen?.();
    s.last().frame(READY(80_000));
    await vi.advanceTimersByTimeAsync(19_999);
    expect(s.last().sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.last().sent.at(-1)).toEqual({ type: "auth", token: "renewed", project_id: PROJECT });
    expect(s.sockets).toHaveLength(1);
    // The answer to the renewal: nothing was missed, the histories are not read again.
    s.last().frame(READY());
    expect(s.ready()).toBe(1);
    s.client.stop();
  });

  test("4401: a new token, then connected again", async () => {
    const s = setup();
    s.client.start();
    await flush();
    s.last().serverClose(CLOSE.unauthorized);
    await vi.advanceTimersByTimeAsync(BACKOFF_MS[0]);
    expect(s.asked).toEqual([false, true]);
    s.last().onopen?.();
    expect(s.last().sent[0]).toMatchObject({ token: "renewed" });
    s.client.stop();
  });

  test("1012: connected again within the spread; ready reads again", async () => {
    const s = setup();
    s.client.start();
    await flush();
    s.last().onopen?.();
    s.last().frame(READY());
    s.last().serverClose(CLOSE.restart);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(s.sockets).toHaveLength(2);
    s.last().onopen?.();
    s.last().frame(READY());
    expect(s.ready()).toBe(2);
    s.client.stop();
  });

  test("failures back off 1 s, 2 s, 4 s; ready starts the count over", async () => {
    const s = setup();
    s.client.start();
    await flush();
    s.last().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(s.sockets).toHaveLength(2);
    s.last().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(s.sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(s.sockets).toHaveLength(3);
    s.last().onopen?.();
    s.last().frame(READY());
    s.last().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(s.sockets).toHaveLength(4);
    s.client.stop();
  });

  test.each([CLOSE.notAllowed, CLOSE.notFound])(
    "%i: no reconnect, the page is told",
    async (code) => {
      const s = setup();
      s.client.start();
      await flush();
      s.last().serverClose(code);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(s.sockets).toHaveLength(1);
      expect(s.refused()).toBe(1);
    },
  );

  test("signed out: no connection; the API out of reach: tried again later", async () => {
    const out = setup(() => undefined);
    out.client.start();
    await flush();
    expect(out.sockets).toHaveLength(0);

    let calls = 0;
    const s = setup(() => {
      calls += 1;
      if (calls === 1) throw new Error("offline");
      return "t1";
    });
    s.client.start();
    await flush();
    expect(s.sockets).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(BACKOFF_MS[0]);
    expect(s.sockets).toHaveLength(1);
    s.client.stop();
    s.client.stop();
  });
});
