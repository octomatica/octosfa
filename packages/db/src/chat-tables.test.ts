// Tables of the messenger (task M.2, ADR-0100 п. 3, 7, 8, ADR-0101, migration 0039): the project
// settings, the kinds of chats, numbering of messages, text and attachment limits and what sfa_app
// may change. Isolation (C-6) and grants are covered table by table in isolation.test.ts and
// platform.test.ts, the erasure list in erasure.test.ts.
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { A, A2, migratedDatabase, ownerQuery, rejectionCode, SUPERVISOR_A } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
afterAll(() => app.close());

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: A.user };
const inA = (statement: ReturnType<typeof sql>) =>
  app.withContext(ctxA, (tx) => tx.execute(statement));

/** Rows of gate/seed.sql. */
const ROWS = {
  teamChatA: "0a000000-0000-4000-8000-000000000161",
  messageA: "0a000000-0000-4000-8000-000000000164",
  replyA: "0a000000-0000-4000-8000-000000000165",
  groupA2: "0a000000-0000-4000-8000-000000000171",
  messageA2: "0a000000-0000-4000-8000-000000000173",
};

const newGroup = async () => {
  const id = randomUUID();
  await inA(sql`INSERT INTO chat (id, tenant_id, project_id, kind, title, created_by)
    VALUES (${id}, ${A.tenant}, ${A.project}, 'group', 'Group', ${A.user})`);
  return id;
};

/** Sends a message the way the service will: the next number comes from the chat row. */
const send = (chatId: string, text = "Hi", replyTo: string | null = null) =>
  app.withContext(ctxA, async (tx) => {
    const id = randomUUID();
    await tx.execute(sql`WITH n AS (
        UPDATE chat SET last_seq = last_seq + 1, last_message_at = now() WHERE id = ${chatId}
        RETURNING last_seq)
      INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, text,
                                reply_to_id, expires_at)
      SELECT ${id}, ${A.tenant}, ${A.project}, ${chatId}, n.last_seq, ${A.user}, ${text},
             ${replyTo}::uuid, now() + interval '12 months' FROM n`);
    return id;
  });

const insertMessage = (chatId: string, seq: number, text = "Hi") =>
  inA(sql`INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, text, expires_at)
    VALUES (${randomUUID()}, ${A.tenant}, ${A.project}, ${chatId}, ${seq}, ${A.user}, ${text},
            now() + interval '12 months')`);

const attach = (
  chatId: string,
  messageId: string | null,
  position: number | null,
  key = `${A.project}/chat/${chatId}/${randomUUID()}.jpg`,
  size = 1000,
) =>
  inA(sql`INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, message_id, position,
      kind, storage_key, content_type, size_bytes, file_name, expires_at)
    VALUES (${randomUUID()}, ${A.tenant}, ${A.project}, ${chatId}, ${messageId}, ${position},
      'photo', ${key}, 'image/jpeg', ${size}, 'photo.jpg', now() + interval '3 months')`);

describe("project settings (ADR-0100 п. 7, 8)", () => {
  test("a new project has the messenger off, team chats and «Announcements» on, keeps chats 12 months, media 3", async () => {
    const [p] = await q(
      `INSERT INTO project (tenant_id, name, timezone) VALUES ($1, 'Chats', 'Europe/Warsaw')
       RETURNING messenger_enabled, chat_retention_months, chat_media_retention_months,
                 chat_team_enabled, chat_announcements_enabled`,
      [A.tenant],
    );
    expect(p).toEqual({
      messenger_enabled: false,
      chat_retention_months: 12,
      chat_media_retention_months: 3,
      chat_team_enabled: true,
      chat_announcements_enabled: true,
    });
  });

  test("retention is 1–120 months, media never longer than messages", async () => {
    const set = (chat: number, media: number) =>
      inA(sql`UPDATE project SET chat_retention_months = ${chat},
                chat_media_retention_months = ${media} WHERE id = ${A.project}`);
    for (const [chat, media] of [
      [0, 1],
      [121, 3],
      [12, 0],
      [6, 7],
    ] as const)
      expect(await rejectionCode(set(chat, media))).toBe("23514");
    await set(120, 120);
    await set(1, 1);
    await set(12, 3);
  });
});

describe("chat", () => {
  test("a group has a title and an author; other kinds have no title", async () => {
    const insert = (kind: string, title: string | null, createdBy: string | null) =>
      inA(sql`INSERT INTO chat (tenant_id, project_id, kind, title, created_by)
        VALUES (${A.tenant}, ${A.project}, ${kind}::chat_kind, ${title}, ${createdBy})`);
    expect(await rejectionCode(insert("group", null, A.user))).toBe("23514");
    expect(await rejectionCode(insert("group", "  ", A.user))).toBe("23514");
    expect(await rejectionCode(insert("group", "x".repeat(101), A.user))).toBe("23514");
    expect(await rejectionCode(insert("group", "Group", null))).toBe("23514");
    expect(await rejectionCode(insert("announcements", "News", null))).toBe("23514");
    // Made by the server: no author.
    expect(await rejectionCode(insert("announcements", null, A.user))).toBe("23514");
  });

  test("one «Announcements» per project", async () => {
    const insert = () =>
      inA(sql`INSERT INTO chat (tenant_id, project_id, kind)
        VALUES (${A.tenant}, ${A.project}, 'announcements')`);
    await insert();
    expect(await rejectionCode(insert())).toBe("23505");
  });

  test("one team chat per supervisor, and only a team chat has one", async () => {
    const insert = (kind: string) =>
      inA(sql`INSERT INTO chat (tenant_id, project_id, kind, team_supervisor_id)
        VALUES (${A.tenant}, ${A.project}, ${kind}::chat_kind, ${SUPERVISOR_A})`);
    // gate/seed.sql has the team chat of Supervisor A.
    expect(await rejectionCode(insert("team"))).toBe("23505");
    expect(await rejectionCode(insert("announcements"))).toBe("23514");
    expect(
      await rejectionCode(
        inA(sql`INSERT INTO chat (tenant_id, project_id, kind)
          VALUES (${A.tenant}, ${A.project}, 'team')`),
      ),
    ).toBe("23514");
  });

  test("a direct chat is one per pair, the smaller id first", async () => {
    const insert = (a: string | null, b: string | null) =>
      inA(sql`INSERT INTO chat (tenant_id, project_id, kind, created_by, direct_user_a, direct_user_b)
        VALUES (${A.tenant}, ${A.project}, 'direct', ${A.user}, ${a}, ${b})`);
    const [low, high] = [A.user, SUPERVISOR_A].sort() as [string, string];
    expect(await rejectionCode(insert(high, low))).toBe("23514");
    expect(await rejectionCode(insert(low, null))).toBe("23514");
    expect(await rejectionCode(insert(low, low))).toBe("23514");
    await insert(low, high);
    expect(await rejectionCode(insert(low, high))).toBe("23505");
  });

  test("sfa_app archives a chat but never changes its kind or people, and deletes nothing", async () => {
    await inA(sql`UPDATE chat SET archived_at = now() WHERE id = ${ROWS.teamChatA}`);
    for (const statement of [
      sql`UPDATE chat SET kind = 'group' WHERE id = ${ROWS.teamChatA}`,
      sql`UPDATE chat SET team_supervisor_id = ${A.user} WHERE id = ${ROWS.teamChatA}`,
      sql`DELETE FROM chat WHERE id = ${ROWS.teamChatA}`,
      sql`DELETE FROM chat_member WHERE chat_id = ${ROWS.teamChatA}`,
      sql`DELETE FROM chat_message WHERE chat_id = ${ROWS.teamChatA}`,
      sql`DELETE FROM chat_attachment WHERE chat_id = ${ROWS.teamChatA}`,
    ])
      expect(await rejectionCode(inA(statement))).toBe("42501");
    await inA(sql`UPDATE chat SET archived_at = NULL WHERE id = ${ROWS.teamChatA}`);
  });
});

describe("chat_member", () => {
  test("one row per chat and person; it leaves, reads and rejoins, never moves", async () => {
    const chatId = await newGroup();
    const insert = () =>
      inA(sql`INSERT INTO chat_member (tenant_id, project_id, chat_id, user_id)
        VALUES (${A.tenant}, ${A.project}, ${chatId}, ${A.user})`);
    await insert();
    expect(await rejectionCode(insert())).toBe("23505");
    await inA(sql`UPDATE chat_member SET read_seq = 3, left_at = now()
      WHERE chat_id = ${chatId} AND user_id = ${A.user}`);
    await inA(sql`UPDATE chat_member SET left_at = NULL, joined_at = now()
      WHERE chat_id = ${chatId} AND user_id = ${A.user}`);
    expect(
      await rejectionCode(inA(sql`UPDATE chat_member SET read_seq = -1 WHERE chat_id = ${chatId}`)),
    ).toBe("23514");
    expect(
      await rejectionCode(
        inA(sql`UPDATE chat_member SET left_at = joined_at - interval '1 second'
          WHERE chat_id = ${chatId}`),
      ),
    ).toBe("23514");
    expect(
      await rejectionCode(
        inA(sql`UPDATE chat_member SET user_id = ${SUPERVISOR_A} WHERE chat_id = ${chatId}`),
      ),
    ).toBe("42501");
  });
});

describe("chat_message", () => {
  test("numbers come from the chat row without gaps; a number is unique in its chat", async () => {
    const chatId = await newGroup();
    await send(chatId);
    await send(chatId);
    const rows = await q<{ seq: string }>(
      "SELECT seq FROM chat_message WHERE chat_id = $1 ORDER BY seq",
      [chatId],
    );
    expect(rows.map((r) => Number(r.seq))).toEqual([1, 2]);
    expect(await rejectionCode(insertMessage(chatId, 2))).toBe("23505");
    expect(await rejectionCode(insertMessage(chatId, 0))).toBe("23514");
    // The same number in another chat is fine.
    await insertMessage(await newGroup(), 2);
  });

  test("text is up to 4000 characters", async () => {
    const chatId = await newGroup();
    await insertMessage(chatId, 1, "я".repeat(4000));
    expect(await rejectionCode(insertMessage(chatId, 2, "я".repeat(4001)))).toBe("23514");
  });

  test("a resent message (same id) is refused by its key", async () => {
    const chatId = await newGroup();
    const id = randomUUID();
    const insert = (seq: number) =>
      inA(sql`INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, expires_at)
        VALUES (${id}, ${A.tenant}, ${A.project}, ${chatId}, ${seq}, ${A.user}, now() + interval '1 day')`);
    await insert(1);
    expect(await rejectionCode(insert(2))).toBe("23505");
  });

  test("a reply points to a message of the same chat", async () => {
    await send(ROWS.teamChatA, "Reply", ROWS.messageA);
    expect(await rejectionCode(send(await newGroup(), "Reply", ROWS.messageA))).toBe("23503");
  });

  test("a card has both kind and id; a deleted message keeps no text or card", async () => {
    const chatId = await newGroup();
    const id = await send(chatId, "See the task");
    expect(
      await rejectionCode(inA(sql`UPDATE chat_message SET entity_kind = 'task' WHERE id = ${id}`)),
    ).toBe("23514");
    await inA(sql`UPDATE chat_message SET entity_kind = 'task', entity_id = ${randomUUID()}
      WHERE id = ${id}`);
    expect(
      await rejectionCode(inA(sql`UPDATE chat_message SET deleted_at = now() WHERE id = ${id}`)),
    ).toBe("23514");
    await inA(sql`UPDATE chat_message SET deleted_at = now(), text = '', entity_kind = NULL,
      entity_id = NULL WHERE id = ${id}`);
  });

  test("sfa_app never changes the author, the chat or the number", async () => {
    for (const statement of [
      sql`UPDATE chat_message SET author_id = ${SUPERVISOR_A} WHERE id = ${ROWS.replyA}`,
      sql`UPDATE chat_message SET seq = 10 WHERE id = ${ROWS.replyA}`,
      sql`UPDATE chat_message SET reply_to_id = NULL WHERE id = ${ROWS.replyA}`,
      sql`UPDATE chat_message SET created_at = now() WHERE id = ${ROWS.replyA}`,
    ])
      expect(await rejectionCode(inA(statement))).toBe("42501");
  });
});

describe("chat_attachment", () => {
  test("at most 10 per message, each place once", async () => {
    const chatId = await newGroup();
    const messageId = await send(chatId);
    for (let position = 0; position < 10; position++) await attach(chatId, messageId, position);
    expect(await rejectionCode(attach(chatId, messageId, 10))).toBe("23514");
    expect(await rejectionCode(attach(chatId, messageId, 0))).toBe("23505");
    expect(await rejectionCode(attach(chatId, messageId, null))).toBe("23514");
    expect(await rejectionCode(attach(chatId, null, 0))).toBe("23514");
  });

  test("an upload is attached to a message of its chat when the message is sent", async () => {
    const chatId = await newGroup();
    const id = randomUUID();
    await inA(sql`INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, kind,
        storage_key, content_type, size_bytes, file_name, expires_at)
      VALUES (${id}, ${A.tenant}, ${A.project}, ${chatId}, 'file',
        ${`${A.project}/chat/${chatId}/${id}.pdf`}, 'application/pdf', 20971520, 'a.pdf',
        now() + interval '3 months')`);
    await inA(sql`UPDATE chat_attachment SET uploaded_at = now() WHERE id = ${id}`);
    // A message of another chat is refused by the key.
    expect(
      await rejectionCode(
        inA(sql`UPDATE chat_attachment SET message_id = ${ROWS.messageA}, position = 0
          WHERE id = ${id}`),
      ),
    ).toBe("23503");
    const messageId = await send(chatId);
    await inA(sql`UPDATE chat_attachment SET message_id = ${messageId}, position = 0
      WHERE id = ${id}`);
    expect(
      await rejectionCode(inA(sql`UPDATE chat_attachment SET storage_key = 'x' WHERE id = ${id}`)),
    ).toBe("42501");
  });

  // ADR-0106 п. 1, 7: the worker marks the thumbnail of an uploaded photo; the uploader is fixed.
  test("a thumbnail only of an uploaded photo, the uploader never changes", async () => {
    const chatId = await newGroup();
    const id = randomUUID();
    await inA(sql`INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, kind,
        storage_key, content_type, size_bytes, file_name, created_by, expires_at)
      VALUES (${id}, ${A.tenant}, ${A.project}, ${chatId}, 'photo',
        ${`${A.project}/chat/${chatId}/${id}.jpg`}, 'image/jpeg', 1000, 'a.jpg', ${A.user},
        now() + interval '3 months')`);
    const mark = sql`UPDATE chat_attachment SET thumb_at = now() WHERE id = ${id}`;
    expect(await rejectionCode(inA(mark))).toBe("23514");
    await inA(sql`UPDATE chat_attachment SET uploaded_at = now() WHERE id = ${id}`);
    await inA(mark);
    expect(
      await rejectionCode(inA(sql`UPDATE chat_attachment SET created_by = NULL WHERE id = ${id}`)),
    ).toBe("42501");
    const file = randomUUID();
    await inA(sql`INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, kind,
        storage_key, content_type, size_bytes, file_name, uploaded_at, expires_at)
      VALUES (${file}, ${A.tenant}, ${A.project}, ${chatId}, 'file',
        ${`${A.project}/chat/${chatId}/${file}.pdf`}, 'application/pdf', 1000, 'a.pdf', now(),
        now() + interval '3 months')`);
    expect(
      await rejectionCode(inA(sql`UPDATE chat_attachment SET thumb_at = now() WHERE id = ${file}`)),
    ).toBe("23514");
  });

  test("the object lives under {project}/chat/, files up to 20 MB, a named file", async () => {
    const chatId = await newGroup();
    expect(await rejectionCode(attach(chatId, null, null, `${A2.project}/chat/x.jpg`))).toBe(
      "23514",
    );
    expect(await rejectionCode(attach(chatId, null, null, `${A.project}/2026/10/x.jpg`))).toBe(
      "23514",
    );
    expect(await rejectionCode(attach(chatId, null, null, undefined, 20 * 1024 * 1024 + 1))).toBe(
      "23514",
    );
    expect(await rejectionCode(attach(chatId, null, null, undefined, 0))).toBe("23514");
  });
});

// C-6 (SQL part): even when the code forgets its checks, project A writes nothing into project A2.
test("a message of project A cannot point into a chat of project A2", async () => {
  const insert =
    inA(sql`INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, expires_at)
    VALUES (${randomUUID()}, ${A.tenant}, ${A.project}, ${ROWS.groupA2}, 99, ${A.user}, now() + interval '1 day')`);
  // The key to the chat includes the project: a chat of another project is not found.
  expect(await rejectionCode(insert)).toBe("23503");
  const found = await inA(sql`SELECT id FROM chat_message WHERE id = ${ROWS.messageA2}`);
  expect(found.rows).toEqual([]);
});

// ADR-0101 п. 5: the erasure of a project (as the owner) may delete a message before its replies.
test("deleting a message sets its replies to no reply, nothing else", async () => {
  const chatId = await newGroup();
  const parent = await send(chatId, "Question");
  const reply = await send(chatId, "Answer", parent);
  await q("DELETE FROM chat_message WHERE id = $1", [parent]);
  const [row] = await q("SELECT text, reply_to_id, chat_id FROM chat_message WHERE id = $1", [
    reply,
  ]);
  expect(row).toEqual({ text: "Answer", reply_to_id: null, chat_id: chatId });
});
