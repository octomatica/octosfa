// Events of the messenger (task M.4, ADR-0100 п. 5, ADR-0103): a writer of the chat tables
// publishes one with `NOTIFY` in its own transaction, so it goes out on commit only and not at all
// on rollback. Every API instance listens (realtime.ts) and checks who gets it itself: the
// notification names the chat and the people, never a text or a name.

import type {
  ChatChangedEvent,
  ChatReadEvent,
  MessageCreatedEvent,
  MessageDeletedEvent,
} from "@sfa/config";
import { sql, type Transaction } from "@sfa/db";

/** The channel of `LISTEN`/`NOTIFY`. */
export const CHAT_CHANNEL = "chat_event";

export type ChatEvent =
  | MessageCreatedEvent
  | MessageDeletedEvent
  | ChatReadEvent
  | ChatChangedEvent;

/** A notification: the event for the apps and who gets it. */
export interface ChatNotice {
  tenant: string;
  project: string;
  event: ChatEvent;
  /** The current members of `event.chat_id` get it. */
  members: boolean;
  /** These people get it too (those who just left the chat). */
  users: string[];
}

/** Ids per notification: a payload stays well under the 8000 bytes of `NOTIFY`. */
const USERS_PER_NOTICE = 100;

/**
 * Publishes `event` in `tx` (the project of the context): to the current members of its chat, or,
 * with `members: false`, only to `users`.
 */
export async function publish(
  tx: Transaction,
  event: ChatEvent,
  to: { members: boolean; users?: readonly string[] } = { members: true },
): Promise<void> {
  const users = [...new Set(to.users ?? [])];
  for (let i = 0; i < Math.max(users.length, 1); i += USERS_PER_NOTICE) {
    // The members once, with the first part of the people.
    const part = { members: to.members && i === 0, users: users.slice(i, i + USERS_PER_NOTICE) };
    if (!part.members && part.users.length === 0) continue;
    const body = JSON.stringify({ event, ...part });
    await tx.execute(sql`
      SELECT pg_notify(${CHAT_CHANNEL},
        (json_build_object('tenant', sfa_current_tenant_id(), 'project', sfa_current_project_id())::jsonb
          || ${body}::jsonb)::text)`);
  }
}

/** Reads a notification; `undefined` — not one of `publish` (logged by the caller). */
export function readNotice(payload: string): ChatNotice | undefined {
  try {
    const n = JSON.parse(payload) as Partial<ChatNotice>;
    if (
      typeof n.tenant !== "string" ||
      typeof n.project !== "string" ||
      typeof n.event?.type !== "string" ||
      typeof n.event.chat_id !== "string" ||
      typeof n.members !== "boolean" ||
      !Array.isArray(n.users)
    ) {
      return undefined;
    }
    return n as ChatNotice;
  } catch {
    return undefined;
  }
}
