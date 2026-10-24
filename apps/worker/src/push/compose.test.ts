// The composer (task P.4, ADR-0116 п. 5–6, ADR-0118, scenarios P-1–P-4, P-6, P-8) against
// Postgres: who gets a push of a task, a chat message and «Announcements», the texts of В2 in the
// language of the device, the switches of В3; the data of every message passes the contract.
import { randomUUID } from "node:crypto";
import { pushDataSchema } from "@sfa/config";
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  addTask,
  createWorld,
  migratedDatabase,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { type FakeFcm, startFakeFcm } from "../../test/fcm.ts";
import { composePush } from "./compose.ts";
import { createFcmClient } from "./fcm.ts";
import type { PushDevice, PushJob } from "./message.ts";
import { deliver } from "./queue.ts";
import { preview } from "./texts.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let a: World;
let b: World;
/** An observer of the client in project A: never in the messenger. */
let observer: string;

beforeAll(async () => {
  db = await migratedDatabase();
  app = createAppDatabase({ connectionString: db.appUrl, max: 4 });
  a = await createWorld(db.ownerUrl, "Compose A");
  b = await createWorld(db.ownerUrl, "Compose B");
  observer = randomUUID();
  await query(db.ownerUrl, `INSERT INTO "user" (id, email, name) VALUES ($1, $2, 'Observer')`, [
    observer,
    `${observer}@example.test`,
  ]);
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'observer')`,
    [a.tenant, a.project, observer],
  );
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  for (const table of ["chat_attachment", "chat_message", "chat_member", "chat"]) {
    await query(db.ownerUrl, `DELETE FROM ${table}`);
  }
  await query(
    db.ownerUrl,
    `UPDATE project SET messenger_enabled = true, chat_team_enabled = true,
                        chat_announcements_enabled = true`,
  );
});

const job = (w: World, over: Partial<PushJob> = {}): PushJob => ({
  tenantId: w.tenant,
  projectId: w.project,
  outboxId: "1",
  kind: "sync",
  entityId: null,
  userId: w.worker,
  createdAt: new Date().toISOString(),
  ...over,
});
const device = (over: Partial<PushDevice> = {}): PushDevice => ({
  deviceId: randomUUID(),
  userId: a.worker,
  token: "t",
  platform: "android",
  locale: "ru",
  prefs: {},
  ...over,
});
/** What a job sends to `d`, read in the context of `ctx` (the project of the job by default). */
async function compose(j: PushJob, d: PushDevice = device({ userId: j.userId }), ctx?: World) {
  const c = ctx ?? { ctx: { tenantId: j.tenantId, projectId: j.projectId } };
  const build = await app.withContext(c.ctx, (tx) => composePush(tx, j), {
    accessMode: "read only",
  });
  const message = build?.(d);
  if (message) expect(pushDataSchema.safeParse(message.data).success).toBe(true);
  return message;
}

type ChatKind = "direct" | "group" | "team" | "announcements";

/** A chat of project `w` with `members`; returns its id. */
async function addChat(w: World, kind: ChatKind, members: string[], title?: string) {
  const id = randomUUID();
  const [x, y] = [...members].sort();
  await query(
    db.ownerUrl,
    `INSERT INTO chat (id, tenant_id, project_id, kind, title, created_by, team_supervisor_id,
                       direct_user_a, direct_user_b)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      w.tenant,
      w.project,
      kind,
      kind === "group" ? (title ?? "Shift") : null,
      kind === "direct" || kind === "group" ? members[0] : null,
      kind === "team" ? w.supervisor : null,
      kind === "direct" ? x : null,
      kind === "direct" ? y : null,
    ],
  );
  for (const user of members) {
    await query(
      db.ownerUrl,
      `INSERT INTO chat_member (tenant_id, project_id, chat_id, user_id) VALUES ($1, $2, $3, $4)`,
      [w.tenant, w.project, id, user],
    );
  }
  return id;
}

let seq = 0;
/** A message of `author` in `chat`; returns its id. */
async function addMessage(
  w: World,
  chat: string,
  author: string,
  text: string,
  extra: { attachment?: { kind: "photo" | "file"; name: string }; card?: "outlet" } = {},
) {
  const id = randomUUID();
  seq += 1;
  await query(
    db.ownerUrl,
    `INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, text,
                               entity_kind, entity_id, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() + interval '1 year')`,
    [
      id,
      w.tenant,
      w.project,
      chat,
      seq,
      author,
      text,
      extra.card ?? null,
      extra.card ? w.outlet : null,
    ],
  );
  if (extra.attachment) {
    await query(
      db.ownerUrl,
      `INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, message_id, position, kind,
                                    storage_key, content_type, size_bytes, file_name, created_by,
                                    uploaded_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8, 10, $9, $10, now(), now() + interval '1 month')`,
      [
        randomUUID(),
        w.tenant,
        w.project,
        chat,
        id,
        extra.attachment.kind,
        `${w.project}/chat/${randomUUID()}`,
        extra.attachment.kind === "photo" ? "image/jpeg" : "application/pdf",
        extra.attachment.name,
        author,
      ],
    );
  }
  return id;
}

const chatJob = (w: World, message: string, userId: string, kind = "chat.message") =>
  job(w, { kind: kind as PushJob["kind"], entityId: message, userId });

describe("task.assigned", () => {
  test("«Новая задача», «<точка>: <текст>»; it also asks for a sync (P-1)", async () => {
    const task = await addTask(db.ownerUrl, a, new Date().toISOString(), "2099-01-01");
    const j = job(a, { kind: "task.assigned", entityId: task });
    const message = await compose(j);
    expect(message).toMatchObject({
      notification: { title: "Новая задача", body: "Shop O1: Check the display" },
      data: { type: "task.assigned", project_id: a.project, task_id: task, sync: "1" },
      android: { priority: "HIGH", notification: { channel_id: "tasks" } },
      apns: {
        headers: { "apns-push-type": "alert", "apns-priority": "10" },
        payload: { aps: { sound: "default", "content-available": 1 } },
      },
    });
    expect((await compose(j, device({ locale: "en" })))?.notification?.title).toBe("New task");
  });

  test("«Задачи» off: only the silent sync (P-4)", async () => {
    const task = await addTask(db.ownerUrl, a, new Date().toISOString(), "2099-01-01");
    const message = await compose(
      job(a, { kind: "task.assigned", entityId: task }),
      device({ prefs: { tasks: false, chat_messages: true } }),
    );
    expect(message?.notification).toBeUndefined();
    expect(message?.data).toEqual({ type: "sync", project_id: a.project });
  });

  test("a cancelled task, another assignee, another project: nothing", async () => {
    const task = await addTask(db.ownerUrl, a, new Date().toISOString(), "2099-01-01");
    const j = job(a, { kind: "task.assigned", entityId: task });
    expect(await compose({ ...j, userId: a.supervisor })).toBeUndefined();
    // A job of project B naming a task of A finds nothing under RLS (P-8).
    expect(await compose({ ...j, tenantId: b.tenant, projectId: b.project })).toBeUndefined();
    await query(
      db.ownerUrl,
      `UPDATE visit_task SET status = 'cancelled', cancelled_at = now() WHERE id = $1`,
      [task],
    );
    expect(await compose(j)).toBeUndefined();
  });
});

describe("chat.message", () => {
  test("a direct chat: «<автор>» and the text; grouped by the chat (P-2)", async () => {
    const chat = await addChat(a, "direct", [a.supervisor, a.worker]);
    const message = await addMessage(a, chat, a.supervisor, "  Привет!\nКак дела?  ");
    expect(await compose(chatJob(a, message, a.worker))).toMatchObject({
      notification: { title: "Supervisor Compose A", body: "Привет! Как дела?" },
      data: { type: "chat.message", project_id: a.project, chat_id: chat, message_id: message },
      android: { priority: "HIGH", notification: { channel_id: "messages", tag: chat } },
      apns: {
        headers: { "apns-collapse-id": chat },
        payload: { aps: { "thread-id": chat } },
      },
    });
  });

  test("a group and a team chat: «<автор> · <чат>»", async () => {
    const group = await addChat(a, "group", [a.supervisor, a.worker], "Утро");
    const team = await addChat(a, "team", [a.supervisor, a.worker]);
    const inGroup = await addMessage(a, group, a.supervisor, "Сбор в 9");
    const inTeam = await addMessage(a, team, a.supervisor, "План готов");
    expect((await compose(chatJob(a, inGroup, a.worker)))?.notification?.title).toBe(
      "Supervisor Compose A · Утро",
    );
    expect((await compose(chatJob(a, inTeam, a.worker)))?.notification?.title).toBe(
      "Supervisor Compose A · Команда",
    );
    const en = await compose(chatJob(a, inTeam, a.worker), device({ locale: "en" }));
    expect(en?.notification?.title).toBe("Supervisor Compose A · Team");
  });

  test("no text: the photo, the file, the card (В2)", async () => {
    const chat = await addChat(a, "direct", [a.supervisor, a.worker]);
    const photo = await addMessage(a, chat, a.supervisor, "", {
      attachment: { kind: "photo", name: "IMG_1.jpg" },
    });
    const file = await addMessage(a, chat, a.supervisor, "", {
      attachment: { kind: "file", name: "Отчёт.pdf" },
    });
    const card = await addMessage(a, chat, a.supervisor, "", { card: "outlet" });
    const withText = await addMessage(a, chat, a.supervisor, "Смотри", {
      attachment: { kind: "photo", name: "IMG_2.jpg" },
    });
    const bodyOf = async (id: string, locale: "en" | "ru" = "ru") =>
      (await compose(chatJob(a, id, a.worker), device({ locale })))?.notification?.body;
    expect(await bodyOf(photo)).toBe("📷 Фото");
    expect(await bodyOf(photo, "en")).toBe("📷 Photo");
    expect(await bodyOf(file)).toBe("📎 Отчёт.pdf");
    expect(await bodyOf(card)).toBe("Точка");
    expect(await bodyOf(withText)).toBe("Смотри");
  });

  test("the author, someone who left, an observer, a deleted message: nothing", async () => {
    const chat = await addChat(a, "group", [a.supervisor, a.worker, a.admin, observer]);
    const message = await addMessage(a, chat, a.supervisor, "Hi");
    expect(await compose(chatJob(a, message, a.supervisor))).toBeUndefined();
    expect(await compose(chatJob(a, message, observer))).toBeUndefined();
    expect(await compose(chatJob(a, message, a.admin))).toBeDefined();
    await query(
      db.ownerUrl,
      `UPDATE chat_member SET left_at = now() WHERE chat_id = $1 AND user_id = $2`,
      [chat, a.admin],
    );
    expect(await compose(chatJob(a, message, a.admin))).toBeUndefined();
    await query(
      db.ownerUrl,
      `UPDATE chat_message SET text = '', deleted_at = now() WHERE id = $1`,
      [message],
    );
    expect(await compose(chatJob(a, message, a.worker))).toBeUndefined();
  });

  test("the messenger off, the team chats off; the kind must match the chat (P-6)", async () => {
    const team = await addChat(a, "team", [a.supervisor, a.worker]);
    const message = await addMessage(a, team, a.supervisor, "Hi");
    expect(await compose(chatJob(a, message, a.worker, "chat.announcement"))).toBeUndefined();
    await query(db.ownerUrl, `UPDATE project SET chat_team_enabled = false WHERE id = $1`, [
      a.project,
    ]);
    expect(await compose(chatJob(a, message, a.worker))).toBeUndefined();
    await query(
      db.ownerUrl,
      `UPDATE project SET chat_team_enabled = true, messenger_enabled = false WHERE id = $1`,
      [a.project],
    );
    expect(await compose(chatJob(a, message, a.worker))).toBeUndefined();
  });

  test("«Сообщения в чатах» off: nothing (P-3)", async () => {
    const chat = await addChat(a, "direct", [a.supervisor, a.worker]);
    const message = await addMessage(a, chat, a.supervisor, "Hi");
    const off = device({ prefs: { chat_messages: false } });
    expect(await compose(chatJob(a, message, a.worker), off)).toBeUndefined();
  });

  test("a message of another project: nothing (P-8)", async () => {
    const chat = await addChat(b, "direct", [b.supervisor, b.worker]);
    const message = await addMessage(b, chat, b.supervisor, "Hi");
    expect(
      await compose(chatJob(b, message, b.worker), undefined, { ...a, ctx: a.ctx }),
    ).toBeUndefined();
  });
});

describe("chat.announcement", () => {
  test("«Объявления» and the text; «Сообщения в чатах» off still gets it (P-3)", async () => {
    const chat = await addChat(a, "announcements", [a.admin, a.supervisor, a.worker]);
    const message = await addMessage(a, chat, a.admin, "Завтра инвентаризация");
    const j = chatJob(a, message, a.worker, "chat.announcement");
    const off = device({ prefs: { chat_messages: false } });
    expect(await compose(j, off)).toMatchObject({
      notification: { title: "Объявления", body: "Завтра инвентаризация" },
      data: { type: "chat.announcement", chat_id: chat, message_id: message },
      android: { notification: { channel_id: "announcements", tag: chat } },
    });
    expect((await compose(j, device({ locale: "en" })))?.notification?.title).toBe("Announcements");
    expect(await compose(chatJob(a, message, a.worker))).toBeUndefined();
    await query(
      db.ownerUrl,
      `UPDATE project SET chat_announcements_enabled = false WHERE id = $1`,
      [a.project],
    );
    expect(await compose(j)).toBeUndefined();
  });
});

describe("sync and texts", () => {
  test("sync is the same silent message for every device", async () => {
    const message = await compose(
      job(a),
      device({ prefs: { tasks: false, chat_messages: false } }),
    );
    expect(message).toMatchObject({
      data: { type: "sync", project_id: a.project },
      android: { priority: "NORMAL" },
    });
    expect(message?.notification).toBeUndefined();
  });

  test("a preview is one line of at most 100 characters; an emoji is not cut", () => {
    expect(preview("a\n\n b\t c ")).toBe("a b c");
    const long = preview(`${"x".repeat(97)}😀😀😀😀`);
    expect([...long]).toHaveLength(100);
    expect(long.endsWith("😀…")).toBe(true);
    expect(preview("y".repeat(100))).toBe("y".repeat(100));
  });
});

describe("deliver", () => {
  let fake: FakeFcm;
  beforeAll(async () => {
    fake = await startFakeFcm();
  });
  afterAll(async () => {
    await fake?.stop();
  });

  test("a visible push reaches FCM with the notification and the data", async () => {
    await query(db.ownerUrl, "DELETE FROM auth_session");
    await query(db.ownerUrl, "DELETE FROM device");
    const [row] = await query<{ id: string }>(
      db.ownerUrl,
      `INSERT INTO device (user_id, client_device_id, model, os_version, app_version, push_token,
                           push_platform, push_locale, push_token_updated_at)
       VALUES ($1, $2, 'iPhone', 'iOS 18', '1.3.0', 'ios-token', 'ios', 'en', now()) RETURNING id`,
      [a.worker, randomUUID()],
    );
    await query(
      db.ownerUrl,
      `INSERT INTO auth_session (user_id, app, device_id) VALUES ($1, 'mobile', $2)`,
      [a.worker, row?.id],
    );
    const task = await addTask(db.ownerUrl, a, new Date().toISOString(), "2099-01-01");
    const fcm = createFcmClient(fake.account, { endpoint: fake.url });
    const result = await deliver(
      { db: app, fcm, compose: composePush },
      job(a, { kind: "task.assigned", entityId: task }),
    );
    expect(result).toMatchObject({ sent: [row?.id] });
    expect(fake.requests[0]?.message).toMatchObject({
      token: "ios-token",
      notification: { title: "New task", body: "Shop O1: Check the display" },
      data: { type: "task.assigned", task_id: task },
    });
  });
});
