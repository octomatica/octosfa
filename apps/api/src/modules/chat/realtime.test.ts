// The messenger WebSocket (task M.4, ADR-0100 п. 5, ADR-0103) against Postgres in a container:
// sign-in by the first frame and its refusals, delivery to the members of a chat and only to them,
// across two instances of the API (LISTEN/NOTIFY), a lost connection caught up over REST (C-5),
// the expiry of the token and the loss of the feed.
import { randomUUID } from "node:crypto";
import type { WebSocket } from "@fastify/websocket";
import { serverFrameSchema } from "@sfa/config";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase, withDatabase } from "../../../test/db.ts";
import { B, mobileToken, seedVisits } from "../../../test/visits-fixture.ts";
import { type App, SURFACES } from "../../app.ts";
import { CLOSE_CODES } from "./index.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;

/** S — supervisor over W and W3; S2 — supervisor over W2. */
const PEOPLE = {
  w3: { id: "0c000000-0000-4000-8000-0000000000d3", email: "rt-w3@example.test" },
  s2: { id: "0c000000-0000-4000-8000-0000000000d4", email: "rt-s2@example.test" },
  w2: { id: "0c000000-0000-4000-8000-0000000000d5", email: "rt-w2@example.test" },
};
const W = USERS.fieldWorker.id;
const S = USERS.supervisor.id;

async function seed(db: TestDatabase) {
  await seedVisits(db);
  for (const [key, u] of Object.entries(PEOPLE)) {
    await query(
      db.ownerUrl,
      `INSERT INTO "user" (id, email, name, password_hash)
       SELECT $1, $2, $3, password_hash FROM "user" WHERE id = $4`,
      [u.id, u.email, key, W],
    );
  }
  const members: [string, string, string | null][] = [
    [PEOPLE.s2.id, "supervisor", null],
    [PEOPLE.w2.id, "field_worker", PEOPLE.s2.id],
    [PEOPLE.w3.id, "field_worker", S],
  ];
  for (const [user, role, supervisor] of members) {
    await query(
      db.ownerUrl,
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role, supervisor_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [IDS.tenant, P, user, role, supervisor],
    );
  }
  await query(db.ownerUrl, "UPDATE project_membership SET supervisor_id = $1 WHERE user_id = $2", [
    S,
    W,
  ]);
}

const HEARTBEAT_MS = 100;
let h: Harness;
const t = {
  w: "",
  w2: "",
  w3: "",
  s: "",
  s2: "",
  workerB: "",
  pa: "",
  observer: "",
  platform: "",
};

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

const mobileTokens = () => [t.w, t.w2, t.w3, t.s, t.s2, t.workerB];
const surface = (token: string) => (mobileTokens().includes(token) ? MOBILE : ADMIN);

function call(
  token: string,
  method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH",
  path: string,
  payload?: object,
) {
  return h.app.inject({
    method,
    url: `${surface(token)}/projects/${P}${path}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload }),
  });
}

const setMessenger = (on: boolean) => call(t.pa, "PATCH", "/settings", { messenger_enabled: on });

interface Frame {
  type: string;
  [key: string]: unknown;
}

/** A WebSocket client: the frames it got and how it was closed. */
class Client {
  readonly frames: Frame[] = [];
  closed: { code: number; reason: string } | undefined;

  constructor(readonly ws: WebSocket) {
    ws.on("message", (data) => {
      const frame = JSON.parse(data.toString()) as Frame;
      // Every frame of the server is one of the contract.
      expect(serverFrameSchema.safeParse(frame).success).toBe(true);
      this.frames.push(frame);
    });
    ws.on("close", (code, reason) => {
      this.closed = { code, reason: reason.toString() };
    });
  }

  send(frame: unknown) {
    this.ws.send(typeof frame === "string" ? frame : JSON.stringify(frame));
  }

  auth(token: string, project = P) {
    this.send({ type: "auth", token, project_id: project });
  }

  events(type: string) {
    return this.frames.filter((f) => f.type === type);
  }

  async waitFor(match: (f: Frame) => boolean): Promise<Frame> {
    const found = await until(() => this.frames.find(match));
    if (!found) {
      throw new Error(
        `no frame; got ${JSON.stringify(this.frames)}, ${JSON.stringify(this.closed)}`,
      );
    }
    return found;
  }

  async waitClosed() {
    const closed = await until(() => this.closed);
    if (!closed) throw new Error("not closed");
    return closed;
  }

  close() {
    this.ws.close();
  }
}

async function until<T>(get: () => T | undefined, ms = 5_000): Promise<T | undefined> {
  const end = Date.now() + ms;
  for (;;) {
    const value = get();
    if (value !== undefined || Date.now() > end) return value;
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** Lets in-flight frames arrive before asserting that none came. */
const settle = () => new Promise((r) => setTimeout(r, 300));

const clients: Client[] = [];

async function open(app: App, prefix: string): Promise<Client> {
  const client = new Client(await app.injectWS(`${prefix}/realtime`));
  clients.push(client);
  return client;
}

/** Signed in and ready. */
async function connect(token: string, app: App = h.app): Promise<Client> {
  const client = await open(app, surface(token));
  client.auth(token);
  await client.waitFor((f) => f.type === "ready");
  return client;
}

const chats = async (token: string) => {
  const res = await call(token, "GET", "/chats");
  expect(res.statusCode).toBe(200);
  return res.json().chats as {
    id: string;
    kind: string;
    peer: { id: string } | null;
    supervisor: { id: string } | null;
    last_seq: number;
  }[];
};

const chatOf = async (token: string, kind: string, supervisor?: string) => {
  const c = (await chats(token)).find(
    (x) => x.kind === kind && (supervisor === undefined || x.supervisor?.id === supervisor),
  );
  if (!c) throw new Error(`no ${kind} chat`);
  return c;
};

const send = async (token: string, chatId: string, text: string) => {
  const id = randomUUID();
  const res = await call(token, "PUT", `/chats/${chatId}/messages/${id}`, { text });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; seq: number };
};

beforeAll(async () => {
  h = await harness(undefined, {
    seed,
    // No liveness pings in a run of a busy machine; the expiry is checked every 100 ms.
    realtime: { heartbeatMs: 3_600_000, expiryCheckMs: HEARTBEAT_MS, authTimeoutMs: 300 },
  });
  t.w = await mobileToken(h, USERS.fieldWorker.email);
  t.w2 = await mobileToken(h, PEOPLE.w2.email);
  t.w3 = await mobileToken(h, PEOPLE.w3.email);
  t.s = await mobileToken(h, USERS.supervisor.email);
  t.s2 = await mobileToken(h, PEOPLE.s2.email);
  t.workerB = await mobileToken(h, B.worker.email);
  t.pa = await adminToken(USERS.projectAdmin.email);
  t.observer = await adminToken(USERS.observer.email);
  t.platform = await adminToken(USERS.platformAdmin.email);
  expect((await setMessenger(true)).statusCode).toBe(200);
});

afterAll(async () => {
  for (const c of clients) c.ws.terminate();
  await h?.close();
});

describe("signing in", () => {
  test("ready: the user and the expiry of the token", async () => {
    const c = await connect(t.w);
    expect(c.frames[0]).toEqual({
      type: "ready",
      user_id: W,
      expires_at: new Date(h.now().getTime() + 15 * 60_000).toISOString(),
    });
    c.send({ type: "ping" });
    await c.waitFor((f) => f.type === "pong");
    c.close();
  });

  test.each([
    ["nothing", undefined, "auth_timeout"],
    ["not JSON", "{", "bad_message"],
    ["ping before auth", { type: "ping" }, "bad_message"],
    ["auth without a project", { type: "auth", token: "x" }, "bad_message"],
    ["a forged token", { type: "auth", token: "a.b.c", project_id: P }, "unauthorized"],
  ])("%s: closed with %s", async (_, frame, reason) => {
    const c = await open(h.app, MOBILE);
    if (frame !== undefined) c.send(frame);
    const closed = await c.waitClosed();
    expect(closed).toEqual({ code: CLOSE_CODES[reason as keyof typeof CLOSE_CODES], reason });
    expect(c.frames).toEqual([]);
  });

  test("a binary frame is not one of the contract", async () => {
    const c = await open(h.app, MOBILE);
    c.ws.send(Buffer.from(JSON.stringify({ type: "auth", token: t.w, project_id: P })), {
      binary: true,
    });
    expect(await c.waitClosed()).toEqual({ code: 4400, reason: "bad_message" });
  });

  test("a token of the other app is refused", async () => {
    const c = await open(h.app, ADMIN);
    c.auth(t.w);
    expect(await c.waitClosed()).toEqual({ code: 4401, reason: "unauthorized" });
  });

  test.each([
    ["the observer", () => t.observer, P, "not_allowed"],
    ["Platform admin", () => t.platform, P, "not_allowed"],
    ["a worker of another project", () => t.workerB, P, "not_allowed"],
    ["a project the admin does not see", () => t.pa, B.project, "not_found"],
  ])("%s: closed with %s", async (_, token, project, reason) => {
    const c = await open(h.app, surface(token()));
    c.auth(token(), project);
    const closed = await c.waitClosed();
    expect(closed.reason).toBe(reason);
    expect(closed.code).toBe(CLOSE_CODES[reason as keyof typeof CLOSE_CODES]);
  });
});

describe("delivery", () => {
  test("a message reaches the members of the chat on every instance, and only them", async () => {
    const other = await h.instance();
    const s = await connect(t.s);
    const w3 = await connect(t.w3, other);
    const w = await connect(t.w);
    const w2 = await connect(t.w2);
    const pa = await connect(t.pa);
    const team = await chatOf(t.w, "team", S);

    const sent = await send(t.w, team.id, "hello team");
    const event = {
      type: "message.created",
      chat_id: team.id,
      message_id: sent.id,
      seq: sent.seq,
      author_id: W,
    };
    // W3 is on the other instance: the event came through LISTEN/NOTIFY.
    expect(await w3.waitFor((f) => f.type === "message.created")).toEqual(event);
    expect(await s.waitFor((f) => f.type === "message.created")).toEqual(event);
    // The author's other devices learn it too.
    expect(await w.waitFor((f) => f.type === "message.created")).toEqual(event);
    await settle();
    // Another team and the Project admin are not in this chat.
    expect(w2.events("message.created")).toEqual([]);
    expect(pa.events("message.created")).toEqual([]);

    // Reading: every member sees the mark (the read counts of a group).
    expect((await call(t.s, "POST", `/chats/${team.id}/read`, { seq: sent.seq })).statusCode).toBe(
      200,
    );
    const read = { type: "chat.read", chat_id: team.id, user_id: S, read_seq: sent.seq };
    expect(await w.waitFor((f) => f.type === "chat.read")).toEqual(read);
    expect(await w3.waitFor((f) => f.type === "chat.read")).toEqual(read);
    // Again: the mark does not move, no event.
    await call(t.s, "POST", `/chats/${team.id}/read`, { seq: sent.seq });

    const deleted = await call(t.w, "DELETE", `/chats/${team.id}/messages/${sent.id}`);
    expect(deleted.statusCode).toBe(200);
    expect(await s.waitFor((f) => f.type === "message.deleted")).toEqual({
      type: "message.deleted",
      chat_id: team.id,
      message_id: sent.id,
      seq: sent.seq,
    });
    // Deleting again changes nothing and says nothing.
    await call(t.w, "DELETE", `/chats/${team.id}/messages/${sent.id}`);
    await settle();
    expect(w.events("chat.read")).toHaveLength(1);
    expect(s.events("message.deleted")).toHaveLength(1);
    expect(w2.frames.map((f) => f.type)).toEqual(["ready"]);
    for (const c of [s, w3, w, w2, pa]) c.close();
  });

  test("«Announcements»: a read mark goes to the reader and the Project admin only", async () => {
    const pa = await connect(t.pa);
    const w = await connect(t.w);
    const s = await connect(t.s);
    const announcements = await chatOf(t.pa, "announcements");
    const sent = await send(t.pa, announcements.id, "to everyone");
    await s.waitFor((f) => f.type === "message.created");
    await w.waitFor((f) => f.type === "message.created");

    await call(t.w, "POST", `/chats/${announcements.id}/read`, { seq: sent.seq });
    const read = { type: "chat.read", chat_id: announcements.id, user_id: W, read_seq: sent.seq };
    expect(await pa.waitFor((f) => f.type === "chat.read")).toEqual(read);
    expect(await w.waitFor((f) => f.type === "chat.read")).toEqual(read);
    await settle();
    expect(s.events("chat.read")).toEqual([]);
    for (const c of [pa, w, s]) c.close();
  });

  test("a new direct chat and a group: chat.changed to their people; one who leaves learns it", async () => {
    const s = await connect(t.s);
    const w3 = await connect(t.w3);
    const w = await connect(t.w);
    const direct = await call(t.s, "POST", "/direct-chats", { user_id: PEOPLE.w3.id });
    expect(direct.statusCode).toBe(201);
    const directId = direct.json().id as string;
    expect(await w3.waitFor((f) => f.type === "chat.changed")).toEqual({
      type: "chat.changed",
      chat_id: directId,
    });
    await s.waitFor((f) => f.type === "chat.changed" && f.chat_id === directId);

    const group = await call(t.s, "POST", "/group-chats", {
      title: "Morning",
      member_ids: [W, PEOPLE.w3.id],
    });
    expect(group.statusCode).toBe(201);
    const groupId = group.json().id as string;
    await w.waitFor((f) => f.type === "chat.changed" && f.chat_id === groupId);

    const removed = await call(t.s, "DELETE", `/chats/${groupId}/members/${W}`);
    expect(removed.statusCode).toBe(204);
    await until(() => (w.events("chat.changed").length === 2 ? true : undefined));
    expect(w.events("chat.changed")).toEqual([
      { type: "chat.changed", chat_id: groupId },
      { type: "chat.changed", chat_id: groupId },
    ]);
    // Out of the group: its messages are not W's any more.
    await send(t.s, groupId, "without W");
    await w3.waitFor((f) => f.type === "message.created" && f.chat_id === groupId);
    await settle();
    expect(w.events("message.created")).toEqual([]);
    // Added back: W learns it.
    const added = await call(t.s, "POST", `/chats/${groupId}/members`, { user_ids: [W] });
    expect(added.statusCode).toBe(200);
    await until(() => (w.events("chat.changed").length === 3 ? true : undefined));
    expect(w.events("chat.changed")).toHaveLength(3);
    for (const c of [s, w3, w]) c.close();
  });

  test("moved to another team: both team chats change for them, the old one is silent then", async () => {
    const w3 = await connect(t.w3);
    const oldTeam = await chatOf(t.w3, "team", S);
    const moved = await call(t.pa, "PATCH", `/users/${PEOPLE.w3.id}`, {
      supervisor_id: PEOPLE.s2.id,
    });
    expect(moved.statusCode).toBe(200);
    const newTeam = await chatOf(t.w3, "team", PEOPLE.s2.id);
    await until(() => (w3.events("chat.changed").length === 2 ? true : undefined));
    expect(
      w3
        .events("chat.changed")
        .map((f) => f.chat_id)
        .sort(),
    ).toEqual([oldTeam.id, newTeam.id].sort());
    const s = await connect(t.s);
    await send(t.s, oldTeam.id, "W3 is gone");
    await s.waitFor((f) => f.type === "message.created");
    await settle();
    expect(w3.events("message.created")).toEqual([]);
    // Back, for the tests after this one.
    await call(t.pa, "PATCH", `/users/${PEOPLE.w3.id}`, { supervisor_id: S });
    for (const c of [w3, s]) c.close();
  });

  test("a team chat archived and back: its people learn it", async () => {
    const w3 = await connect(t.w3);
    const promote = await call(t.pa, "PATCH", `/users/${PEOPLE.w3.id}`, { role: "supervisor" });
    expect(promote.statusCode).toBe(200);
    const own = await chatOf(t.w3, "team", PEOPLE.w3.id);
    await w3.waitFor((f) => f.type === "chat.changed" && f.chat_id === own.id);
    const demote = await call(t.pa, "PATCH", `/users/${PEOPLE.w3.id}`, {
      role: "field_worker",
      supervisor_id: S,
    });
    expect(demote.statusCode).toBe(200);
    await until(() =>
      w3.events("chat.changed").filter((f) => f.chat_id === own.id).length === 2 ? true : undefined,
    );
    expect(w3.events("chat.changed").filter((f) => f.chat_id === own.id)).toHaveLength(2);
    w3.close();
  });

  test("deactivated with the connection open: no more events; the outbox-only token is refused", async () => {
    const login = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/login`,
      payload: { email: PEOPLE.w2.email, password: PASSWORD, device: DEVICE },
    });
    expect(login.statusCode).toBe(200);
    const w2 = await open(h.app, MOBILE);
    w2.auth(login.json().access_token);
    await w2.waitFor((f) => f.type === "ready");
    const s2 = await connect(t.s2);
    const team = await chatOf(t.s2, "team", PEOPLE.s2.id);
    const result = await h.accounts.deactivate(PEOPLE.w2.id);
    expect(result.found).toBe(true);
    await send(t.s2, team.id, "after deactivation");
    await s2.waitFor((f) => f.type === "message.created");
    await settle();
    expect(w2.events("message.created")).toEqual([]);

    const refreshed = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/refresh`,
      payload: { refresh_token: login.json().refresh_token },
    });
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.json().upload_until).toEqual(expect.any(String));
    const outbox = await open(h.app, MOBILE);
    outbox.auth(refreshed.json().access_token);
    expect(await outbox.waitClosed()).toEqual({ code: 4401, reason: "unauthorized" });
    await h.accounts.reactivate(PEOPLE.w2.id);
    for (const c of [w2, s2]) c.close();
  });

  test("a repeated send says nothing again", async () => {
    const s = await connect(t.s);
    const team = await chatOf(t.w, "team", S);
    const id = randomUUID();
    const first = await call(t.w, "PUT", `/chats/${team.id}/messages/${id}`, { text: "once" });
    expect(first.statusCode).toBe(201);
    await s.waitFor((f) => f.type === "message.created" && f.message_id === id);
    const again = await call(t.w, "PUT", `/chats/${team.id}/messages/${id}`, { text: "once" });
    expect(again.statusCode).toBe(200);
    await settle();
    expect(s.events("message.created").filter((f) => f.message_id === id)).toHaveLength(1);
    s.close();
  });

  test("C-5: a phone offline while three write catches up by `after`, in order, without doubles", async () => {
    const team = await chatOf(t.w3, "team", S);
    let w3 = await connect(t.w3);
    w3.close();
    await w3.waitClosed();
    const seqs: number[] = [];
    for (const [token, text] of [
      [t.w, "one"],
      [t.s, "two"],
      [t.w, "three"],
    ] as const) {
      seqs.push((await send(token, team.id, text)).seq);
    }
    // Back online: ready, then the history after the last number it had.
    w3 = await connect(t.w3);
    const page = await call(t.w3, "GET", `/chats/${team.id}/messages?after=${team.last_seq}`);
    expect(page.statusCode).toBe(200);
    const messages = page.json().messages as { seq: number; text: string }[];
    expect(messages.map((m) => m.text)).toEqual(["one", "two", "three"]);
    expect(messages.map((m) => m.seq)).toEqual(seqs);
    // An event still on its way may repeat what REST gave: the app keeps one per number.
    await settle();
    for (const e of w3.events("message.created")) expect(seqs).toContain(e.seq);
    w3.close();
  });

  test("the messenger turned off: no events; a new connection is refused", async () => {
    const w = await connect(t.w);
    const team = await chatOf(t.w, "team", S);
    const sent = await send(t.s, team.id, "before off");
    await w.waitFor((f) => f.type === "message.created" && f.message_id === sent.id);
    expect((await setMessenger(false)).statusCode).toBe(200);
    // Written as the owner meanwhile: no event goes out of a project that is off.
    await query(
      h.db.ownerUrl,
      `SELECT pg_notify('chat_event', json_build_object('tenant', $1::text, 'project', $2::text,
         'event', json_build_object('type', 'chat.changed', 'chat_id', $3::text),
         'members', true, 'users', '[]'::json)::text)`,
      [IDS.tenant, P, team.id],
    );
    await settle();
    expect(w.events("chat.changed")).toEqual([]);
    const refused = await open(h.app, MOBILE);
    refused.auth(t.w);
    expect(await refused.waitClosed()).toEqual({ code: 4403, reason: "messenger_disabled" });
    expect((await setMessenger(true)).statusCode).toBe(200);
    w.close();
  });

  test("team chats turned off (ADR-0110): no events of them; «Announcements» still speaks", async () => {
    const w = await connect(t.w);
    const team = await chatOf(t.w, "team", S);
    const flags = (value: boolean, column = "chat_team_enabled") =>
      query(h.db.ownerUrl, `UPDATE project SET ${column} = $2 WHERE id = $1`, [P, value]);
    await flags(false);
    const notify = (chatId: string) =>
      query(
        h.db.ownerUrl,
        `SELECT pg_notify('chat_event', json_build_object('tenant', $1::text, 'project', $2::text,
           'event', json_build_object('type', 'chat.changed', 'chat_id', $3::text),
           'members', true, 'users', '[]'::json)::text)`,
        [IDS.tenant, P, chatId],
      );
    await notify(team.id);
    const announcements = await chatOf(t.w, "announcements");
    await notify(announcements.id);
    await w.waitFor((f) => f.type === "chat.changed" && f.chat_id === announcements.id);
    await settle();
    expect(w.events("chat.changed").filter((f) => f.chat_id === team.id)).toEqual([]);
    await flags(true);

    // «Announcements» turned off the same way: silent; the team chat speaks again.
    await flags(false, "chat_announcements_enabled");
    const seen = w.events("chat.changed").length;
    await notify(announcements.id);
    await notify(team.id);
    await w.waitFor((f) => f.type === "chat.changed" && f.chat_id === team.id);
    await settle();
    expect(
      w
        .events("chat.changed")
        .slice(seen)
        .map((f) => f.chat_id),
    ).toEqual([team.id]);
    await flags(true, "chat_announcements_enabled");
    w.close();
  });
});

describe("the connection", () => {
  test("a new token before expiry keeps it; another user's token closes it", async () => {
    const c = await connect(t.w);
    h.advance(60);
    const fresh = await mobileToken(h, USERS.fieldWorker.email);
    c.auth(fresh);
    const ready = await until(() =>
      c.events("ready").length === 2 ? c.events("ready") : undefined,
    );
    expect(ready?.[1]?.expires_at).toBe(new Date(h.now().getTime() + 15 * 60_000).toISOString());
    c.auth(t.s);
    expect(await c.waitClosed()).toEqual({ code: 4400, reason: "bad_message" });
  });

  test("the token expires: closed with token_expired; the connection count goes down", async () => {
    expect(h.chat.connections()).toBe(0);
    const c = await connect(t.s);
    expect(h.chat.connections()).toBe(1);
    h.advance(15 * 60);
    expect(await c.waitClosed()).toEqual({ code: 4401, reason: "token_expired" });
    expect(h.chat.connections()).toBe(0);
    // Re-sign in after expiry.
    t.s = await mobileToken(h, USERS.supervisor.email);
    t.w = await mobileToken(h, USERS.fieldWorker.email);
  });

  test("the feed of events is lost: every connection restarts, a new one listens again", async () => {
    const c = await connect(t.w);
    const database = new URL(h.db.ownerUrl).pathname.slice(1);
    await query(
      withDatabase(inject("pgUrl"), database),
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE usename = 'sfa_app' AND datname = current_database() AND query LIKE 'LISTEN%'`,
    );
    expect(await c.waitClosed()).toEqual({ code: 1012, reason: "restart" });
    const again = await connect(t.w);
    const team = await chatOf(t.w, "team", S);
    const sent = await send(t.s, team.id, "after restart");
    expect(await again.waitFor((f) => f.type === "message.created")).toMatchObject({
      message_id: sent.id,
    });
    again.close();
  });
});
