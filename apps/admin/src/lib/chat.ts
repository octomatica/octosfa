// The messenger screen of the admin (task M.8, ADR-0100, ADR-0102, ADR-0108): names of chats, the
// list preview, read marks, day labels and the pages of the history merged by number.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";
import { intlLocale } from "@/i18n/format";
import { ApiError, errorText } from "./errors";

type Schemas = components["schemas"];
export type Chat = Schemas["Chat"];
export type ChatDetails = Schemas["ChatDetails"];
export type ChatMessage = Schemas["ChatMessage"];
export type ChatMember = Schemas["ChatMember"];
export type ChatContact = Schemas["ChatContact"];
export type ChatEntity = Schemas["ChatEntity"];
export type ChatReply = Schemas["ChatReply"];
export type ChatPerson = Schemas["ChatPerson"];
export type ChatPreview = Schemas["ChatMessagePreview"];
export type ChatAttachment = Schemas["ChatAttachment"];
export type ChatContentType = Schemas["ChatContentTypeInput"];

/** Photos and files in a message, and their limits (ADR-0106 п. 4, 5). */
export const MAX_ATTACHMENTS = 10;
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_FILE_NAME = 255;

/** A photo or file chosen in the admin, uploaded by its own id before the message goes. */
export interface LocalAttachment {
  /** The id the client made: uploading again is the same attachment (ADR-0106 п. 1). */
  id: string;
  file: Blob;
  file_name: string;
  content_type: ChatContentType;
  kind: "photo" | "file";
  size_bytes: number;
}

/** A message on its way: shown under the history until the server accepts it (ADR-0108 п. 4). */
export interface PendingMessage {
  /** The id the client made: sending it again is the same message (ADR-0100 п. 3). */
  id: string;
  text: string;
  reply_to: ChatReply | null;
  entity: ChatEntity | null;
  attachments: LocalAttachment[];
  /** Attachments the server already has: «Retry» does not upload them again. */
  uploaded: string[];
  status: "sending" | "failed";
  /** Why the server refused it; none — the server was out of reach. */
  error?: string | undefined;
}

/** A person by name; `null` — no longer a member of the project. */
export const personName = (person: ChatPerson | null | undefined) =>
  person?.name ?? t().chats.formerMember;

/** The name of a chat in the list and over the chat. */
export function chatTitle(chat: Pick<Chat, "kind" | "title" | "peer" | "supervisor">, me: string) {
  const m = t().chats;
  switch (chat.kind) {
    case "announcements":
      return m.announcements;
    case "team":
      return chat.supervisor?.id === me ? m.myTeam : m.teamOf(personName(chat.supervisor));
    case "group":
      return chat.title ?? m.group;
    case "direct":
      return personName(chat.peer);
  }
}

/** Two letters of a name for the round picture: «Anna Field» — «AF». */
export function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]?.toUpperCase() ?? "");
  return (letters.length > 1 ? `${letters[0]}${letters.at(-1)}` : (letters[0] ?? "?")).slice(0, 2);
}

/** What a card is, in a word: «Task». */
export const entityLabel = (entity: ChatEntity) => t().chats.entity[entity.kind];

/** The last message under the name of a chat: «You: …», «Anna Field: …» in a group. */
export function previewText(chat: Chat, me: string): string {
  const m = t().chats;
  const last = chat.last_message;
  if (!last) return m.noMessages;
  const body = messageBody(last);
  if (last.author.id === me) return m.youSaid(body);
  return chat.kind === "direct" ? body : m.someoneSaid(personName(last.author), body);
}

/**
 * What a message says in a word for the list and for screen readers: its text, else its card,
 * else its photos and files; a deleted one — «Message deleted».
 */
export function messageBody(m: {
  text: string;
  entity: ChatEntity | null;
  attachments?: readonly Pick<ChatAttachment, "kind" | "file_name">[];
  deleted_at?: string | null;
}): string {
  if (m.deleted_at) return t().chats.deleted;
  return (
    m.text.trim() || (m.entity ? entityLabel(m.entity) : attachmentsLabel(m.attachments ?? []))
  );
}

/** A message of photos and files alone, in the list: «Photo», «3 photos» or the file's name. */
export function attachmentsLabel(
  attachments: readonly Pick<ChatAttachment, "kind" | "file_name">[],
) {
  const m = t().chats;
  const photos = attachments.filter((a) => a.kind === "photo").length;
  const file = attachments.find((a) => a.kind === "file");
  if (file && photos === 0) return file.file_name;
  if (photos === 1 && !file) return m.photo;
  if (photos > 0 && !file) return m.photos(photos);
  return attachments.map((a) => (a.kind === "photo" ? m.photo : a.file_name)).join(", ");
}

const BY_EXTENSION: Record<string, ChatContentType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
};

/** What the file input offers: the types the API takes (ADR-0106 п. 4). */
export const ACCEPT = Object.keys(BY_EXTENSION)
  .map((ext) => `.${ext}`)
  .join(",");

/**
 * A chosen file as an attachment, or why it cannot be one. The type follows the name: browsers
 * report CSV and XLS differently (`application/vnd.ms-excel` for a CSV on Windows).
 */
export function toAttachment(
  file: File,
  id = crypto.randomUUID(),
): { attachment: LocalAttachment } | { error: string } {
  const m = t().chats;
  const dot = file.name.lastIndexOf(".");
  const content_type = dot > 0 ? BY_EXTENSION[file.name.slice(dot + 1).toLowerCase()] : undefined;
  if (!content_type) return { error: m.wrongType(file.name) };
  if (file.size === 0) return { error: m.emptyFile(file.name) };
  if (file.name.length > MAX_FILE_NAME) return { error: m.nameTooLong(MAX_FILE_NAME) };
  const kind = content_type === "image/jpeg" ? "photo" : "file";
  if (kind === "photo" && file.size > MAX_PHOTO_BYTES) return { error: m.photoTooBig(file.name) };
  if (kind === "file" && file.size > MAX_FILE_BYTES) return { error: m.fileTooBig(file.name) };
  return {
    attachment: { id, file, file_name: file.name, content_type, kind, size_bytes: file.size },
  };
}

/** «820 KB», «1.4 MB». */
export function fileSize(bytes: number): string {
  const m = t().chats;
  const format = (n: number) =>
    new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 1 }).format(n);
  if (bytes < 1024 * 1024) return m.kilobytes(format(Math.max(1, Math.round(bytes / 1024))));
  return m.megabytes(format(bytes / (1024 * 1024)));
}

/** The download links of an attachment still work for at least half a minute (ADR-0106 п. 6). */
export function linksFresh(
  attachment: Pick<ChatAttachment, "links_expire_at" | "url">,
  now = Date.now(),
): boolean {
  if (!attachment.url || !attachment.links_expire_at) return false;
  return Date.parse(attachment.links_expire_at) - now > 30_000;
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const dayBefore = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);

/** Time of a message: «10:44». */
export const timeOf = (iso: string) =>
  new Intl.DateTimeFormat(intlLocale(), { hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );

/** Time in the list: today — «10:44», yesterday — «Yesterday», this week — «Mon», else «17.10.26». */
export function listTime(iso: string, now: Date): string {
  const at = new Date(iso);
  if (sameDay(at, now)) return timeOf(iso);
  if (sameDay(at, dayBefore(now))) return t().chats.yesterday;
  if (now.getTime() - at.getTime() < 6 * 86_400_000)
    return new Intl.DateTimeFormat(intlLocale(), { weekday: "short" }).format(at);
  return new Intl.DateTimeFormat(intlLocale(), {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(at);
}

/** The label between days of the history: «Today», «Yesterday», «17 October 2026». */
export function dayLabel(iso: string, now: Date): string {
  const at = new Date(iso);
  if (sameDay(at, now)) return t().chats.today;
  if (sameDay(at, dayBefore(now))) return t().chats.yesterday;
  return new Intl.DateTimeFormat(intlLocale(), { dateStyle: "long" }).format(at);
}

/** The local day of a message, to put labels between days. */
export const dayKey = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

/**
 * Pages of the history joined into one list in `seq` order, one message per number: an event may
 * repeat what a read already brought (ADR-0103 п. 7), and the newer copy (deleted) wins.
 */
export function mergeMessages(
  current: readonly ChatMessage[],
  incoming: readonly ChatMessage[],
): ChatMessage[] {
  const bySeq = new Map(current.map((m) => [m.seq, m]));
  for (const m of incoming) bySeq.set(m.seq, m);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

/**
 * The number of the last message before the first gap of a loaded history: deleted messages stay
 * rows, so numbers run without gaps and a gap is a message not read yet (ADR-0108 п. 3).
 */
export function contiguousEnd(messages: readonly ChatMessage[]): number {
  let end = messages[0]?.seq ?? 0;
  for (const m of messages.slice(1)) {
    if (m.seq !== end + 1) break;
    end = m.seq;
  }
  return end;
}

export type ReadMark =
  | { kind: "delivered" }
  | { kind: "read" }
  | { kind: "readBy"; readers: number; of: number };

/**
 * The mark under the user's own message: a direct chat — «Delivered» or «Read»; other chats — «Read
 * by N of M», M being the active members but the author (ADR-0102 п. 7). Counted from the members'
 * read marks of the chat, which `chat.read` events keep fresh.
 */
export function readMark(
  message: ChatMessage,
  chat: Pick<ChatDetails, "kind" | "members">,
): ReadMark {
  const others = chat.members.filter((m) => m.active && m.id !== message.author.id);
  const readers = others.filter((m) => m.read_seq >= message.seq).length;
  if (chat.kind === "direct") return readers > 0 ? { kind: "read" } : { kind: "delivered" };
  return { kind: "readBy", readers, of: others.length };
}

/** The text of a read mark. */
export function readMarkText(mark: ReadMark): string {
  const m = t().chats;
  switch (mark.kind) {
    case "delivered":
      return m.delivered;
    case "read":
      return m.read;
    case "readBy":
      return m.readBy(mark.readers, mark.of);
  }
}

/** The screen of a card's outlet, visit or task. */
export function entityRoute(entity: ChatEntity) {
  switch (entity.kind) {
    case "task":
      return { to: "/projects/$projectId/tasks/$taskId", params: { taskId: entity.id } } as const;
    case "visit":
      return {
        to: "/projects/$projectId/visits/$visitId",
        params: { visitId: entity.id },
      } as const;
    case "outlet":
      return {
        to: "/projects/$projectId/outlets/$outletId",
        params: { outletId: entity.id },
      } as const;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `?card=task:<id>` of «Send to chat» on a task, visit or outlet; anything else — none. */
export function parseCard(value: string | undefined): ChatEntity | undefined {
  const [kind, id] = (value ?? "").split(":");
  if ((kind === "task" || kind === "visit" || kind === "outlet") && id && UUID.test(id))
    return { kind, id };
  return undefined;
}

/** The `?card=` value of a card. */
export const cardParam = (entity: ChatEntity) => `${entity.kind}:${entity.id}`;

/** The 403/409/422 code of the messenger, if the error is one (ADR-0102 п. 8). */
export function chatErrorCode(err: unknown): string | undefined {
  if (!(err instanceof ApiError) || typeof err.body !== "object" || err.body === null)
    return undefined;
  const code = (err.body as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

/** The messenger is off in the project, or the user's role does not take part in chats. */
export function messengerUnavailable(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403;
}

/** The text of a refused send: what the user can do about it. */
export function sendErrorText(err: unknown): string | undefined {
  const m = t().chats.errors;
  switch (chatErrorCode(err)) {
    case "read_only":
      return m.readOnly;
    case "messenger_disabled":
      return m.disabled;
    case "invalid_entity":
      return m.invalidEntity;
    case "invalid_reply":
      return m.invalidReply;
    case "invalid_attachment":
      return m.invalidAttachment;
    case "too_large":
      return m.tooLarge;
  }
  // A proxy in front of the API refuses a body over its limit with 413 and no code.
  if (err instanceof ApiError && err.status === 413) return m.tooLarge;
  // Out of reach or the server failed: the same message can go again.
  if (!(err instanceof ApiError) || err.status >= 500) return undefined;
  return errorText(err);
}
