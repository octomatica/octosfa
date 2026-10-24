// The composer of push jobs (task P.4, ADR-0116 п. 5–6, ADR-0118): in the transaction of the send
// it reads the task or the message again, checks the recipient as the messenger does — a member of
// the chat with a role of the messenger, the messenger and the chat turned on, not the author — and
// builds the message per device: the text in the device's language (В2), its switches (В3).
import type { ChatAnnouncementPush, ChatMessagePush, Push, TaskAssignedPush } from "@sfa/config";
import { sql, type Transaction } from "@sfa/db";
import type { FcmMessage } from "./fcm.ts";
import { type Compose, type Composer, type PushJob, syncMessage, ttlOf } from "./message.ts";
import { PUSH_TEXTS, type PushTexts, preview } from "./texts.ts";

/** Roles of the messenger: the observer never takes part (ADR-0100 п. 4). */
const CHAT_ROLES: readonly string[] = ["project_admin", "supervisor", "field_worker"];

interface Visible {
  title: string;
  body: string;
  /** `PushChannel` of the contract. */
  channel: "tasks" | "messages" | "announcements";
  /** Pushes of one chat replace each other and are grouped (ADR-0116 п. 6). */
  group?: string;
  /** Also wakes the app to sync (`task.assigned`). */
  sync?: boolean;
}

/**
 * A visible push: high priority on Android, an alert on iOS; both drop it when the hour of the
 * event is over.
 */
export function visibleMessage(job: PushJob, data: Push, v: Visible): FcmMessage {
  const { ttl, expiresAt } = ttlOf(job);
  return {
    data: { ...data },
    notification: { title: v.title, body: v.body },
    android: {
      priority: "HIGH",
      ttl,
      notification: { channel_id: v.channel, ...(v.group ? { tag: v.group } : {}) },
    },
    apns: {
      headers: {
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-expiration": expiresAt,
        ...(v.group ? { "apns-collapse-id": v.group } : {}),
      },
      payload: {
        aps: {
          sound: "default",
          ...(v.group ? { "thread-id": v.group } : {}),
          ...(v.sync ? { "content-available": 1 } : {}),
        },
      },
    },
  };
}

interface TaskRow extends Record<string, unknown> {
  status: string;
  assignee_id: string;
  description: string;
  outlet: string;
}

/** A new task (В2: «Новая задача», «<точка>: <начало текста задачи>»). */
async function task(tx: Transaction, job: PushJob): Promise<Compose | undefined> {
  if (!job.entityId) return undefined;
  const { rows } = await tx.execute<TaskRow>(sql`
    SELECT t.status, t.assignee_id, t.description, o.name AS outlet
      FROM visit_task t JOIN outlet o ON o.id = t.outlet_id
     WHERE t.id = ${job.entityId}`);
  const row = rows[0];
  // Cancelled or done meanwhile: the change sent its own `sync`.
  if (row?.status !== "open" || row.assignee_id !== job.userId) return undefined;
  const data: TaskAssignedPush = {
    type: "task.assigned",
    project_id: job.projectId,
    task_id: job.entityId,
    sync: "1",
  };
  const silent = syncMessage(job);
  return (device) => {
    // «Задачи» off (P-4): no text, the task still comes with a sync.
    if (device.prefs.tasks === false) return silent;
    return visibleMessage(job, data, {
      title: PUSH_TEXTS[device.locale].newTask,
      body: preview(`${row.outlet}: ${row.description}`),
      channel: "tasks",
      sync: true,
    });
  };
}

interface MessageRow extends Record<string, unknown> {
  chat_id: string;
  author_id: string;
  author: string;
  text: string;
  entity_kind: "outlet" | "visit" | "task" | null;
  deleted: boolean;
  chat_kind: "direct" | "group" | "team" | "announcements";
  chat_title: string | null;
  archived: boolean;
  messenger_enabled: boolean;
  team_enabled: boolean;
  announcements_enabled: boolean;
  role: string | null;
  member: boolean;
  attachment: "photo" | "file" | null;
  file_name: string | null;
}

/** What a message shows: its text, else its first attachment, else its card (В2). */
function body(row: MessageRow, texts: PushTexts): string {
  if (row.text.trim() !== "") return preview(row.text);
  if (row.attachment === "photo") return texts.photo;
  if (row.attachment === "file") return texts.file(preview(row.file_name ?? "", 80));
  if (row.entity_kind) return texts.card[row.entity_kind];
  return texts.message;
}

/** Title of a chat message (В2): «<автор>», in a group or a team chat «<автор> · <чат>». */
function title(row: MessageRow, texts: PushTexts): string {
  switch (row.chat_kind) {
    case "announcements":
      return texts.announcements;
    case "group":
      return `${row.author} · ${row.chat_title ?? ""}`;
    case "team":
      return `${row.author} · ${texts.team}`;
    default:
      return row.author;
  }
}

/** A message in a chat or in «Announcements» (ADR-0116 п. 5, ADR-0111). */
async function message(tx: Transaction, job: PushJob): Promise<Compose | undefined> {
  if (!job.entityId) return undefined;
  const { rows } = await tx.execute<MessageRow>(sql`
    SELECT m.chat_id, m.author_id, u.name AS author, m.text, m.entity_kind,
           m.deleted_at IS NOT NULL AS deleted,
           c.kind AS chat_kind, c.title AS chat_title, c.archived_at IS NOT NULL AS archived,
           p.messenger_enabled, p.chat_team_enabled AS team_enabled,
           p.chat_announcements_enabled AS announcements_enabled,
           (SELECT pm.role FROM project_membership pm
             WHERE pm.project_id = m.project_id AND pm.user_id = ${job.userId}) AS role,
           EXISTS (SELECT 1 FROM chat_member cm
                    WHERE cm.chat_id = m.chat_id AND cm.user_id = ${job.userId}
                      AND cm.left_at IS NULL) AS member,
           a.kind AS attachment, a.file_name
      FROM chat_message m
      JOIN chat c ON c.id = m.chat_id
      JOIN project p ON p.id = m.project_id
      JOIN "user" u ON u.id = m.author_id
      LEFT JOIN LATERAL (
        SELECT kind, file_name FROM chat_attachment
         WHERE message_id = m.id ORDER BY position LIMIT 1
      ) a ON true
     WHERE m.id = ${job.entityId}`);
  const row = rows[0];
  if (!row || row.deleted || row.archived || row.author_id === job.userId) return undefined;
  if (!row.messenger_enabled || !row.member || !CHAT_ROLES.includes(row.role ?? "")) {
    return undefined;
  }
  const announcement = row.chat_kind === "announcements";
  if (announcement !== (job.kind === "chat.announcement")) return undefined;
  // A team chat or «Announcements» turned off is hidden from everyone (ADR-0111).
  if (row.chat_kind === "team" && !row.team_enabled) return undefined;
  if (announcement && !row.announcements_enabled) return undefined;
  const data: ChatMessagePush | ChatAnnouncementPush = {
    type: announcement ? "chat.announcement" : "chat.message",
    project_id: job.projectId,
    chat_id: row.chat_id,
    message_id: job.entityId,
  };
  return (device) => {
    // «Сообщения в чатах» off; «Announcements» cannot be turned off (В3).
    if (!announcement && device.prefs.chat_messages === false) return undefined;
    const texts = PUSH_TEXTS[device.locale];
    return visibleMessage(job, data, {
      title: title(row, texts),
      body: body(row, texts),
      channel: announcement ? "announcements" : "messages",
      group: row.chat_id,
    });
  };
}

/** Every kind of ADR-0116 п. 6. */
export const composePush: Composer = async (tx, job) => {
  switch (job.kind) {
    case "task.assigned":
      return task(tx, job);
    case "chat.message":
    case "chat.announcement":
      return message(tx, job);
    case "sync": {
      const silent = syncMessage(job);
      return () => silent;
    }
  }
};
