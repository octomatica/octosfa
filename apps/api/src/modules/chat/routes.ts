// HTTP of `chat` (task M.3, ADR-0100 п. 5, ADR-0102): the same routes under the mobile prefix
// (field worker, supervisor) and the admin prefix (Project admin, supervisor), each in its own
// OpenAPI document.
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import {
  ATTACHMENT_CONTENT_TYPES,
  type AttachmentView,
  FILE_MAX_BYTES,
  FILE_NAME_MAX_LENGTH,
  MAX_ATTACHMENTS,
} from "./attachments.ts";
import type { RealtimeHub } from "./realtime.ts";
import {
  type App,
  CHAT_ATTACHMENT_REJECTION_CODES,
  CHAT_FORBIDDEN_CODES,
  CHAT_REJECTION_CODES,
  type ChatDetailsView,
  type ChatPersonView,
  type ChatService,
  type ChatView,
  type Failure,
  type LastMessageView,
  type MessageView,
} from "./service.ts";

const CHAT_MESSAGE_MAX_LENGTH = 4000;
const GROUP_TITLE_MAX_LENGTH = 100;
const GROUP_MAX_MEMBERS = 500;

const ProjectParams = z.object({ projectId: z.uuid() });
const ChatParams = ProjectParams.extend({ chatId: z.uuid() });
const MessageParams = ChatParams.extend({ messageId: z.uuid() });
const MemberParams = ChatParams.extend({ userId: z.uuid() });
const AttachmentParams = ChatParams.extend({ attachmentId: z.uuid() });

/** Base64 of the largest file (ADR-0104 п. 3). */
const MAX_FILE_BASE64 = Math.ceil(FILE_MAX_BYTES / 3) * 4;

const ChatKind = z.enum(["direct", "group", "team", "announcements"]).meta({
  id: "ChatKind",
  description:
    "`direct` — two people; `group` — made by a supervisor or the Project admin; `team` — a supervisor and their direct reports, kept by the server; `announcements` — every member, only the Project admin writes (ADR-0100 п. 3, 4)",
});

const ChatEntityKind = z.enum(["outlet", "visit", "task"]).meta({ id: "ChatEntityKind" });

const ChatRole = z
  .enum(["project_admin", "supervisor", "field_worker"])
  .meta({ id: "ChatRole", description: "Role of a person in the project" });

const ChatPerson = z
  .object({
    id: z.uuid(),
    /** `null` — no longer a member of the project: the apps show «Former member». */
    name: z.string().nullable(),
  })
  .meta({ id: "ChatPerson" });

const ChatEntity = z.object({ kind: ChatEntityKind, id: z.uuid() }).meta({
  id: "ChatEntity",
  description: "A card of a message: an outlet, visit or task of the project",
});

const ChatAttachmentKind = z.enum(["photo", "file"]).meta({ id: "ChatAttachmentKind" });

const ChatContentType = z.enum(ATTACHMENT_CONTENT_TYPES).meta({
  id: "ChatContentType",
  description:
    "`image/jpeg` — a photo (up to 2 MB, compressed as a visit photo); PDF, XLSX, XLS, CSV — a file up to 20 MB (ADR-0104 п. 4)",
});

const ChatAttachment = z
  .object({
    id: z.uuid(),
    kind: ChatAttachmentKind,
    content_type: z.string(),
    size_bytes: z.number().int(),
    file_name: z.string(),
    /** The file is gone (retention): no links, the apps show «File no longer available». */
    deleted: z.boolean(),
    /**
     * The original; a file downloads under its name. `null` — deleted, in the chat list, or no
     * storage. Signed: do not log; the cache key of a picture is the attachment id, not this URL.
     */
    url: z.url().nullable(),
    /** A photo: its 400 px thumbnail, the original until the thumbnail is made. A file — `null`. */
    preview_url: z.url().nullable(),
    /**
     * When `url` and `preview_url` expire (15 minutes); read the history page or the attachment
     * again for new ones.
     */
    links_expire_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "ChatAttachment", description: "A photo or file of a message (ADR-0104 п. 6)" });

const ChatReply = z
  .object({
    id: z.uuid(),
    seq: z.number().int(),
    author: ChatPerson,
    /** Empty for a deleted message. */
    text: z.string(),
    deleted: z.boolean(),
  })
  .meta({ id: "ChatReply", description: "The message a reply quotes" });

const ChatMessage = z
  .object({
    id: z.uuid(),
    chat_id: z.uuid(),
    /** Number in the chat: the order and the cursor of the history and of read marks. */
    seq: z.number().int(),
    author: ChatPerson,
    /** Empty — a message of a card only, or a deleted one. */
    text: z.string(),
    reply_to: ChatReply.nullable(),
    entity: ChatEntity.nullable(),
    /** In their order; none of a deleted message. */
    attachments: z.array(ChatAttachment),
    /** Server time. */
    created_at: z.iso.datetime(),
    /** Deleted by its author: no text and no card, the apps show «Message deleted». */
    deleted_at: z.iso.datetime().nullable(),
    /**
     * Other current members who have read it (deactivated people not counted): «read by N of M» of a
     * group, where M is the `active` members of the chat minus the author.
     */
    read_count: z.number().int(),
  })
  .meta({ id: "ChatMessage" });

const ChatMessagePreview = z
  .object({
    id: z.uuid(),
    seq: z.number().int(),
    author: ChatPerson,
    text: z.string(),
    entity: ChatEntity.nullable(),
    /** Kinds and names for the line of the list; without links. */
    attachments: z.array(ChatAttachment),
    created_at: z.iso.datetime(),
    deleted_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "ChatMessagePreview", description: "The last message of a chat in the list" });

const ChatBody = z
  .object({
    id: z.uuid(),
    kind: ChatKind,
    /** Name of a group; other chats are named by the apps (the peer, the supervisor). */
    title: z.string().nullable(),
    /** The other person of a direct chat. */
    peer: ChatPerson.nullable(),
    /** The supervisor of a team chat. */
    supervisor: ChatPerson.nullable(),
    /** Number of the last message; 0 — none yet. */
    last_seq: z.number().int(),
    /** The user has read up to this number. */
    read_seq: z.number().int(),
    /** Messages of others after `read_seq`, deleted ones not counted. */
    unread_count: z.number().int(),
    last_message: ChatMessagePreview.nullable(),
    /**
     * The user may write now. `false`: «Announcements» for anyone but the Project admin, a direct
     * chat with someone the user may no longer talk to (В2: «Переписка закрыта»).
     */
    can_write: z.boolean(),
    created_at: z.iso.datetime(),
  })
  .meta({ id: "Chat" });

const ChatList = z
  .object({
    /** The latest message first. */
    chats: z.array(ChatBody),
    /** Sum of `unread_count`: the counter of the tab. */
    unread_total: z.number().int(),
  })
  .meta({ id: "ChatList" });

const ChatMember = ChatPerson.extend({
  /** `null` — no longer a member of the project. */
  role: ChatRole.nullable(),
  read_seq: z.number().int(),
  /**
   * Takes part now; `false` — deactivated or no longer a member of the project: not counted in
   * «read by N of M».
   */
  active: z.boolean(),
}).meta({ id: "ChatMember" });

const ChatDetails = ChatBody.extend({
  /** Current members, the first to join first; deactivated people included. */
  members: z.array(ChatMember),
  /** May add and remove members: the author of a group and the Project admin. */
  can_manage: z.boolean(),
}).meta({ id: "ChatDetails" });

const ChatHistory = z
  .object({
    /** In `seq` order. */
    messages: z.array(ChatMessage),
    /** More messages in the direction of the page: older ones (`before`, latest), newer (`after`). */
    has_more: z.boolean(),
    last_seq: z.number().int(),
    read_seq: z.number().int(),
  })
  .meta({ id: "ChatHistory" });

const ChatContact = z
  .object({ id: z.uuid(), name: z.string(), role: ChatRole })
  .meta({ id: "ChatContact" });

const HistoryQuery = z
  .object({
    /** Messages before this number (older ones); left out with `after` too — the latest. */
    before: z.coerce.number().int().min(1).optional(),
    /** Messages after this number (catching up after a reconnect, ADR-0100 п. 5). */
    after: z.coerce.number().int().min(0).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .refine((q) => q.before === undefined || q.after === undefined, {
    path: ["after"],
    error: () => messages().chat.beforeAndAfter,
  });

const MessageUpload = z
  .object({
    /** Up to 4000 characters; empty only with a card or an attachment. */
    text: z.string().max(CHAT_MESSAGE_MAX_LENGTH),
    /** A message of the same chat. */
    reply_to_id: z.uuid().nullish(),
    entity: ChatEntity.nullish(),
    /**
     * Up to 10 uploads of the sender in this chat, completed and not sent yet, in their order
     * (ADR-0104 п. 5); otherwise 422 `invalid_attachment`.
     */
    attachment_ids: z.array(z.uuid()).max(MAX_ATTACHMENTS).nullish(),
  })
  .refine(
    (b) =>
      b.text.trim().length > 0 ||
      (b.entity ?? null) !== null ||
      (b.attachment_ids ?? []).length > 0,
    { path: ["text"], error: () => messages().chat.notBlank },
  )
  .refine(
    (b) =>
      new Set((b.attachment_ids ?? []).map((a) => a.toLowerCase())).size ===
      (b.attachment_ids ?? []).length,
    { path: ["attachment_ids"], error: () => messages().chat.attachmentsUnique },
  )
  .meta({ id: "ChatMessageUpload" });

const FileName = z.string().trim().min(1).max(FILE_NAME_MAX_LENGTH);

const AttachmentUpload = z
  .object({
    content_type: ChatContentType,
    /** Signed into the link: storage takes only a file of exactly this size. */
    size_bytes: z.number().int().min(1).max(FILE_MAX_BYTES),
    /** Shown in the chat and used when the file is downloaded. */
    file_name: FileName,
  })
  .meta({ id: "ChatAttachmentUpload" });

const AttachmentFile = z
  .object({
    content_type: ChatContentType,
    file_name: FileName,
    /** The file, base64: the browser cannot write to the bucket (ADR-0104 п. 3). */
    content_base64: z.base64().min(1).max(MAX_FILE_BASE64),
  })
  .meta({ id: "ChatAttachmentFile" });

const ChatUploadUrl = z
  .object({
    /**
     * true — already uploaded (the answer of `complete` was lost): send `complete` once more or
     * just send the message; `url`, `headers`, `expires_at` are absent. false — they are present.
     */
    uploaded: z.boolean(),
    /** Presigned PUT of the file, valid until `expires_at` (15 minutes); with `uploaded: false`. */
    url: z.url().optional(),
    /** Headers the PUT must carry exactly (type, length): they are signed. */
    headers: z.record(z.string(), z.string()).optional(),
    expires_at: z.iso.datetime().optional(),
  })
  .meta({ id: "ChatUploadUrl" });

/**
 * 409 and 422 of an upload (ADR-0104 п. 2, 4): `not_uploaded`, `size_mismatch` — upload the file
 * again (new `upload-url`, PUT, `complete`); `conflict` — the id is taken by another upload;
 * `too_large` — a photo over 2 MB or a file over 20 MB.
 */
const ChatAttachmentRejected = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(CHAT_ATTACHMENT_REJECTION_CODES),
  })
  .meta({ id: "ChatAttachmentRejected" });

const ReadRequest = z
  .object({ seq: z.number().int().min(0) })
  .meta({ id: "ChatReadRequest", description: "Read up to this number" });

const ReadResult = z
  .object({ read_seq: z.number().int(), unread_count: z.number().int() })
  .meta({ id: "ChatReadResult" });

const DirectChatRequest = z.object({ user_id: z.uuid() }).meta({ id: "DirectChatRequest" });

const GroupChatRequest = z
  .object({
    title: z.string().trim().min(1).max(GROUP_TITLE_MAX_LENGTH),
    /** The author is added anyway. */
    member_ids: z.array(z.uuid()).min(1).max(GROUP_MAX_MEMBERS),
  })
  .meta({ id: "GroupChatRequest" });

const AddMembersRequest = z
  .object({ user_ids: z.array(z.uuid()).min(1).max(GROUP_MAX_MEMBERS) })
  .meta({ id: "ChatAddMembersRequest" });

/**
 * 403 of the messenger: `messenger_disabled` — the switch of the project is off (ADR-0100 п. 8);
 * `not_allowed` — a role that does not take part in chats (observer, Platform admin), a person the
 * user may not talk to, a message or group of someone else; `read_only` — the user may read the
 * chat but not write into it. No `code` — the token is refused (ADR-0038).
 */
const ChatForbidden = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(CHAT_FORBIDDEN_CODES).optional(),
  })
  .meta({ id: "ChatForbidden" });

/**
 * 409 and 422: `conflict` — the message id is taken by another message; `invalid_reply` — not a
 * message of this chat; `invalid_entity` — no such outlet, visit or task in the project;
 * `invalid_member` — a person the user may not put into a group; `invalid_attachment` — not an
 * upload of the sender in this chat that is completed and not sent yet. Sending it again does not
 * help.
 */
const ChatRejected = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(CHAT_REJECTION_CODES),
  })
  .meta({ id: "ChatRejected" });

const FAILURES = (
  m: Messages,
): Record<Failure, [status: number, error: string, message: string]> => ({
  messenger_disabled: [403, "Forbidden", m.chat.disabled],
  not_allowed: [403, "Forbidden", m.chat.notAllowed],
  read_only: [403, "Forbidden", m.chat.readOnly],
  not_found: [404, "Not Found", m.chat.notFound],
  conflict: [409, "Conflict", m.chat.idTaken],
  invalid_reply: [422, "Unprocessable Entity", m.chat.invalidReply],
  invalid_entity: [422, "Unprocessable Entity", m.chat.invalidEntity],
  invalid_member: [422, "Unprocessable Entity", m.chat.invalidMember],
  invalid_attachment: [422, "Unprocessable Entity", m.chat.invalidAttachment],
  not_uploaded: [409, "Conflict", m.chat.notUploaded],
  size_mismatch: [409, "Conflict", m.chat.sizeMismatch],
  too_large: [422, "Unprocessable Entity", m.chat.tooLarge(FILE_MAX_BYTES / (1024 * 1024))],
  unavailable: [503, "Service Unavailable", m.chat.storageUnavailable],
});

function sendFailure(reply: FastifyReply, reason: Failure) {
  const [status, error, message] = FAILURES(messages())[reason];
  return reply.code(status).send({
    statusCode: status,
    error,
    message,
    ...(reason === "not_found" || reason === "unavailable" ? {} : { code: reason }),
  });
}

const personBody = (p: ChatPersonView | null) => p && { id: p.id, name: p.name };

const entityBody = (m: { entityKind: string | null; entityId: string | null }) =>
  m.entityKind && m.entityId
    ? { kind: m.entityKind as z.infer<typeof ChatEntityKind>, id: m.entityId }
    : null;

const attachmentBody = (a: AttachmentView) => ({
  id: a.id,
  kind: a.kind,
  content_type: a.contentType,
  size_bytes: a.sizeBytes,
  file_name: a.fileName,
  deleted: a.deleted,
  url: a.url,
  preview_url: a.previewUrl,
  links_expire_at: a.linksExpireAt?.toISOString() ?? null,
});

const messageBody = (m: MessageView) => ({
  id: m.id,
  chat_id: m.chatId,
  seq: m.seq,
  author: { id: m.authorId, name: m.authorName },
  text: m.text,
  reply_to: m.reply && {
    id: m.reply.id,
    seq: m.reply.seq,
    author: { id: m.reply.authorId, name: m.replyAuthorName },
    text: m.reply.text,
    deleted: m.reply.deletedAt !== null,
  },
  entity: entityBody(m),
  attachments: m.attachments.map(attachmentBody),
  created_at: m.createdAt.toISOString(),
  deleted_at: m.deletedAt?.toISOString() ?? null,
  read_count: m.readCount,
});

const previewBody = (m: LastMessageView) => ({
  id: m.id,
  seq: m.seq,
  author: { id: m.authorId, name: m.authorName },
  text: m.text,
  entity: entityBody(m),
  attachments: m.attachments.map(attachmentBody),
  created_at: m.createdAt.toISOString(),
  deleted_at: m.deletedAt?.toISOString() ?? null,
});

const chatBody = (c: ChatView) => ({
  id: c.id,
  kind: c.kind,
  title: c.title,
  peer: personBody(c.peer),
  supervisor: personBody(c.supervisor),
  last_seq: c.lastSeq,
  read_seq: c.readSeq,
  unread_count: c.unread,
  last_message: c.last && previewBody(c.last),
  can_write: c.canWrite,
  created_at: c.createdAt.toISOString(),
});

const detailsBody = (c: ChatDetailsView) => ({
  ...chatBody(c),
  members: c.members.map((m) => ({
    id: m.id,
    name: m.name,
    role: m.role === "observer" ? null : m.role,
    read_seq: m.readSeq,
    active: m.active,
  })),
  can_manage: c.canManage,
});

/** The routes of the messenger for one surface; `app` decides who may act (service.ts). */
export function chatRoutes(
  service: ChatService,
  auth: Auth,
  app: App,
  hub: RealtimeHub,
): FastifyPluginAsyncZod {
  return async (fastify) => {
    hub.log ??= fastify.log;
    fastify.addHook("onClose", () => hub.close());

    // The WebSocket (ADR-0103): signed in by its first frame, so no guard; not in the OpenAPI
    // documents — its frames are contracts/chat-realtime.schema.json.
    fastify.get("/realtime", { websocket: true, schema: { hide: true } }, (socket) =>
      hub.serve(socket, app),
    );

    // Inside: `auth` is still loading when `projects` pulls this module in for the roster.
    const refusals = { 401: ErrorResponse, 403: ChatForbidden, 404: ErrorResponse } as const;
    const signedIn = auth.guard(app);
    const who = app === "mobile" ? "field worker, supervisor" : "Project admin, supervisor";

    fastify.get(
      "/projects/:projectId/chats",
      {
        preHandler: signedIn,
        schema: {
          summary: `The user's chats with unread counters, the latest message first (${who})`,
          params: ProjectParams,
          response: { 200: ChatList, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.list(currentUser(request), request.params.projectId, app);
        if (!result.ok) return sendFailure(reply, result.reason);
        return {
          chats: result.value.chats.map(chatBody),
          unread_total: result.value.unreadTotal,
        };
      },
    );

    fastify.get(
      "/projects/:projectId/chat-contacts",
      {
        preHandler: signedIn,
        schema: {
          summary: `People the user may start a direct chat with, by name (${who}, ADR-0100 п. 4)`,
          params: ProjectParams,
          response: { 200: z.array(ChatContact), ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.contacts(currentUser(request), request.params.projectId, app);
        if (!result.ok) return sendFailure(reply, result.reason);
        return result.value.map((c) => ({ id: c.id, name: c.name, role: chatRole(c.role) }));
      },
    );

    fastify.post(
      "/projects/:projectId/direct-chats",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "The direct chat with a person: 201 — made now, 200 — the chat of the pair as it is",
          description:
            "A person the user may not talk to (another team, the observer, deactivated) — 403 `not_allowed`.",
          params: ProjectParams,
          body: DirectChatRequest,
          response: { 200: ChatDetails, 201: ChatDetails, 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.direct(
          currentUser(request),
          request.params.projectId,
          app,
          request.body.user_id,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        return reply.code(result.value.created ? 201 : 200).send(detailsBody(result.value.chat));
      },
    );

    fastify.post(
      "/projects/:projectId/group-chats",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "A group: a supervisor of their subtree, the Project admin of any members; the author is in it",
          params: ProjectParams,
          body: GroupChatRequest,
          response: { 201: ChatDetails, 400: ErrorResponse, 422: ChatRejected, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.group(currentUser(request), request.params.projectId, app, {
          title: request.body.title,
          memberIds: request.body.member_ids,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        return reply.code(201).send(detailsBody(result.value));
      },
    );

    fastify.get(
      "/projects/:projectId/chats/:chatId",
      {
        preHandler: signedIn,
        schema: {
          summary: "A chat of the user with its members; a chat they are not in — 404",
          params: ChatParams,
          response: { 200: ChatDetails, ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, chatId } = request.params;
        const result = await service.chat(currentUser(request), projectId, app, chatId);
        if (!result.ok) return sendFailure(reply, result.reason);
        return detailsBody(result.value);
      },
    );

    fastify.get(
      "/projects/:projectId/chats/:chatId/messages",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "A page of the history in `seq` order: the latest, older (`before`) or newer (`after`)",
          params: ChatParams,
          querystring: HistoryQuery,
          response: { 200: ChatHistory, 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, chatId } = request.params;
        const result = await service.messages(currentUser(request), projectId, app, chatId, {
          before: request.query.before,
          after: request.query.after,
          limit: request.query.limit,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        return {
          messages: result.value.messages.map(messageBody),
          has_more: result.value.more,
          last_seq: result.value.lastSeq,
          read_seq: result.value.readSeq,
        };
      },
    );

    fastify.put(
      "/projects/:projectId/chats/:chatId/messages/:messageId",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Send a message; the id comes from the client, so repeating it is safe. 201 — sent, 200 — already sent (the message as it is now)",
          description:
            "A chat the user may only read — 403 `read_only`; the same id with another chat, author or content — 409 `conflict`.",
          params: MessageParams,
          body: MessageUpload,
          response: {
            200: ChatMessage,
            201: ChatMessage,
            400: ErrorResponse,
            409: ChatRejected,
            422: ChatRejected,
            ...refusals,
          },
        },
      },
      async (request, reply) => {
        const { projectId, chatId, messageId } = request.params;
        const b = request.body;
        const result = await service.send(
          currentUser(request),
          projectId,
          app,
          chatId,
          messageId,
          {
            text: b.text,
            replyToId: b.reply_to_id ?? null,
            entity: b.entity ?? null,
            attachmentIds: b.attachment_ids ?? [],
          },
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        const { created, message } = result.value;
        return reply.code(created ? 201 : 200).send(messageBody(message));
      },
    );

    fastify.delete(
      "/projects/:projectId/chats/:chatId/messages/:messageId",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Delete one's own message: the text and the card go at once, «Message deleted» stays; again — 200",
          params: MessageParams,
          response: { 200: ChatMessage, ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, chatId, messageId } = request.params;
        const result = await service.deleteMessage(
          currentUser(request),
          projectId,
          app,
          chatId,
          messageId,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        return messageBody(result.value);
      },
    );

    fastify.post(
      "/projects/:projectId/chats/:chatId/read",
      {
        preHandler: signedIn,
        schema: {
          summary: "Read up to a number: the mark never goes back nor past the last message",
          params: ChatParams,
          body: ReadRequest,
          response: { 200: ReadResult, 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, chatId } = request.params;
        const result = await service.read(
          currentUser(request),
          projectId,
          app,
          chatId,
          request.body.seq,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        return { read_seq: result.value.readSeq, unread_count: result.value.unread };
      },
    );

    if (app === "mobile") {
      fastify.post(
        "/projects/:projectId/chats/:chatId/attachments/:attachmentId/upload-url",
        {
          preHandler: signedIn,
          schema: {
            summary:
              "Presigned upload link (15 minutes) for a photo or file of a message; the id comes from the client. uploaded: true — already uploaded",
            description:
              "Into a chat the user may write into (otherwise 403 `read_only`); the same id with another chat or file — 409 `conflict`; over the limit — 422 `too_large`.",
            params: AttachmentParams,
            body: AttachmentUpload,
            response: {
              200: ChatUploadUrl,
              400: ErrorResponse,
              409: ChatAttachmentRejected,
              422: ChatAttachmentRejected,
              503: ErrorResponse,
              ...refusals,
            },
          },
        },
        async (request, reply) => {
          const { projectId, chatId, attachmentId } = request.params;
          const b = request.body;
          const result = await service.uploadUrl(
            currentUser(request),
            projectId,
            app,
            chatId,
            attachmentId,
            { contentType: b.content_type, sizeBytes: b.size_bytes, fileName: b.file_name },
          );
          if (!result.ok) return sendFailure(reply, result.reason);
          if (result.value.uploaded) return { uploaded: true };
          const { url, headers, expiresAt } = result.value;
          return { uploaded: false, url, headers, expires_at: expiresAt.toISOString() };
        },
      );

      fastify.post(
        "/projects/:projectId/chats/:chatId/attachments/:attachmentId/complete",
        {
          preHandler: signedIn,
          schema: {
            summary: "Confirm an uploaded file: checks the stored object; repeating it is safe",
            description:
              "No object — 409 `not_uploaded`, another size — 409 `size_mismatch`: upload the file again.",
            params: AttachmentParams,
            response: {
              200: ChatAttachment,
              409: ChatAttachmentRejected,
              503: ErrorResponse,
              ...refusals,
            },
          },
        },
        async (request, reply) => {
          const { projectId, chatId, attachmentId } = request.params;
          const result = await service.complete(
            currentUser(request),
            projectId,
            app,
            chatId,
            attachmentId,
          );
          if (!result.ok) return sendFailure(reply, result.reason);
          return attachmentBody(result.value);
        },
      );
    } else {
      fastify.put(
        "/projects/:projectId/chats/:chatId/attachments/:attachmentId",
        {
          preHandler: signedIn,
          bodyLimit: MAX_FILE_BASE64 + 64 * 1024,
          schema: {
            summary:
              "Upload a photo or file of a message through the API (the browser cannot write to the bucket); the id comes from the client. 201 — stored, 200 — already stored",
            description:
              "Into a chat the user may write into (otherwise 403 `read_only`); the same id with another chat or file — 409 `conflict`; over the limit — 422 `too_large`.",
            params: AttachmentParams,
            body: AttachmentFile,
            response: {
              200: ChatAttachment,
              201: ChatAttachment,
              400: ErrorResponse,
              409: ChatAttachmentRejected,
              422: ChatAttachmentRejected,
              503: ErrorResponse,
              ...refusals,
            },
          },
        },
        async (request, reply) => {
          const { projectId, chatId, attachmentId } = request.params;
          const b = request.body;
          const result = await service.store(
            currentUser(request),
            projectId,
            app,
            chatId,
            attachmentId,
            {
              contentType: b.content_type,
              fileName: b.file_name,
              body: Buffer.from(b.content_base64, "base64"),
            },
          );
          if (!result.ok) return sendFailure(reply, result.reason);
          const { created, attachment } = result.value;
          return reply.code(created ? 201 : 200).send(attachmentBody(attachment));
        },
      );
    }

    fastify.get(
      "/projects/:projectId/chats/:chatId/attachments/:attachmentId",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "An attachment of a sent message with fresh links; an upload not sent, or of a deleted message — 404",
          params: AttachmentParams,
          response: { 200: ChatAttachment, ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, chatId, attachmentId } = request.params;
        const result = await service.attachment(
          currentUser(request),
          projectId,
          app,
          chatId,
          attachmentId,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        return attachmentBody(result.value);
      },
    );

    fastify.post(
      "/projects/:projectId/chats/:chatId/members",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Add people to a group (its author, the Project admin), by the rules of making one",
          params: ChatParams,
          body: AddMembersRequest,
          response: { 200: ChatDetails, 400: ErrorResponse, 422: ChatRejected, ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, chatId } = request.params;
        const result = await service.addMembers(
          currentUser(request),
          projectId,
          app,
          chatId,
          request.body.user_ids,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        return detailsBody(result.value);
      },
    );

    fastify.delete(
      "/projects/:projectId/chats/:chatId/members/:userId",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Leave a group, or remove someone from it (its author, the Project admin); the messages stay",
          params: MemberParams,
          response: { 204: z.null(), ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, chatId, userId } = request.params;
        const result = await service.removeMember(
          currentUser(request),
          projectId,
          app,
          chatId,
          userId,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        return reply.code(204).send(null);
      },
    );
  };
}

const chatRole = (role: string) => role as z.infer<typeof ChatRole>;
