// Messenger API (task M.3, ADR-0100 п. 4, 5, 8, ADR-0102) against Postgres in a container: the
// switch of the project, who talks to whom for every role (C-2), «Announcements» (C-3), isolation
// (C-6), off and on again (C-7), idempotent sending, history by number, read marks, team chats that
// follow the supervisor (В1) and direct chats that close (В2).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { pushEvents, query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits, VISIT } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;

/** S — supervisor over W, W3 and `gone` (deactivated); S2 — supervisor over W2. */
const PEOPLE = {
  w3: { id: "0c000000-0000-4000-8000-0000000000c3", email: "w3@example.test" },
  s2: { id: "0c000000-0000-4000-8000-0000000000c4", email: "s2@example.test" },
  w2: { id: "0c000000-0000-4000-8000-0000000000c5", email: "w2@example.test" },
  gone: { id: "0c000000-0000-4000-8000-0000000000c6", email: "gone@example.test" },
};
const W = USERS.fieldWorker.id;
const S = USERS.supervisor.id;
const PA = USERS.projectAdmin.id;

/** A chat of project B, written as the owner: invisible from project A. */
const CHAT_B = "1c000000-0000-4000-8000-0000000000b1";
const MESSAGE_B = "1d000000-0000-4000-8000-0000000000b1";

async function seed(db: TestDatabase) {
  await seedVisits(db);
  for (const [key, u] of Object.entries(PEOPLE)) {
    await query(
      db.ownerUrl,
      `INSERT INTO "user" (id, email, name, password_hash, deactivated_at)
       SELECT $1, $2, $3, password_hash, $4::timestamptz FROM "user" WHERE id = $5`,
      [u.id, u.email, key, key === "gone" ? "2026-10-01T00:00:00Z" : null, W],
    );
  }
  const members: [string, string, string | null][] = [
    [PEOPLE.s2.id, "supervisor", null],
    [PEOPLE.w2.id, "field_worker", PEOPLE.s2.id],
    [PEOPLE.w3.id, "field_worker", S],
    [PEOPLE.gone.id, "field_worker", S],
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
  await query(db.ownerUrl, "UPDATE project SET messenger_enabled = true WHERE id = $1", [
    B.project,
  ]);
  await query(
    db.ownerUrl,
    `INSERT INTO chat (id, tenant_id, project_id, kind, last_seq)
     VALUES ($1, $2, $3, 'announcements', 1)`,
    [CHAT_B, B.tenant, B.project],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, text, expires_at)
     VALUES ($1, $2, $3, $4, 1, $5, 'B only', now() + interval '1 year')`,
    [MESSAGE_B, B.tenant, B.project, CHAT_B, B.worker.id],
  );
}

let h: Harness;
const t = {
  w: "",
  w2: "",
  w3: "",
  s: "",
  s2: "",
  workerB: "",
  pa: "",
  sAdmin: "",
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

beforeAll(async () => {
  h = await harness(undefined, { seed });
  t.w = await mobileToken(h, USERS.fieldWorker.email);
  t.w2 = await mobileToken(h, PEOPLE.w2.email);
  t.w3 = await mobileToken(h, PEOPLE.w3.email);
  t.s = await mobileToken(h, USERS.supervisor.email);
  t.s2 = await mobileToken(h, PEOPLE.s2.email);
  t.workerB = await mobileToken(h, B.worker.email);
  t.pa = await adminToken(USERS.projectAdmin.email);
  t.sAdmin = await adminToken(USERS.supervisor.email);
  t.observer = await adminToken(USERS.observer.email);
  t.platform = await adminToken(USERS.platformAdmin.email);
});

afterAll(async () => {
  await h?.close();
});

/** Mobile tokens go to the mobile surface, the others to the admin one. */
const surface = (token: string) =>
  [t.w, t.w2, t.w3, t.s, t.s2, t.workerB].includes(token) ? MOBILE : ADMIN;

function call(
  token: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  payload?: object,
  project = P,
) {
  return h.app.inject({
    method,
    url: `${surface(token)}/projects/${project}${path}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload }),
  });
}

const chats = async (token: string) => {
  const res = await call(token, "GET", "/chats");
  expect(res.statusCode).toBe(200);
  return res.json() as {
    chats: {
      id: string;
      kind: string;
      peer: { id: string } | null;
      supervisor: { id: string } | null;
      unread_count: number;
      can_write: boolean;
      last_message: { text: string } | null;
    }[];
    unread_total: number;
  };
};

const chatOf = async (
  token: string,
  kind: string,
  by?: (c: { peer: { id: string } | null; supervisor: { id: string } | null }) => boolean,
) => {
  const c = (await chats(token)).chats.find((x) => x.kind === kind && (by?.(x) ?? true));
  if (!c) throw new Error(`no ${kind} chat`);
  return c;
};

const send = (token: string, chatId: string, body: object, id: string = randomUUID()) =>
  call(token, "PUT", `/chats/${chatId}/messages/${id}`, body);

const setMessenger = (on: boolean) =>
  h.app.inject({
    method: "PATCH",
    url: `${ADMIN}/projects/${P}/settings`,
    headers: { authorization: `Bearer ${t.pa}` },
    payload: { messenger_enabled: on },
  });

const moveTo = (userId: string, supervisorId: string | null) =>
  h.app.inject({
    method: "PATCH",
    url: `${ADMIN}/projects/${P}/users/${userId}`,
    headers: { authorization: `Bearer ${t.pa}` },
    payload: { supervisor_id: supervisorId },
  });

describe("the switch of the project (ADR-0100 п. 8, В3)", () => {
  test("off in a project: every role gets 403 messenger_disabled, the pull says so", async () => {
    for (const token of [t.w, t.s, t.pa, t.sAdmin]) {
      const res = await call(token, "GET", "/chats");
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe("messenger_disabled");
    }
    const pull = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${P}/sync/pull`,
      headers: { authorization: `Bearer ${t.w}` },
      payload: { streams: {} },
    });
    expect(pull.statusCode).toBe(200);
    expect(pull.json().settings.messenger_enabled).toBe(false);
  });

  test("only Platform admin and the Project admin switch it; on, it shows in settings and pull", async () => {
    const bySupervisor = await h.app.inject({
      method: "PATCH",
      url: `${ADMIN}/projects/${P}/settings`,
      headers: { authorization: `Bearer ${t.sAdmin}` },
      payload: { messenger_enabled: true },
    });
    expect(bySupervisor.statusCode).toBe(403);
    const res = await setMessenger(true);
    expect(res.statusCode).toBe(200);
    expect(res.json().messenger_enabled).toBe(true);
    const pull = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${P}/sync/pull`,
      headers: { authorization: `Bearer ${t.w}` },
      payload: { streams: {} },
    });
    expect(pull.json().settings.messenger_enabled).toBe(true);
  });
});

describe("chats the server keeps (ADR-0102 п. 4)", () => {
  test("turning on makes «Announcements» for everyone and a team chat per supervisor", async () => {
    const kinds = async (token: string) =>
      (await chats(token)).chats
        .map((c) => `${c.kind}${c.supervisor ? `:${c.supervisor.id}` : ""}`)
        .sort();
    expect(await kinds(t.w)).toEqual(["announcements", `team:${S}`]);
    expect(await kinds(t.s)).toEqual(["announcements", `team:${S}`]);
    expect(await kinds(t.w2)).toEqual(["announcements", `team:${PEOPLE.s2.id}`]);
    expect(await kinds(t.pa)).toEqual(["announcements"]);
    // The supervisor in the admin app sees the same chats.
    expect(await kinds(t.sAdmin)).toEqual(["announcements", `team:${S}`]);
    const team = await chatOf(t.s, "team");
    const details = await call(t.s, "GET", `/chats/${team.id}`);
    expect(details.statusCode).toBe(200);
    const members = details
      .json()
      .members.map((m: { id: string }) => m.id)
      .sort();
    expect(members).toEqual([S, W, PEOPLE.w3.id, PEOPLE.gone.id].sort());
    const inactive = details
      .json()
      .members.filter((m: { active: boolean }) => !m.active)
      .map((m: { id: string }) => m.id);
    expect(inactive).toEqual([PEOPLE.gone.id]);
    expect(details.json().can_manage).toBe(false);
  });

  test("the observer and Platform admin never read chats (ADR-0100 п. 4)", async () => {
    for (const token of [t.observer, t.platform]) {
      const res = await call(token, "GET", "/chats");
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe("not_allowed");
    }
  });

  test("a new member under a supervisor joins the team chat", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/users`,
      headers: { authorization: `Bearer ${t.pa}` },
      payload: {
        email: "newbie@example.test",
        name: "Newbie",
        role: "field_worker",
        supervisor_id: PEOPLE.s2.id,
      },
    });
    expect(res.statusCode).toBe(201);
    const id = res.json().user.id as string;
    const team = await chatOf(t.s2, "team");
    const members = (await call(t.s2, "GET", `/chats/${team.id}`)).json().members;
    expect(members.map((m: { id: string }) => m.id)).toContain(id);
  });

  test("a removed Project admin leaves «Announcements»; their direct chats close", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/users`,
      headers: { authorization: `Bearer ${t.pa}` },
      payload: { email: "pa2@example.test", name: "PA2", role: "project_admin" },
    });
    expect(res.statusCode).toBe(201);
    const id = res.json().user.id as string;
    const announcements = await chatOf(t.pa, "announcements");
    const ids = async () =>
      (await call(t.pa, "GET", `/chats/${announcements.id}`))
        .json()
        .members.map((m: { id: string }) => m.id);
    expect(await ids()).toContain(id);
    const direct = (await call(t.w, "POST", "/direct-chats", { user_id: id })).json().id;
    const removed = await h.app.inject({
      method: "DELETE",
      url: `${ADMIN}/projects/${P}/users/${id}`,
      headers: { authorization: `Bearer ${t.pa}` },
    });
    expect(removed.statusCode).toBe(204);
    expect(await ids()).not.toContain(id);
    const closed = (await chats(t.w)).chats.find((c) => c.id === direct);
    expect(closed?.can_write).toBe(false);
    expect(closed?.peer).toEqual({ id, name: null });
  });
});

describe("who talks to whom (C-2)", () => {
  const contacts = async (token: string) => {
    const res = await call(token, "GET", "/chat-contacts");
    expect(res.statusCode).toBe(200);
    return res
      .json()
      .map((c: { id: string }) => c.id)
      .sort();
  };

  test("a field worker: their supervisor, their team and the Project admin", async () => {
    expect(await contacts(t.w)).toEqual([PA, S, PEOPLE.w3.id].sort());
    // W2's team: S2 and the newcomer added above.
    const ofW2 = await contacts(t.w2);
    expect(ofW2).toEqual(expect.arrayContaining([PA, PEOPLE.s2.id]));
    expect(ofW2).toHaveLength(3);
    expect(ofW2).not.toContain(W);
  });

  test("a supervisor: their subtree and the Project admin; not another team", async () => {
    expect(await contacts(t.s)).toEqual([PA, W, PEOPLE.w3.id].sort());
    expect(await contacts(t.sAdmin)).toEqual([PA, W, PEOPLE.w3.id].sort());
  });

  test("the Project admin: every active member but the observer", async () => {
    const ids = await contacts(t.pa);
    expect(ids).toEqual(expect.arrayContaining([S, W, PEOPLE.w2.id, PEOPLE.w3.id, PEOPLE.s2.id]));
    expect(ids).not.toContain(USERS.observer.id);
    expect(ids).not.toContain(PEOPLE.gone.id);
    expect(ids).not.toContain(PA);
  });

  test("a direct chat with someone of another team, the observer or a deactivated person — 403", async () => {
    for (const other of [PEOPLE.w2.id, USERS.observer.id, PEOPLE.gone.id, W, B.worker.id]) {
      const res = await call(t.w, "POST", "/direct-chats", { user_id: other });
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe("not_allowed");
    }
  });

  test("the direct chat of a pair is one: 201 once, then 200 from either side", async () => {
    const first = await call(t.w, "POST", "/direct-chats", { user_id: S });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ kind: "direct", peer: { id: S, name: "supervisor" } });
    const again = await call(t.w, "POST", "/direct-chats", { user_id: S });
    expect(again.statusCode).toBe(200);
    const fromS = await call(t.s, "POST", "/direct-chats", { user_id: W });
    expect(fromS.statusCode).toBe(200);
    expect(again.json().id).toBe(first.json().id);
    expect(fromS.json().id).toBe(first.json().id);
    expect(fromS.json().peer.id).toBe(W);
  });
});

describe("messages", () => {
  let direct: string;
  beforeAll(async () => {
    direct = (await call(t.w, "POST", "/direct-chats", { user_id: S })).json().id;
  });

  test("sending is idempotent by id; another body, chat or author — 409 conflict", async () => {
    const id = randomUUID();
    const first = await send(t.w, direct, { text: "Привет" }, id);
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({
      id,
      chat_id: direct,
      author: { id: W, name: "fieldWorker" },
      text: "Привет",
      reply_to: null,
      entity: null,
      deleted_at: null,
      read_count: 0,
    });
    const seq = first.json().seq as number;
    // P-2: a push to the other member, ids only (ADR-0118).
    const pushed = [{ kind: "chat.message", project_id: P, entity_id: id, recipients: [S] }];
    expect(await pushEvents(h.db.ownerUrl, { entity: id })).toEqual(pushed);
    const again = await send(t.w, direct, { text: "Привет" }, id.toUpperCase());
    expect(again.statusCode).toBe(200);
    expect(again.json().seq).toBe(seq);
    expect(await pushEvents(h.db.ownerUrl, { entity: id })).toEqual(pushed);
    expect((await send(t.w, direct, { text: "Другое" }, id)).json().code).toBe("conflict");
    const team = await chatOf(t.w, "team");
    expect((await send(t.w, team.id, { text: "Привет" }, id)).statusCode).toBe(409);
    expect((await send(t.s, direct, { text: "Привет" }, id)).statusCode).toBe(409);
    // The id of a message of project B: 409, and no number of the chat is spent.
    const before = (await call(t.w, "GET", `/chats/${direct}`)).json().last_seq;
    const taken = await send(t.w, direct, { text: "x" }, MESSAGE_B);
    expect(taken.statusCode).toBe(409);
    expect(taken.json().code).toBe("conflict");
    expect((await call(t.w, "GET", `/chats/${direct}`)).json().last_seq).toBe(before);
    expect(await pushEvents(h.db.ownerUrl, { entity: MESSAGE_B })).toEqual([]);
  });

  test("two sends of one id at once: one message, numbers without gaps", async () => {
    const id = randomUUID();
    const before = (await call(t.w, "GET", `/chats/${direct}`)).json().last_seq as number;
    const results = await Promise.all([
      send(t.w, direct, { text: "Дважды" }, id),
      send(t.w, direct, { text: "Дважды" }, id),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 201]);
    const next = await send(t.w, direct, { text: "После" });
    expect(next.json().seq).toBe(before + 2);
  });

  test("unread counters, read marks and «read by N»", async () => {
    const list = await chats(t.s);
    const chat = list.chats.find((c) => c.id === direct);
    expect(chat?.unread_count).toBeGreaterThan(0);
    expect(chat?.last_message?.text).toBe("После");
    expect(list.unread_total).toBeGreaterThanOrEqual(chat?.unread_count ?? 0);
    // The author has read their own messages.
    expect((await chats(t.w)).chats.find((c) => c.id === direct)?.unread_count).toBe(0);
    const last = (await call(t.s, "GET", `/chats/${direct}`)).json().last_seq as number;
    const read = await call(t.s, "POST", `/chats/${direct}/read`, { seq: last + 100 });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toEqual({ read_seq: last, unread_count: 0 });
    // Never back.
    const back = await call(t.s, "POST", `/chats/${direct}/read`, { seq: 1 });
    expect(back.json().read_seq).toBe(last);
    const page = (await call(t.w, "GET", `/chats/${direct}/messages`)).json();
    expect(page.messages.at(-1).read_count).toBe(1);
  });

  test("a reply quotes a message of the same chat; a card points to the project", async () => {
    const quoted = await send(t.s, direct, { text: "Вопрос" });
    const reply = await send(t.w, direct, {
      text: "Ответ",
      reply_to_id: quoted.json().id,
      entity: { kind: "outlet", id: OUTLET.a },
    });
    expect(reply.statusCode).toBe(201);
    expect(reply.json().reply_to).toMatchObject({
      id: quoted.json().id,
      author: { id: S },
      text: "Вопрос",
      deleted: false,
    });
    expect(reply.json().entity).toEqual({ kind: "outlet", id: OUTLET.a });
    const cardOnly = await send(t.w, direct, {
      text: "",
      entity: { kind: "visit", id: VISIT.worker },
    });
    expect(cardOnly.statusCode).toBe(201);
    const team = await chatOf(t.w, "team");
    const elsewhere = await send(t.w, team.id, { text: "x", reply_to_id: quoted.json().id });
    expect(elsewhere.statusCode).toBe(422);
    expect(elsewhere.json().code).toBe("invalid_reply");
    for (const entity of [
      { kind: "outlet", id: OUTLET.b },
      { kind: "visit", id: VISIT.b },
      { kind: "task", id: randomUUID() },
    ]) {
      const res = await send(t.w, direct, { text: "x", entity });
      expect(res.statusCode).toBe(422);
      expect(res.json().code).toBe("invalid_entity");
    }
    expect((await send(t.w, direct, { text: "   " })).statusCode).toBe(400);
    expect((await send(t.w, direct, { text: "x".repeat(4001) })).statusCode).toBe(400);
  });

  test("the author deletes their message: no text and no card, again — 200; others — 403", async () => {
    const mine = await send(t.w, direct, {
      text: "Удалю",
      entity: { kind: "outlet", id: OUTLET.a },
    });
    const path = `/chats/${direct}/messages/${mine.json().id}`;
    expect((await call(t.s, "DELETE", path)).json().code).toBe("not_allowed");
    const deleted = await call(t.w, "DELETE", path);
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toMatchObject({ text: "", entity: null });
    expect(deleted.json().deleted_at).not.toBeNull();
    expect((await call(t.w, "DELETE", path)).statusCode).toBe(200);
    // A repeat of the send after the deletion answers the message as it is.
    const repeat = await send(t.w, direct, { text: "Удалю" }, mine.json().id);
    expect(repeat.statusCode).toBe(200);
    expect(repeat.json().deleted_at).not.toBeNull();
    expect(
      (await call(t.w, "DELETE", `/chats/${direct}/messages/${randomUUID()}`)).statusCode,
    ).toBe(404);
  });

  test("history by number: the latest, older and newer pages", async () => {
    const team = await chatOf(t.s, "team");
    const sent: number[] = [];
    for (let i = 0; i < 5; i++) sent.push((await send(t.s, team.id, { text: `m${i}` })).json().seq);
    const latest = (await call(t.w, "GET", `/chats/${team.id}/messages?limit=2`)).json();
    expect(latest.messages.map((m: { seq: number }) => m.seq)).toEqual(sent.slice(3));
    expect(latest.has_more).toBe(true);
    expect(latest.last_seq).toBe(sent[4]);
    const older = (
      await call(t.w, "GET", `/chats/${team.id}/messages?limit=2&before=${sent[3]}`)
    ).json();
    expect(older.messages.map((m: { seq: number }) => m.seq)).toEqual(sent.slice(1, 3));
    const newer = (
      await call(t.w, "GET", `/chats/${team.id}/messages?limit=10&after=${sent[2]}`)
    ).json();
    expect(newer.messages.map((m: { seq: number }) => m.seq)).toEqual(sent.slice(3));
    expect(newer.has_more).toBe(false);
    const both = await call(t.w, "GET", `/chats/${team.id}/messages?before=3&after=1`);
    expect(both.statusCode).toBe(400);
    // «Read by N of M»: W, W3 — not `gone`, who is deactivated.
    const last = (await call(t.w, "GET", `/chats/${team.id}`)).json().last_seq;
    await call(t.w, "POST", `/chats/${team.id}/read`, { seq: last });
    await call(t.w3, "POST", `/chats/${team.id}/read`, { seq: last });
    const page = (await call(t.s, "GET", `/chats/${team.id}/messages?limit=1`)).json();
    expect(page.messages[0].read_count).toBe(2);
    // A reply in the history quotes its message.
    const reply = await send(t.w, team.id, { text: "Ответ", reply_to_id: latest.messages[0].id });
    const withReply = (await call(t.s, "GET", `/chats/${team.id}/messages?limit=1`)).json();
    expect(withReply.messages[0].id).toBe(reply.json().id);
    expect(withReply.messages[0].reply_to).toMatchObject({
      id: latest.messages[0].id,
      seq: sent[3],
      author: { id: S, name: "supervisor" },
      text: "m3",
      deleted: false,
    });
  });
});

describe("«Announcements» (C-3)", () => {
  test("only the Project admin writes; the others read", async () => {
    const forW = await chatOf(t.w, "announcements");
    expect(forW.can_write).toBe(false);
    const refused = await send(t.w, forW.id, { text: "Можно?" });
    expect(refused.statusCode).toBe(403);
    expect(refused.json().code).toBe("read_only");
    expect((await send(t.sAdmin, forW.id, { text: "Можно?" })).json().code).toBe("read_only");
    expect((await chatOf(t.pa, "announcements")).can_write).toBe(true);
    expect(await pushEvents(h.db.ownerUrl, { kind: "chat.announcement" })).toEqual([]);
    const sent = await send(t.pa, forW.id, { text: "Собрание в пятницу" });
    expect(sent.statusCode).toBe(201);
    // P-3: every member of «Announcements» but its author.
    const [push] = await pushEvents(h.db.ownerUrl, { entity: sent.json().id });
    expect(push?.kind).toBe("chat.announcement");
    expect(push?.recipients).toEqual(expect.arrayContaining([W, S]));
    expect(push?.recipients).not.toContain(USERS.projectAdmin.id);
    expect(push?.recipients).not.toContain(USERS.observer.id);
    expect((await chatOf(t.w, "announcements")).last_message?.text).toBe("Собрание в пятницу");
  });
});

describe("push of a team chat (ADR-0118)", () => {
  test("every active member but the author: not the deactivated one", async () => {
    const team = await chatOf(t.s, "team", (c) => c.supervisor?.id === S);
    const sent = await send(t.s, team.id, { text: "План готов" });
    expect(sent.statusCode).toBe(201);
    expect(await pushEvents(h.db.ownerUrl, { entity: sent.json().id })).toEqual([
      expect.objectContaining({ kind: "chat.message", recipients: [W, PEOPLE.w3.id].sort() }),
    ]);
  });
});

describe("groups", () => {
  test("a supervisor makes a group of their subtree; a field worker cannot make one", async () => {
    expect(
      (await call(t.w, "POST", "/group-chats", { title: "G", member_ids: [S] })).json().code,
    ).toBe("not_allowed");
    const outside = await call(t.s, "POST", "/group-chats", {
      title: "Мерчи",
      member_ids: [W, PEOPLE.w2.id],
    });
    expect(outside.statusCode).toBe(422);
    expect(outside.json().code).toBe("invalid_member");
    const group = await call(t.s, "POST", "/group-chats", { title: "Мерчи", member_ids: [W] });
    expect(group.statusCode).toBe(201);
    expect(group.json()).toMatchObject({ kind: "group", title: "Мерчи", can_manage: true });
    const id = group.json().id as string;
    expect(
      (await call(t.w, "POST", `/chats/${id}/members`, { user_ids: [PEOPLE.w3.id] })).statusCode,
    ).toBe(403);
    const added = await call(t.s, "POST", `/chats/${id}/members`, { user_ids: [PEOPLE.w3.id] });
    expect(added.statusCode).toBe(200);
    expect(added.json().members).toHaveLength(3);
    // A Project admin outside the group does not see it.
    const byAdmin = await call(t.pa, "POST", `/chats/${id}/members`, { user_ids: [PEOPLE.w2.id] });
    expect(byAdmin.statusCode).toBe(404);
    const inGroup = await send(t.w, id, { text: "В группе" });
    expect(inGroup.statusCode).toBe(201);
    // P-2: the other members of the group, not its author.
    expect(await pushEvents(h.db.ownerUrl, { entity: inGroup.json().id })).toEqual([
      expect.objectContaining({ kind: "chat.message", recipients: [S, PEOPLE.w3.id].sort() }),
    ]);
    // W leaves, then the chat is gone for them.
    expect((await call(t.w, "DELETE", `/chats/${id}/members/${W}`)).statusCode).toBe(204);
    expect((await call(t.w, "GET", `/chats/${id}`)).statusCode).toBe(404);
    expect((await call(t.w3, "DELETE", `/chats/${id}/members/${S}`)).json().code).toBe(
      "not_allowed",
    );
    expect((await call(t.s, "DELETE", `/chats/${id}/members/${PEOPLE.w3.id}`)).statusCode).toBe(
      204,
    );
  });

  test("the Project admin makes a group of anyone but the observer", async () => {
    const refused = await call(t.pa, "POST", "/group-chats", {
      title: "Все",
      member_ids: [USERS.observer.id],
    });
    expect(refused.json().code).toBe("invalid_member");
    const group = await call(t.pa, "POST", "/group-chats", {
      title: "Все",
      member_ids: [W, PEOPLE.w2.id, S],
    });
    expect(group.statusCode).toBe(201);
    expect(group.json().members).toHaveLength(4);
    // A Project admin in the group changes it, with anyone; a supervisor only within the subtree.
    const id = group.json().id as string;
    const added = await call(t.pa, "POST", `/chats/${id}/members`, { user_ids: [PEOPLE.s2.id] });
    expect(added.statusCode).toBe(200);
    expect((await call(t.pa, "DELETE", `/chats/${id}/members/${W}`)).statusCode).toBe(204);
    expect(
      (await call(t.sAdmin, "DELETE", `/chats/${id}/members/${PEOPLE.w2.id}`)).json().code,
    ).toBe("not_allowed");
  });

  test("a supervisor in the admin app: a group outside their subtree — 422", async () => {
    const res = await call(t.sAdmin, "POST", "/group-chats", {
      title: "Чужие",
      member_ids: [PEOPLE.w2.id],
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("invalid_member");
  });
});

describe("isolation (C-6)", () => {
  test("a chat of another project or one the user is not in — 404; another project — 403", async () => {
    expect((await call(t.w, "GET", `/chats/${CHAT_B}`)).statusCode).toBe(404);
    expect((await call(t.w, "GET", `/chats/${CHAT_B}/messages`)).statusCode).toBe(404);
    expect((await send(t.w, CHAT_B, { text: "x" })).statusCode).toBe(404);
    const other = await call(t.workerB, "GET", "/chats");
    expect(other.statusCode).toBe(403);
    expect(other.json().code).toBe("not_allowed");
    // A direct chat of others in the same project.
    const theirs = (await call(t.pa, "POST", "/direct-chats", { user_id: PEOPLE.s2.id })).json().id;
    for (const [method, path] of [
      ["GET", `/chats/${theirs}`],
      ["GET", `/chats/${theirs}/messages`],
      ["POST", `/chats/${theirs}/read`],
    ] as const) {
      const res = await call(t.w, method, path, method === "POST" ? { seq: 1 } : undefined);
      expect(res.statusCode).toBe(404);
    }
    expect((await send(t.w, theirs, { text: "x" })).statusCode).toBe(404);
    // The observer is refused before anything is read.
    expect((await call(t.observer, "GET", `/chats/${theirs}/messages`)).statusCode).toBe(403);
    // A project the admin does not see.
    expect((await call(t.pa, "GET", "/chats", undefined, B.project)).statusCode).toBe(404);
  });
});

describe("a move to another supervisor (В1) and a closed direct chat (В2)", () => {
  test("W leaves the old team chat and its history, sees the whole history of the new one", async () => {
    const oldTeam = await chatOf(t.w, "team");
    const newTeam = await chatOf(t.w2, "team");
    await send(t.s2, newTeam.id, { text: "До перевода" });
    const direct = (await call(t.w, "POST", "/direct-chats", { user_id: S })).json().id as string;

    expect((await moveTo(W, PEOPLE.s2.id)).statusCode).toBe(200);
    const kinds = (await chats(t.w)).chats.map((c) => c.id);
    expect(kinds).not.toContain(oldTeam.id);
    expect(kinds).toContain(newTeam.id);
    expect((await call(t.w, "GET", `/chats/${oldTeam.id}/messages`)).statusCode).toBe(404);
    const history = (await call(t.w, "GET", `/chats/${newTeam.id}/messages`)).json();
    expect(history.messages.map((m: { text: string }) => m.text)).toContain("До перевода");
    // Joining reads up to the last message: no flood of unread.
    expect((await chats(t.w)).chats.find((c) => c.id === newTeam.id)?.unread_count).toBe(0);

    // В2: the direct chat with the old supervisor stays readable and closed for writing.
    const closed = (await chats(t.w)).chats.find((c) => c.id === direct);
    expect(closed?.can_write).toBe(false);
    expect((await send(t.w, direct, { text: "x" })).json().code).toBe("read_only");
    expect((await send(t.s, direct, { text: "x" })).json().code).toBe("read_only");
    expect((await call(t.w, "GET", `/chats/${direct}/messages`)).statusCode).toBe(200);

    // Back: the same row, the whole history again, the direct chat open.
    expect((await moveTo(W, S)).statusCode).toBe(200);
    expect((await chats(t.w)).chats.map((c) => c.id)).toContain(oldTeam.id);
    expect(
      (await call(t.w, "GET", `/chats/${oldTeam.id}/messages`)).json().messages.length,
    ).toBeGreaterThan(0);
    expect((await chats(t.w)).chats.find((c) => c.id === direct)?.can_write).toBe(true);
  });

  test("a supervisor who stops being one: the team chat is archived, the team moves on", async () => {
    const team = await chatOf(t.s2, "team");
    const res = await h.app.inject({
      method: "PATCH",
      url: `${ADMIN}/projects/${P}/users/${PEOPLE.s2.id}`,
      headers: { authorization: `Bearer ${t.pa}` },
      payload: { role: "field_worker" },
    });
    expect(res.statusCode).toBe(200);
    expect((await chats(t.w2)).chats.map((c) => c.id)).not.toContain(team.id);
    const rows = await query(h.db.ownerUrl, "SELECT archived_at FROM chat WHERE id = $1", [
      team.id,
    ]);
    expect(rows[0]?.archived_at).not.toBeNull();
  });
});

describe("off and on again (C-7)", () => {
  test("off: 403 and the messages stay; on: everything is back", async () => {
    const team = await chatOf(t.w, "team");
    const before = (await call(t.w, "GET", `/chats/${team.id}/messages`)).json().messages.length;
    expect((await setMessenger(false)).json().messenger_enabled).toBe(false);
    for (const token of [t.w, t.pa]) {
      expect((await call(token, "GET", "/chats")).json().code).toBe("messenger_disabled");
    }
    expect((await send(t.w, team.id, { text: "x" })).json().code).toBe("messenger_disabled");
    expect((await setMessenger(true)).statusCode).toBe(200);
    const after = (await call(t.w, "GET", `/chats/${team.id}/messages`)).json().messages.length;
    expect(after).toBe(before);
  });
});

describe("team chats and «Announcements» turned off (ADR-0111)", () => {
  const flags = (body: object) =>
    h.app.inject({
      method: "PUT",
      url: `${ADMIN}/projects/${P}/messenger-settings`,
      headers: { authorization: `Bearer ${t.pa}` },
      payload: body,
    });

  test("off: gone from every list, its routes 404, the rest works; on: back with its messages", async () => {
    const team = await chatOf(t.w, "team");
    const announcements = await chatOf(t.w, "announcements");
    const id = randomUUID();
    expect((await send(t.w, team.id, { text: "До выключения" }, id)).statusCode).toBe(201);
    expect((await send(t.pa, announcements.id, { text: "Всем" })).statusCode).toBe(201);
    const before = (await call(t.s, "GET", `/chats/${team.id}/messages`)).json().messages.length;
    // The supervisor has «До выключения» unread in the team chat: the total drops with it.
    const unreadBefore = (await chats(t.s)).unread_total;
    const teamUnread = (await chatOf(t.s, "team", (c) => c.supervisor?.id === S)).unread_count;
    expect(teamUnread).toBeGreaterThan(0);

    expect((await flags({ team_chats_enabled: false })).statusCode).toBe(200);
    for (const token of [t.w, t.s, t.sAdmin]) {
      expect((await chats(token)).chats.map((c) => c.kind)).not.toContain("team");
    }
    expect((await chats(t.w)).chats.map((c) => c.kind)).toContain("announcements");
    expect((await chats(t.s)).unread_total).toBe(unreadBefore - teamUnread);
    for (const [method, path, body] of [
      ["GET", `/chats/${team.id}`],
      ["GET", `/chats/${team.id}/messages`],
      ["POST", `/chats/${team.id}/read`, { seq: 1 }],
      ["PUT", `/chats/${team.id}/messages/${randomUUID()}`, { text: "x" }],
      // A repeat of a message sent before answers nothing either.
      ["PUT", `/chats/${team.id}/messages/${id}`, { text: "До выключения" }],
      ["DELETE", `/chats/${team.id}/messages/${id}`],
      ["POST", `/chats/${team.id}/members`, { user_ids: [PEOPLE.w3.id] }],
      ["DELETE", `/chats/${team.id}/members/${W}`],
    ] as const) {
      expect((await call(t.w, method, path, body)).statusCode, `${method} ${path}`).toBe(404);
    }
    const direct = await call(t.w, "POST", "/direct-chats", { user_id: S });
    expect(direct.statusCode).toBeLessThan(300);

    expect((await flags({ announcements_enabled: false })).statusCode).toBe(200);
    for (const token of [t.w, t.pa]) {
      expect((await chats(token)).chats.map((c) => c.kind)).not.toContain("announcements");
    }
    expect((await send(t.pa, announcements.id, { text: "Ещё" })).statusCode).toBe(404);

    expect(
      (await flags({ team_chats_enabled: true, announcements_enabled: true })).statusCode,
    ).toBe(200);
    expect((await chatOf(t.w, "team")).id).toBe(team.id);
    expect((await chatOf(t.pa, "announcements")).id).toBe(announcements.id);
    const after = (await call(t.s, "GET", `/chats/${team.id}/messages`)).json().messages.length;
    expect(after).toBe(before);
  });
});
