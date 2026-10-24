// Tables of the messenger (ADR-0100 п. 3, ADR-0101): chats, members, messages. Everything runs in
// the caller's transaction of the sfa_app pool with the project in the context; RLS hides other
// projects, membership of a chat is checked by the service (ADR-0101 п. 8).
import {
  and,
  asc,
  chat,
  chatAttachment,
  chatMember,
  chatMessage,
  desc,
  eq,
  gt,
  isNull,
  sql,
  type Transaction,
} from "@sfa/db";
import { uuidArray } from "./roster.ts";

export type ChatKind = "direct" | "group" | "team" | "announcements";
export type EntityKind = "outlet" | "visit" | "task";

export interface ChatRow {
  id: string;
  kind: ChatKind;
  title: string | null;
  createdBy: string | null;
  teamSupervisorId: string | null;
  directUserA: string | null;
  directUserB: string | null;
  lastSeq: number;
  lastMessageAt: Date | null;
  archivedAt: Date | null;
  createdAt: Date;
}

export interface MessageRow {
  id: string;
  chatId: string;
  seq: number;
  authorId: string;
  text: string;
  replyToId: string | null;
  entityKind: EntityKind | null;
  entityId: string | null;
  createdAt: Date;
  deletedAt: Date | null;
}

/** The message a reply quotes. */
export interface ReplyRow {
  id: string;
  seq: number;
  authorId: string;
  text: string;
  deletedAt: Date | null;
}

export interface HistoryRow extends MessageRow {
  reply: ReplyRow | null;
}

/** A chat in the list of a member: their read mark, unread messages of others, the last one. */
export interface ChatListRow extends ChatRow {
  readSeq: number;
  unread: number;
  last: MessageRow | null;
}

export interface MemberRow {
  userId: string;
  readSeq: number;
}

const chatColumns = {
  id: chat.id,
  kind: chat.kind,
  title: chat.title,
  createdBy: chat.createdBy,
  teamSupervisorId: chat.teamSupervisorId,
  directUserA: chat.directUserA,
  directUserB: chat.directUserB,
  lastSeq: chat.lastSeq,
  lastMessageAt: chat.lastMessageAt,
  archivedAt: chat.archivedAt,
  createdAt: chat.createdAt,
};

const messageColumns = {
  id: chatMessage.id,
  chatId: chatMessage.chatId,
  seq: chatMessage.seq,
  authorId: chatMessage.authorId,
  text: chatMessage.text,
  replyToId: chatMessage.replyToId,
  entityKind: chatMessage.entityKind,
  entityId: chatMessage.entityId,
  createdAt: chatMessage.createdAt,
  deletedAt: chatMessage.deletedAt,
};

/** Chats the user is in now (not left), the latest message first, then the newest chat. */
export async function listChats(
  tx: Transaction,
  projectId: string,
  userId: string,
): Promise<ChatListRow[]> {
  const { rows } = await tx.execute<{
    id: string;
    kind: ChatKind;
    title: string | null;
    created_by: string | null;
    team_supervisor_id: string | null;
    direct_user_a: string | null;
    direct_user_b: string | null;
    last_seq: string;
    last_message_at: string | null;
    archived_at: string | null;
    created_at: string;
    read_seq: string;
    unread: string;
    m_id: string | null;
    m_seq: string | null;
    m_author_id: string | null;
    m_text: string | null;
    m_reply_to_id: string | null;
    m_entity_kind: EntityKind | null;
    m_entity_id: string | null;
    m_created_at: string | null;
    m_deleted_at: string | null;
  }>(sql`
    SELECT c.id, c.kind, c.title, c.created_by, c.team_supervisor_id, c.direct_user_a,
           c.direct_user_b, c.last_seq, c.last_message_at, c.archived_at, c.created_at,
           m.read_seq,
           (SELECT count(*) FROM chat_message u
             WHERE u.chat_id = c.id AND u.seq > m.read_seq AND u.author_id <> ${userId}
               AND u.deleted_at IS NULL) AS unread,
           l.id AS m_id, l.seq AS m_seq, l.author_id AS m_author_id, l.text AS m_text,
           l.reply_to_id AS m_reply_to_id, l.entity_kind AS m_entity_kind,
           l.entity_id AS m_entity_id, l.created_at AS m_created_at, l.deleted_at AS m_deleted_at
      FROM chat_member m
      JOIN chat c ON c.id = m.chat_id
      LEFT JOIN chat_message l ON l.chat_id = c.id AND l.seq = c.last_seq
     WHERE m.project_id = ${projectId} AND m.user_id = ${userId} AND m.left_at IS NULL
     ORDER BY c.last_message_at DESC NULLS LAST, c.created_at DESC, c.id`);
  const date = (v: string | null) => (v === null ? null : new Date(v));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    createdBy: r.created_by,
    teamSupervisorId: r.team_supervisor_id,
    directUserA: r.direct_user_a,
    directUserB: r.direct_user_b,
    lastSeq: Number(r.last_seq),
    lastMessageAt: date(r.last_message_at),
    archivedAt: date(r.archived_at),
    createdAt: new Date(r.created_at),
    readSeq: Number(r.read_seq),
    unread: Number(r.unread),
    last:
      r.m_id === null
        ? null
        : {
            id: r.m_id,
            chatId: r.id,
            seq: Number(r.m_seq),
            authorId: r.m_author_id ?? "",
            text: r.m_text ?? "",
            replyToId: r.m_reply_to_id,
            entityKind: r.m_entity_kind,
            entityId: r.m_entity_id,
            createdAt: new Date(r.m_created_at ?? 0),
            deletedAt: date(r.m_deleted_at),
          },
  }));
}

/** A chat of the project; with `lock`, its row stays locked until the end of `tx`. */
export async function findChat(
  tx: Transaction,
  chatId: string,
  options: { lock?: boolean } = {},
): Promise<ChatRow | undefined> {
  const query = tx.select(chatColumns).from(chat).where(eq(chat.id, chatId));
  const [row] = options.lock ? await query.for("update") : await query;
  return row;
}

/** The direct chat of a pair (ids in any order). */
export async function findDirect(
  tx: Transaction,
  projectId: string,
  a: string,
  b: string,
): Promise<ChatRow | undefined> {
  const [low, high] = a < b ? [a, b] : [b, a];
  const [row] = await tx
    .select(chatColumns)
    .from(chat)
    .where(
      and(
        eq(chat.projectId, projectId),
        eq(chat.kind, "direct"),
        eq(chat.directUserA, low),
        eq(chat.directUserB, high),
      ),
    );
  return row;
}

/** Current members of a chat (not left), deactivated accounts included. */
export function currentMembers(tx: Transaction, chatId: string): Promise<MemberRow[]> {
  return tx
    .select({ userId: chatMember.userId, readSeq: chatMember.readSeq })
    .from(chatMember)
    .where(and(eq(chatMember.chatId, chatId), isNull(chatMember.leftAt)))
    .orderBy(asc(chatMember.joinedAt), asc(chatMember.userId));
}

/** The user's row in a chat while they are in it; `undefined` — not a member, or left. */
export async function membership(
  tx: Transaction,
  chatId: string,
  userId: string,
): Promise<MemberRow | undefined> {
  const [row] = await tx
    .select({ userId: chatMember.userId, readSeq: chatMember.readSeq })
    .from(chatMember)
    .where(
      and(eq(chatMember.chatId, chatId), eq(chatMember.userId, userId), isNull(chatMember.leftAt)),
    );
  return row;
}

/**
 * Up to `limit` messages of a chat in `seq` order: after `after`, before `before`, or the latest
 * ones; one more is read to tell whether the page has more in its direction.
 */
export async function history(
  tx: Transaction,
  chatId: string,
  page: { before?: number | undefined; after?: number | undefined; limit: number },
): Promise<{ rows: HistoryRow[]; more: boolean }> {
  const reply = sql`
    (SELECT json_build_object('id', r.id, 'seq', r.seq, 'author_id', r.author_id, 'text', r.text,
                              'deleted_at', r.deleted_at)
       FROM chat_message r WHERE r.chat_id = ${chatMessage.chatId} AND r.id = ${chatMessage.replyToId})`;
  const forward = page.after !== undefined;
  const rows = await tx
    .select({
      ...messageColumns,
      reply: sql<{
        id: string;
        seq: number;
        author_id: string;
        text: string;
        deleted_at: string | null;
      } | null>`${reply}`,
    })
    .from(chatMessage)
    .where(
      and(
        eq(chatMessage.chatId, chatId),
        page.after !== undefined ? gt(chatMessage.seq, page.after) : undefined,
        page.before !== undefined ? sql`${chatMessage.seq} < ${page.before}` : undefined,
      ),
    )
    .orderBy(forward ? asc(chatMessage.seq) : desc(chatMessage.seq))
    .limit(page.limit + 1);
  const more = rows.length > page.limit;
  const kept = rows.slice(0, page.limit);
  if (!forward) kept.reverse();
  return {
    more,
    rows: kept.map(({ reply: r, ...m }) => ({
      ...m,
      reply:
        r === null
          ? null
          : {
              id: r.id,
              seq: Number(r.seq),
              authorId: r.author_id,
              text: r.text,
              deletedAt: r.deleted_at === null ? null : new Date(r.deleted_at),
            },
    })),
  };
}

/** One message of the project (RLS hides other projects); `undefined` — none. */
export async function findMessage(
  tx: Transaction,
  messageId: string,
): Promise<HistoryRow | undefined> {
  const [row] = await tx
    .select(messageColumns)
    .from(chatMessage)
    .where(eq(chatMessage.id, messageId));
  if (!row) return undefined;
  const reply = row.replyToId ? await findReply(tx, row.chatId, row.replyToId) : undefined;
  return { ...row, reply: reply ?? null };
}

/** A message of the chat to quote; `undefined` — not a message of this chat. */
export async function findReply(
  tx: Transaction,
  chatId: string,
  messageId: string,
): Promise<ReplyRow | undefined> {
  const [row] = await tx
    .select({
      id: chatMessage.id,
      seq: chatMessage.seq,
      authorId: chatMessage.authorId,
      text: chatMessage.text,
      deletedAt: chatMessage.deletedAt,
    })
    .from(chatMessage)
    .where(and(eq(chatMessage.chatId, chatId), eq(chatMessage.id, messageId)));
  return row;
}

/**
 * The number of the next message (ADR-0101 п. 1): the chat row is locked until the end of `tx`, so
 * sends into one chat follow each other and the numbers have no gaps.
 */
export async function nextSeq(tx: Transaction, chatId: string): Promise<number> {
  const [row] = await tx
    .update(chat)
    .set({ lastSeq: sql`${chat.lastSeq} + 1`, lastMessageAt: sql`now()`, updatedAt: sql`now()` })
    .where(eq(chat.id, chatId))
    .returning({ seq: chat.lastSeq });
  if (!row) throw new Error(`chat ${chatId} vanished`);
  return row.seq;
}

/** `false` — the id is taken (a message of this or another project). */
export async function insertMessage(
  tx: Transaction,
  m: {
    id: string;
    tenantId: string;
    projectId: string;
    chatId: string;
    seq: number;
    authorId: string;
    text: string;
    replyToId: string | null;
    entityKind: EntityKind | null;
    entityId: string | null;
    retentionMonths: number;
  },
): Promise<boolean> {
  const { retentionMonths, ...values } = m;
  const rows = await tx
    .insert(chatMessage)
    .values({ ...values, expiresAt: sql`now() + make_interval(months => ${retentionMonths})` })
    .onConflictDoNothing({ target: chatMessage.id })
    .returning({ id: chatMessage.id });
  return rows.length > 0;
}

/**
 * Deletion by the author (ADR-0100 п. 7): the text and the card go at once, the row stays; the
 * files of its attachments expire now, so the retention job deletes them.
 */
export async function clearMessage(tx: Transaction, messageId: string): Promise<void> {
  await tx
    .update(chatMessage)
    .set({ text: "", entityKind: null, entityId: null, deletedAt: sql`now()` })
    .where(and(eq(chatMessage.id, messageId), isNull(chatMessage.deletedAt)));
  await tx
    .update(chatAttachment)
    .set({ expiresAt: sql`now()` })
    .where(and(eq(chatAttachment.messageId, messageId), isNull(chatAttachment.deletedAt)));
}

/** Moves the read mark forward, never past the last message; returns the mark. */
export async function markRead(
  tx: Transaction,
  chatId: string,
  userId: string,
  seq: number,
): Promise<number> {
  const { rows } = await tx.execute<{ read_seq: string }>(sql`
    UPDATE chat_member m
       SET read_seq = GREATEST(m.read_seq, LEAST(${seq}::bigint, c.last_seq)), updated_at = now()
      FROM chat c
     WHERE c.id = m.chat_id AND m.chat_id = ${chatId} AND m.user_id = ${userId}
       AND m.left_at IS NULL
    RETURNING m.read_seq`);
  return Number(rows[0]?.read_seq ?? 0);
}

/** Unread messages of others in a chat after `readSeq`. */
export async function unreadCount(
  tx: Transaction,
  chatId: string,
  userId: string,
  readSeq: number,
): Promise<number> {
  const { rows } = await tx.execute<{ n: string }>(sql`
    SELECT count(*) AS n FROM chat_message
     WHERE chat_id = ${chatId} AND seq > ${readSeq} AND author_id <> ${userId}
       AND deleted_at IS NULL`);
  return Number(rows[0]?.n ?? 0);
}

/** A new direct chat or group; a direct chat of the pair made meanwhile — `undefined`. */
export async function insertChat(
  tx: Transaction,
  c: {
    tenantId: string;
    projectId: string;
    kind: "direct" | "group";
    title: string | null;
    createdBy: string;
    pair?: [string, string] | undefined;
  },
): Promise<string | undefined> {
  const [low, high] = c.pair ? (c.pair[0] < c.pair[1] ? c.pair : [c.pair[1], c.pair[0]]) : [];
  const rows = await tx
    .insert(chat)
    .values({
      tenantId: c.tenantId,
      projectId: c.projectId,
      kind: c.kind,
      title: c.title,
      createdBy: c.createdBy,
      directUserA: low ?? null,
      directUserB: high ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: chat.id });
  return rows[0]?.id;
}

/**
 * Puts people into a chat: a new row, or the old one back (`left_at` cleared) with the whole history
 * and the read mark at the last message.
 */
export async function joinChat(
  tx: Transaction,
  projectId: string,
  chatId: string,
  userIds: readonly string[],
): Promise<void> {
  if (userIds.length === 0) return;
  await tx.execute(sql`
    INSERT INTO chat_member (tenant_id, project_id, chat_id, user_id, read_seq)
    SELECT sfa_current_tenant_id(), ${projectId}, c.id, u, c.last_seq
      FROM chat c, unnest(${uuidArray(userIds)}) AS u
     WHERE c.id = ${chatId}
    ON CONFLICT (chat_id, user_id) DO UPDATE
      SET left_at = NULL, joined_at = now(), updated_at = now(),
          read_seq = GREATEST(chat_member.read_seq, EXCLUDED.read_seq)
      WHERE chat_member.left_at IS NOT NULL`);
}

/** The user leaves the chat; `false` — was not in it. */
export async function leaveChat(tx: Transaction, chatId: string, userId: string): Promise<boolean> {
  const rows = await tx
    .update(chatMember)
    .set({ leftAt: sql`now()`, updatedAt: sql`now()` })
    .where(
      and(eq(chatMember.chatId, chatId), eq(chatMember.userId, userId), isNull(chatMember.leftAt)),
    )
    .returning({ id: chatMember.id });
  return rows.length > 0;
}

// ---------------------------------------------------------------------------------------------
// Attachments (ADR-0106)

export type AttachmentKind = "photo" | "file";

export interface AttachmentRow {
  id: string;
  chatId: string;
  messageId: string | null;
  position: number | null;
  kind: AttachmentKind;
  storageKey: string;
  contentType: string;
  sizeBytes: number;
  fileName: string;
  createdBy: string | null;
  uploadedAt: Date | null;
  thumbAt: Date | null;
  expiresAt: Date;
  deletedAt: Date | null;
}

const attachmentColumns = {
  id: chatAttachment.id,
  chatId: chatAttachment.chatId,
  messageId: chatAttachment.messageId,
  position: chatAttachment.position,
  kind: chatAttachment.kind,
  storageKey: chatAttachment.storageKey,
  contentType: chatAttachment.contentType,
  sizeBytes: chatAttachment.sizeBytes,
  fileName: chatAttachment.fileName,
  createdBy: chatAttachment.createdBy,
  uploadedAt: chatAttachment.uploadedAt,
  thumbAt: chatAttachment.thumbAt,
  expiresAt: chatAttachment.expiresAt,
  deletedAt: chatAttachment.deletedAt,
};

/** One attachment of the project (RLS hides other projects); `undefined` — none. */
export async function findAttachment(
  tx: Transaction,
  attachmentId: string,
): Promise<AttachmentRow | undefined> {
  const [row] = await tx
    .select(attachmentColumns)
    .from(chatAttachment)
    .where(eq(chatAttachment.id, attachmentId));
  return row;
}

/** Attachments of the messages by message, in their places. */
export async function messageAttachments(
  tx: Transaction,
  messageIds: readonly string[],
): Promise<Map<string, AttachmentRow[]>> {
  const byMessage = new Map<string, AttachmentRow[]>();
  if (messageIds.length === 0) return byMessage;
  const rows = await tx
    .select(attachmentColumns)
    .from(chatAttachment)
    .where(sql`${chatAttachment.messageId} = ANY(${uuidArray(messageIds)})`)
    .orderBy(asc(chatAttachment.messageId), asc(chatAttachment.position));
  for (const row of rows) {
    const list = byMessage.get(row.messageId ?? "") ?? [];
    list.push(row);
    byMessage.set(row.messageId ?? "", list);
  }
  return byMessage;
}

/** An upload not sent lives this long, then retention deletes it (ADR-0106 п. 8). */
export const UNSENT_UPLOAD_DAYS = 7;

/** A new upload (ADR-0106 п. 1); `false` — the id is taken (this or another project). */
export async function insertAttachment(
  tx: Transaction,
  a: {
    id: string;
    tenantId: string;
    projectId: string;
    chatId: string;
    kind: AttachmentKind;
    storageKey: string;
    contentType: string;
    sizeBytes: number;
    fileName: string;
    createdBy: string;
  },
): Promise<boolean> {
  const rows = await tx
    .insert(chatAttachment)
    .values({ ...a, expiresAt: sql`now() + make_interval(days => ${UNSENT_UPLOAD_DAYS})` })
    // Any unique key, not only the id: a repeat at the same time may meet the storage key first.
    .onConflictDoNothing()
    .returning({ id: chatAttachment.id });
  return rows.length > 0;
}

/** The object is in the bucket; the first time stays. */
export async function markUploaded(tx: Transaction, attachmentId: string): Promise<void> {
  await tx
    .update(chatAttachment)
    .set({ uploadedAt: sql`coalesce(${chatAttachment.uploadedAt}, now())` })
    .where(eq(chatAttachment.id, attachmentId));
}

/**
 * Puts the uploads into a sent message in the order given (ADR-0101 п. 6): from now on they live
 * the media term of the project, never longer than the message (ADR-0106 п. 5). Only free uploads
 * of the author in the message's chat: a send that attached one meanwhile wins, and the number of
 * rows attached tells the caller (fewer than asked — roll back).
 */
export async function attachToMessage(
  tx: Transaction,
  messageId: string,
  attachmentIds: readonly string[],
  mediaRetentionMonths: number,
): Promise<number> {
  if (attachmentIds.length === 0) return 0;
  const { rows } = await tx.execute<{ id: string }>(sql`
    UPDATE chat_attachment a
       SET message_id = ${messageId}, position = u.ord - 1,
           expires_at = LEAST(now() + make_interval(months => ${mediaRetentionMonths}), m.expires_at)
      FROM unnest(${uuidArray(attachmentIds)}) WITH ORDINALITY AS u(id, ord), chat_message m
     WHERE a.id = u.id AND m.id = ${messageId} AND a.message_id IS NULL
       AND a.chat_id = m.chat_id AND a.created_by = m.author_id AND a.uploaded_at IS NOT NULL
       AND a.deleted_at IS NULL
    RETURNING a.id`);
  return rows.length;
}
