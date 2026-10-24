// The messenger (task M.3, ADR-0100 п. 4, 5, 8, ADR-0102): the chat list, history by number,
// idempotent sending, deletion of one's own message, read marks, direct chats and groups. Every
// request checks the switch of the project and who talks to whom; RLS only separates projects
// (ADR-0101 п. 8). Results are plain values; routes.ts turns them into HTTP responses.
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { type CurrentUser, type MembershipRole, mobileContext } from "../auth/index.ts";
import type { AdminProjectScope, OrgStructure, ProjectSettings } from "../projects/index.ts";
import { publish } from "./events.ts";
import {
  type ChatListRow,
  type ChatRow,
  clearMessage,
  currentMembers,
  type EntityKind,
  findChat,
  findDirect,
  findMessage,
  findReply,
  type HistoryRow,
  history,
  insertChat,
  insertMessage,
  joinChat,
  leaveChat,
  listChats,
  type MemberRow,
  markRead,
  membership,
  nextSeq,
  unreadCount,
} from "./repository.ts";
import {
  type ChatFlags,
  contacts,
  makesGroups,
  mayAddToGroup,
  mayTalk,
  Org,
  type Person,
  shown,
  takesPart,
} from "./rules.ts";

/** Machine codes of a refused request (`ChatForbidden`, `ChatRejected`). */
export const CHAT_FORBIDDEN_CODES = ["messenger_disabled", "not_allowed", "read_only"] as const;
export const CHAT_REJECTION_CODES = [
  "conflict",
  "invalid_reply",
  "invalid_entity",
  "invalid_member",
] as const;

export type Failure =
  | (typeof CHAT_FORBIDDEN_CODES)[number]
  | (typeof CHAT_REJECTION_CODES)[number]
  /** The project, the chat or the message is not visible to the user. */
  | "not_found";

export type Result<T> = { ok: true; value: T } | { ok: false; reason: Failure };

const fail = (reason: Failure) => ({ ok: false, reason }) as const;
const ok = <T>(value: T) => ({ ok: true, value }) as const;

export type App = "mobile" | "admin";

/** Who acts: the context to read under, with their role in the project. */
export interface Actor {
  tenantId: string;
  projectId: string;
  userId: string;
}

/** What a request sees: who acts, the members, the flags of the chats the server keeps. */
interface Session {
  actor: Actor;
  org: Org;
  flags: ChatFlags;
}

/** A card of a message: what it opens. */
export interface Entity {
  kind: EntityKind;
  id: string;
}

/** Body of `PUT …/messages/{uuid}`. */
export interface MessageInput {
  text: string;
  replyToId: string | null;
  entity: Entity | null;
}

/** A person of a chat; `name: null` — no longer a member of the project. */
export interface ChatPersonView {
  id: string;
  name: string | null;
}

/** A message with the names of its people at the time of reading (`null` — not a member). */
export interface NamedMessage extends HistoryRow {
  authorName: string | null;
  replyAuthorName: string | null;
}

export interface MessageView extends NamedMessage {
  /** Other current members (active) who have read it. */
  readCount: number;
}

export interface ChatView extends ChatRow {
  readSeq: number;
  unread: number;
  last: NamedMessage | null;
  /** The other person of a direct chat. */
  peer: ChatPersonView | null;
  /** The supervisor of a team chat. */
  supervisor: ChatPersonView | null;
  canWrite: boolean;
}

export interface ChatMemberView extends ChatPersonView {
  role: MembershipRole | null;
  readSeq: number;
  /** Takes part now: a member of the project, not deactivated. */
  active: boolean;
}

export interface ChatDetailsView extends ChatView {
  members: ChatMemberView[];
  /** May add and remove members of a group: its author and the Project admin. */
  canManage: boolean;
}

export interface ChatListView {
  chats: ChatView[];
  unreadTotal: number;
}

export interface HistoryPage {
  messages: MessageView[];
  more: boolean;
  lastSeq: number;
  readSeq: number;
}

export interface ContactView {
  id: string;
  name: string;
  role: MembershipRole;
}

/**
 * Whether a card points to something of the project (ADR-0101 п. 5: no key, the service checks).
 * Built from the public services of `catalog`, `tasks` and `visits`.
 */
export interface ChatCards {
  exists(tx: Transaction, entity: Entity): Promise<boolean>;
}

export interface ChatServiceDeps {
  appDb: AppDatabase;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  org: Pick<OrgStructure, "members">;
  settings: Pick<ProjectSettings, "messenger">;
  cards: ChatCards;
}

/** The id is taken meanwhile: the transaction is rolled back and the send is looked at again. */
class IdTaken extends Error {}

/** Roles of the admin app that take part in chats; the observer and Platform admin do not. */
const ADMIN_CHAT_ROLES: readonly string[] = ["project_admin", "supervisor"];

export class ChatService {
  private readonly deps: ChatServiceDeps;

  constructor(deps: ChatServiceDeps) {
    this.deps = deps;
  }

  // -------------------------------------------------------------------------------------------
  // Who acts

  /**
   * A mobile request: the user's mobile project (field worker, supervisor). An admin request: the
   * Project admin and the supervisor of the project; the observer and Platform admin never read
   * chats (ADR-0100 п. 4) — 403, an invisible project — 404.
   */
  private async actor(user: CurrentUser, projectId: string, app: App): Promise<Result<Actor>> {
    if (app === "mobile") {
      const ctx = mobileContext(user, projectId);
      return ctx ? ok(ctx) : fail("not_allowed");
    }
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return fail("not_found");
    if (!ADMIN_CHAT_ROLES.includes(scope.role)) return fail("not_allowed");
    return ok({ tenantId: scope.tenantId, projectId, userId: user.id });
  }

  /**
   * `fn` in one transaction with the project context, after the switch of the project (403
   * `messenger_disabled`, ADR-0100 п. 8) and the actor's current membership: the token may be older
   * than a change of role. A team chat or «Announcements» turned off (ADR-0110) is not visible.
   */
  private async session<T>(
    user: CurrentUser,
    projectId: string,
    app: App,
    fn: (tx: Transaction, s: Session) => Promise<Result<T>>,
  ): Promise<Result<T>> {
    const actor = await this.actor(user, projectId, app);
    if (!actor.ok) return actor;
    return this.deps.appDb.withContext(actor.value, async (tx) => {
      const settings = await this.deps.settings.messenger(tx, projectId);
      if (!settings) return fail("not_found");
      if (!settings.enabled) return fail("messenger_disabled");
      const org = new Org(await this.deps.org.members(tx, projectId));
      const me = org.get(actor.value.userId);
      if (!takesPart(me) || me.deactivated) return fail("not_allowed");
      return fn(tx, { actor: actor.value, org, flags: settings });
    });
  }

  // -------------------------------------------------------------------------------------------
  // Views

  private static person(org: Org, id: string | null): ChatPersonView | null {
    return id === null ? null : { id, name: org.get(id)?.name ?? null };
  }

  /**
   * Whether the user may write into the chat now: «Announcements» — the Project admin only; a
   * direct chat — while the pair may talk (В2); a team chat and a group — every member; an archived
   * chat — nobody.
   */
  private static canWrite(org: Org, chat: ChatRow, userId: string): boolean {
    if (chat.archivedAt !== null) return false;
    switch (chat.kind) {
      case "announcements":
        return org.get(userId)?.role === "project_admin";
      case "direct":
        return mayTalk(
          org,
          userId,
          chat.directUserA === userId ? (chat.directUserB ?? "") : (chat.directUserA ?? ""),
        );
      default:
        return true;
    }
  }

  private static named(org: Org, m: HistoryRow): NamedMessage {
    return {
      ...m,
      authorName: org.get(m.authorId)?.name ?? null,
      replyAuthorName: m.reply ? (org.get(m.reply.authorId)?.name ?? null) : null,
    };
  }

  private static chatView(
    org: Org,
    chat: ChatRow,
    userId: string,
    mark: { readSeq: number; unread: number; last: HistoryRow | null },
  ): ChatView {
    const peer =
      chat.kind === "direct"
        ? chat.directUserA === userId
          ? chat.directUserB
          : chat.directUserA
        : null;
    return {
      ...chat,
      ...mark,
      last: mark.last && ChatService.named(org, mark.last),
      peer: ChatService.person(org, peer),
      supervisor: ChatService.person(org, chat.teamSupervisorId),
      canWrite: ChatService.canWrite(org, chat, userId),
    };
  }

  private static active(org: Org, id: string): boolean {
    const p = org.get(id);
    return takesPart(p) && !p.deactivated;
  }

  private static messageView(org: Org, members: readonly MemberRow[], m: HistoryRow): MessageView {
    const readCount = members.filter(
      (x) => x.userId !== m.authorId && x.readSeq >= m.seq && ChatService.active(org, x.userId),
    ).length;
    return { ...ChatService.named(org, m), readCount };
  }

  private async details(
    tx: Transaction,
    org: Org,
    chat: ChatRow,
    actor: Actor,
  ): Promise<ChatDetailsView> {
    const members = await currentMembers(tx, chat.id);
    const mine = members.find((m) => m.userId === actor.userId);
    const readSeq = mine?.readSeq ?? 0;
    const lastRow =
      chat.lastSeq > 0 ? (await history(tx, chat.id, { limit: 1 })).rows[0] : undefined;
    const view = ChatService.chatView(org, chat, actor.userId, {
      readSeq,
      unread: await unreadCount(tx, chat.id, actor.userId, readSeq),
      last: lastRow ?? null,
    });
    const role = org.get(actor.userId)?.role;
    return {
      ...view,
      members: members.map((m) => ({
        id: m.userId,
        name: org.get(m.userId)?.name ?? null,
        role: org.get(m.userId)?.role ?? null,
        readSeq: m.readSeq,
        active: ChatService.active(org, m.userId),
      })),
      canManage:
        chat.kind === "group" &&
        chat.archivedAt === null &&
        (chat.createdBy === actor.userId || role === "project_admin"),
    };
  }

  /** The chat while the actor is in it and its kind is shown; otherwise `undefined` (404). */
  private static async visibleChat(
    tx: Transaction,
    chatId: string,
    { actor, flags }: Session,
  ): Promise<ChatRow | undefined> {
    const chat = await findChat(tx, chatId);
    if (!chat || !shown(flags, chat.kind)) return undefined;
    if (!(await membership(tx, chat.id, actor.userId))) return undefined;
    return chat;
  }

  // -------------------------------------------------------------------------------------------
  // Reading

  /** `GET /chats`: the user's chats with the unread counters (ADR-0100 п. 5). */
  list(user: CurrentUser, projectId: string, app: App): Promise<Result<ChatListView>> {
    return this.session(user, projectId, app, async (tx, { actor, org, flags }) => {
      const rows: ChatListRow[] = await listChats(tx, projectId, actor.userId);
      const chats = rows
        .filter((r) => shown(flags, r.kind))
        .map(({ readSeq, unread, last, ...chat }) =>
          ChatService.chatView(org, chat, actor.userId, {
            readSeq,
            unread,
            last: last && { ...last, reply: null },
          }),
        );
      return ok({ chats, unreadTotal: chats.reduce((n, c) => n + c.unread, 0) });
    });
  }

  /** `GET /chats/{chatId}`: the chat with its members. */
  chat(
    user: CurrentUser,
    projectId: string,
    app: App,
    chatId: string,
  ): Promise<Result<ChatDetailsView>> {
    return this.session(user, projectId, app, async (tx, s) => {
      const { actor, org } = s;
      const chat = await ChatService.visibleChat(tx, chatId, s);
      return chat ? ok(await this.details(tx, org, chat, actor)) : fail("not_found");
    });
  }

  /** `GET /chats/{chatId}/messages`: a page of the history in `seq` order. */
  messages(
    user: CurrentUser,
    projectId: string,
    app: App,
    chatId: string,
    page: { before?: number | undefined; after?: number | undefined; limit: number },
  ): Promise<Result<HistoryPage>> {
    return this.session(user, projectId, app, async (tx, s) => {
      const { actor, org } = s;
      const chat = await ChatService.visibleChat(tx, chatId, s);
      if (!chat) return fail("not_found");
      const members = await currentMembers(tx, chat.id);
      const { rows, more } = await history(tx, chat.id, page);
      return ok({
        messages: rows.map((m) => ChatService.messageView(org, members, m)),
        more,
        lastSeq: chat.lastSeq,
        readSeq: members.find((m) => m.userId === actor.userId)?.readSeq ?? 0,
      });
    });
  }

  /** `GET /chat-contacts`: people the user may start a direct chat with, by name. */
  contacts(user: CurrentUser, projectId: string, app: App): Promise<Result<ContactView[]>> {
    return this.session(user, projectId, app, async (_tx, { actor, org }) =>
      ok(
        contacts(org, actor.userId).map((p: Person) => ({ id: p.id, name: p.name, role: p.role })),
      ),
    );
  }

  /**
   * Whether the user may hold the WebSocket of the project (ADR-0103): the same checks as every
   * request — the role, the switch, the current membership.
   */
  realtime(user: CurrentUser, projectId: string, app: App): Promise<Result<Actor>> {
    if (user.isPlatformAdmin) return Promise.resolve(fail("not_allowed"));
    return this.session(user, projectId, app, async (_tx, { actor }) => ok(actor));
  }

  // -------------------------------------------------------------------------------------------
  // Messages

  /**
   * `PUT …/messages/{uuid}` (ADR-0100 п. 5): the client makes the id, so a repeat after a lost
   * answer is the same request — 200 with the message as it is now (deleted since, too). The same
   * id with another chat, author or content, or a message of another project, — 409 `conflict`.
   * The number comes from the chat row in the same transaction (ADR-0101 п. 1); a send that loses
   * the id to another one meanwhile is rolled back whole, so no number is skipped.
   */
  async send(
    user: CurrentUser,
    projectId: string,
    app: App,
    chatId: string,
    messageId: string,
    input: MessageInput,
    log: FastifyBaseLogger,
  ): Promise<Result<{ created: boolean; message: MessageView }>> {
    const id = messageId.toLowerCase();
    const replyToId = input.replyToId?.toLowerCase() ?? null;
    const entity = input.entity && { kind: input.entity.kind, id: input.entity.id.toLowerCase() };
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await this.session(user, projectId, app, async (tx, s) => {
          // Before the membership check on purpose: a repeat of one's own message answers it as it
          // is even after leaving the chat, and the id is random — nobody else's is reachable.
          const existing = await findMessage(tx, id);
          if (existing) {
            // A chat turned off answers nothing, a repeat too (ADR-0110).
            const of = await findChat(tx, existing.chatId);
            if (of && !shown(s.flags, of.kind)) return fail("not_found");
            const same =
              existing.chatId === chatId.toLowerCase() &&
              existing.authorId === s.actor.userId &&
              (existing.deletedAt !== null ||
                (existing.text === input.text &&
                  existing.replyToId === replyToId &&
                  existing.entityKind === (entity?.kind ?? null) &&
                  existing.entityId === (entity?.id ?? null)));
            if (!same) return fail("conflict");
            const members = await currentMembers(tx, existing.chatId);
            return ok({
              created: false,
              message: ChatService.messageView(s.org, members, existing),
            });
          }
          // A lost id race came back without a visible message: another project holds it.
          if (attempt > 0) return fail("conflict");
          const chat = await ChatService.visibleChat(tx, chatId, s);
          if (!chat) return fail("not_found");
          if (!ChatService.canWrite(s.org, chat, s.actor.userId)) return fail("read_only");
          if (replyToId && !(await findReply(tx, chat.id, replyToId))) return fail("invalid_reply");
          if (entity && !(await this.deps.cards.exists(tx, entity))) return fail("invalid_entity");
          // The term under the project row's share lock: a change of the terms (retention.ts)
          // waits for this send or moves its message after it, never misses it (ADR-0104 п. 3).
          const terms = await this.deps.settings.messenger(tx, projectId, { share: true });
          if (!terms) throw new Error(`project ${projectId} not visible in its context`);
          const seq = await nextSeq(tx, chat.id);
          const inserted = await insertMessage(tx, {
            id,
            tenantId: s.actor.tenantId,
            projectId,
            chatId: chat.id,
            seq,
            authorId: s.actor.userId,
            text: input.text,
            replyToId,
            entityKind: entity?.kind ?? null,
            entityId: entity?.id ?? null,
            retentionMonths: terms.retentionMonths,
          });
          if (!inserted) throw new IdTaken();
          // One's own message is read.
          await markRead(tx, chat.id, s.actor.userId, seq);
          await publish(tx, {
            type: "message.created",
            chat_id: chat.id,
            message_id: id,
            seq,
            author_id: s.actor.userId,
          });
          const row = await findMessage(tx, id);
          if (!row) throw new Error(`message ${id} vanished`);
          const members = await currentMembers(tx, chat.id);
          return ok({ created: true, message: ChatService.messageView(s.org, members, row) });
        });
        if (result.ok && result.value.created) {
          log.info(
            { chat_id: chatId, message_id: id, project_id: projectId, user_id: user.id },
            "chat.message_created",
          );
        }
        return result;
      } catch (err) {
        if (!(err instanceof IdTaken) || attempt > 0) throw err;
      }
    }
  }

  /**
   * `DELETE …/messages/{uuid}`: the author deletes their message (ADR-0100 п. 7) — the text and the
   * card go at once, «Message deleted» stays. Someone else's message — 403; again — 200 as it is.
   */
  deleteMessage(
    user: CurrentUser,
    projectId: string,
    app: App,
    chatId: string,
    messageId: string,
  ): Promise<Result<MessageView>> {
    return this.session(user, projectId, app, async (tx, s) => {
      const { actor, org } = s;
      const chat = await ChatService.visibleChat(tx, chatId, s);
      const message = chat && (await findMessage(tx, messageId.toLowerCase()));
      if (!chat || !message || message.chatId !== chat.id) return fail("not_found");
      if (message.authorId !== actor.userId) return fail("not_allowed");
      await clearMessage(tx, message.id);
      if (message.deletedAt === null) {
        await publish(tx, {
          type: "message.deleted",
          chat_id: chat.id,
          message_id: message.id,
          seq: message.seq,
        });
      }
      const row = await findMessage(tx, message.id);
      if (!row) throw new Error(`message ${message.id} vanished`);
      return ok(ChatService.messageView(org, await currentMembers(tx, chat.id), row));
    });
  }

  /** `POST /chats/{chatId}/read`: read up to `seq` (never back, never past the last message). */
  read(
    user: CurrentUser,
    projectId: string,
    app: App,
    chatId: string,
    seq: number,
  ): Promise<Result<{ readSeq: number; unread: number }>> {
    return this.session(user, projectId, app, async (tx, s) => {
      const { actor, org } = s;
      const chat = await ChatService.visibleChat(tx, chatId, s);
      if (!chat) return fail("not_found");
      const before = (await membership(tx, chat.id, actor.userId))?.readSeq ?? 0;
      const readSeq = await markRead(tx, chat.id, actor.userId, seq);
      if (readSeq > before) {
        const event = {
          type: "chat.read",
          chat_id: chat.id,
          user_id: actor.userId,
          read_seq: readSeq,
        } as const;
        // «Announcements»: «read by N of M» is for the one who writes there, the Project admin;
        // a thousand readers would wake a thousand phones for nothing.
        await publish(
          tx,
          event,
          chat.kind === "announcements"
            ? {
                members: false,
                users: [
                  actor.userId,
                  ...org
                    .all()
                    .filter((p) => p.role === "project_admin")
                    .map((p) => p.id),
                ],
              }
            : { members: true },
        );
      }
      return ok({ readSeq, unread: await unreadCount(tx, chat.id, actor.userId, readSeq) });
    });
  }

  // -------------------------------------------------------------------------------------------
  // Chats

  /**
   * `POST /direct-chats`: the direct chat with a person the user may talk to (ADR-0100 п. 4);
   * otherwise 403 `not_allowed` (C-2). The chat of the pair, if there is one, comes back as it is.
   */
  direct(
    user: CurrentUser,
    projectId: string,
    app: App,
    otherId: string,
  ): Promise<Result<{ created: boolean; chat: ChatDetailsView }>> {
    const other = otherId.toLowerCase();
    return this.session(user, projectId, app, async (tx, { actor, org }) => {
      if (!mayTalk(org, actor.userId, other)) return fail("not_allowed");
      let created = false;
      let chat = await findDirect(tx, projectId, actor.userId, other);
      if (!chat) {
        const id = await insertChat(tx, {
          tenantId: actor.tenantId,
          projectId,
          kind: "direct",
          title: null,
          createdBy: actor.userId,
          pair: [actor.userId, other],
        });
        created = id !== undefined;
        chat = await findDirect(tx, projectId, actor.userId, other);
        if (!chat) throw new Error("direct chat vanished");
        if (created) {
          await joinChat(tx, projectId, chat.id, [actor.userId, other]);
          await publish(tx, { type: "chat.changed", chat_id: chat.id });
        }
      }
      return ok({ created, chat: await this.details(tx, org, chat, actor) });
    });
  }

  /**
   * `POST /group-chats`: a supervisor makes a group of their subtree, the Project admin of any
   * members (ADR-0100 п. 4); the author is a member. A person outside that — 422 `invalid_member`.
   */
  group(
    user: CurrentUser,
    projectId: string,
    app: App,
    input: { title: string; memberIds: readonly string[] },
  ): Promise<Result<ChatDetailsView>> {
    return this.session(user, projectId, app, async (tx, { actor, org }) => {
      if (!makesGroups(org.get(actor.userId))) return fail("not_allowed");
      const ids = [...new Set([actor.userId, ...input.memberIds.map((m) => m.toLowerCase())])];
      if (!ids.every((id) => mayAddToGroup(org, actor.userId, id))) return fail("invalid_member");
      const id = await insertChat(tx, {
        tenantId: actor.tenantId,
        projectId,
        kind: "group",
        title: input.title,
        createdBy: actor.userId,
      });
      if (!id) throw new Error("group not inserted");
      await joinChat(tx, projectId, id, ids);
      await publish(tx, { type: "chat.changed", chat_id: id });
      const chat = await findChat(tx, id);
      if (!chat) throw new Error(`group ${id} vanished`);
      return ok(await this.details(tx, org, chat, actor));
    });
  }

  /** Members of a group are changed by its author and the Project admin. */
  private static manages(org: Org, chat: ChatRow, actor: Actor): boolean {
    return (
      chat.kind === "group" &&
      chat.archivedAt === null &&
      (chat.createdBy === actor.userId || org.get(actor.userId)?.role === "project_admin")
    );
  }

  /** `POST /chats/{chatId}/members`: adds people to a group, by the rules of making one. */
  addMembers(
    user: CurrentUser,
    projectId: string,
    app: App,
    chatId: string,
    userIds: readonly string[],
  ): Promise<Result<ChatDetailsView>> {
    return this.session(user, projectId, app, async (tx, s) => {
      const { actor, org } = s;
      const chat = await ChatService.visibleChat(tx, chatId, s);
      if (!chat) return fail("not_found");
      if (!ChatService.manages(org, chat, actor)) return fail("not_allowed");
      const ids = [...new Set(userIds.map((u) => u.toLowerCase()))];
      if (!ids.every((id) => mayAddToGroup(org, actor.userId, id))) return fail("invalid_member");
      await joinChat(tx, projectId, chat.id, ids);
      await publish(tx, { type: "chat.changed", chat_id: chat.id });
      return ok(await this.details(tx, org, chat, actor));
    });
  }

  /**
   * `DELETE /chats/{chatId}/members/{userId}`: a member leaves a group, or its author or the
   * Project admin removes someone. The person loses the chat; the messages stay.
   */
  removeMember(
    user: CurrentUser,
    projectId: string,
    app: App,
    chatId: string,
    userId: string,
  ): Promise<Result<undefined>> {
    const target = userId.toLowerCase();
    return this.session(user, projectId, app, async (tx, s) => {
      const { actor, org } = s;
      const chat = await ChatService.visibleChat(tx, chatId, s);
      if (!chat) return fail("not_found");
      if (chat.kind !== "group") return fail("not_allowed");
      if (target !== actor.userId && !ChatService.manages(org, chat, actor)) {
        return fail("not_allowed");
      }
      if (!(await leaveChat(tx, chat.id, target))) return fail("not_found");
      // The one who left learns it too: their app drops the chat.
      await publish(
        tx,
        { type: "chat.changed", chat_id: chat.id },
        { members: true, users: [target] },
      );
      return ok(undefined);
    });
  }
}
