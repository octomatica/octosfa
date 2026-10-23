// The chats the server keeps itself (ADR-0100 п. 4, ADR-0102 п. 4): a supervisor's team chat
// follows the `supervisor_id` of the memberships, «Announcements» follows the members of the
// project. `projects` calls `syncRoster` in the transaction of every write of a membership, with the
// project in the context (the chat tables are project-level); turning the messenger on syncs every
// member, which also fills projects that existed before the messenger.
import { sql, type Transaction } from "@sfa/db";
import type { MembershipRole } from "../auth/index.ts";
import { publish } from "./events.ts";

/** A member as the roster needs it; `role: null` — no longer a member of the project. */
export interface RosterPerson {
  id: string;
  role: MembershipRole | null;
  supervisorId: string | null;
}

/** `{a,b}::uuid[]`: a list of ids as one parameter. */
export const uuidArray = (ids: readonly string[]) => sql`${`{${ids.join(",")}}`}::uuid[]`;

interface ServerChat {
  id: string;
  kind: "team" | "announcements";
  supervisorId: string | null;
  archived: boolean;
}

async function serverChats(tx: Transaction, projectId: string): Promise<ServerChat[]> {
  const { rows } = await tx.execute<{
    id: string;
    kind: "team" | "announcements";
    team_supervisor_id: string | null;
    archived: boolean;
  }>(sql`
    SELECT id, kind, team_supervisor_id, archived_at IS NOT NULL AS archived
      FROM chat
     WHERE project_id = ${projectId} AND kind IN ('team', 'announcements')`);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    supervisorId: r.team_supervisor_id,
    archived: r.archived,
  }));
}

/** The server-made chats a person belongs to, as `team:<supervisor>` and `announcements`. */
function wanted(p: RosterPerson): string[] {
  if (p.role === null || p.role === "observer") return [];
  const keys = ["announcements"];
  if (p.role !== "project_admin" && p.supervisorId) keys.push(`team:${p.supervisorId}`);
  if (p.role === "supervisor") keys.push(`team:${p.id}`);
  return keys;
}

const keyOf = (c: ServerChat) => (c.kind === "team" ? `team:${c.supervisorId}` : c.kind);

/**
 * Brings the team chats and «Announcements» in line with `people`: makes the chats they need,
 * puts each person into the right ones (a returning member gets the same row and the whole
 * history, В1) and takes them out of the others. A team chat is archived while its supervisor is
 * not a supervisor any more. With `complete`, `people` is every member of the project: anyone else
 * leaves and the team chats of non-members are archived too.
 */
export async function syncRoster(
  tx: Transaction,
  projectId: string,
  people: readonly RosterPerson[],
  options: { complete?: boolean } = {},
): Promise<void> {
  if (people.length === 0 && !options.complete) return;
  const keys = new Set(people.flatMap(wanted));
  let chats = await serverChats(tx, projectId);
  const missing = [...keys].filter((k) => !chats.some((c) => keyOf(c) === k));
  if (missing.length > 0) {
    const teams = missing.filter((k) => k.startsWith("team:")).map((k) => k.slice(5));
    if (teams.length > 0) {
      await tx.execute(sql`
        INSERT INTO chat (tenant_id, project_id, kind, team_supervisor_id)
        SELECT sfa_current_tenant_id(), ${projectId}, 'team', s
          FROM unnest(${uuidArray(teams)}) AS s
        ON CONFLICT DO NOTHING`);
    }
    if (missing.includes("announcements")) {
      await tx.execute(sql`
        INSERT INTO chat (tenant_id, project_id, kind)
        VALUES (sfa_current_tenant_id(), ${projectId}, 'announcements')
        ON CONFLICT DO NOTHING`);
    }
    chats = await serverChats(tx, projectId);
  }
  const chatOf = new Map(chats.map((c) => [keyOf(c), c.id]));

  const desired = new Set<string>();
  for (const p of people) {
    for (const k of wanted(p)) desired.add(`${chatOf.get(k)}:${p.id}`);
  }
  const ids = people.map((p) => p.id);
  const allChats = chats.map((c) => c.id);
  /** People who joined or left, by chat: they learn it (ADR-0103), the other members do not. */
  const moved = new Map<string, string[]>();
  const move = (chatId: string, userId: string) =>
    moved.set(chatId, [...(moved.get(chatId) ?? []), userId]);
  if (allChats.length > 0) {
    const { rows: current } = await tx.execute<{ id: string; chat_id: string; user_id: string }>(
      sql`
      SELECT id, chat_id, user_id
        FROM chat_member
       WHERE chat_id = ANY(${uuidArray(allChats)}) AND left_at IS NULL
         ${options.complete ? sql`` : sql`AND user_id = ANY(${uuidArray(ids)})`}`,
    );
    const leaving = current.filter((m) => !desired.has(`${m.chat_id}:${m.user_id}`));
    if (leaving.length > 0) {
      await tx.execute(sql`
        UPDATE chat_member SET left_at = now(), updated_at = now()
         WHERE id = ANY(${uuidArray(leaving.map((m) => m.id))})`);
      for (const m of leaving) move(m.chat_id, m.user_id);
    }
    for (const m of current) desired.delete(`${m.chat_id}:${m.user_id}`);
  }
  if (desired.size > 0) {
    const pairs = [...desired].map((d) => d.split(":") as [string, string]);
    for (const [chatId, userId] of pairs) move(chatId, userId);
    // Joining reads up to the last message: the history is there, the counter does not fill up.
    await tx.execute(sql`
      INSERT INTO chat_member (tenant_id, project_id, chat_id, user_id, read_seq)
      SELECT sfa_current_tenant_id(), ${projectId}, c.id, j.user_id, c.last_seq
        FROM unnest(${uuidArray(pairs.map((p) => p[0]))}, ${uuidArray(pairs.map((p) => p[1]))})
             AS j(chat_id, user_id)
        JOIN chat c ON c.id = j.chat_id
      ON CONFLICT (chat_id, user_id) DO UPDATE
        SET left_at = NULL, joined_at = now(), updated_at = now(),
            read_seq = GREATEST(chat_member.read_seq, EXCLUDED.read_seq)`);
  }

  const leads = new Map(people.map((p) => [p.id, p.role === "supervisor"]));
  const archive: string[] = [];
  const restore: string[] = [];
  for (const c of chats) {
    if (c.kind !== "team" || c.supervisorId === null) continue;
    const lead = leads.get(c.supervisorId) ?? (options.complete ? false : undefined);
    if (lead === undefined) continue;
    if (lead && c.archived) restore.push(c.id);
    if (!lead && !c.archived) archive.push(c.id);
  }
  for (const [chatId, users] of moved) {
    await publish(tx, { type: "chat.changed", chat_id: chatId }, { members: false, users });
  }
  // Archived or back: every member's chat changed.
  for (const chatId of [...archive, ...restore]) {
    await publish(tx, { type: "chat.changed", chat_id: chatId });
  }
  if (archive.length > 0) {
    await tx.execute(sql`
      UPDATE chat SET archived_at = now(), updated_at = now() WHERE id = ANY(${uuidArray(archive)})`);
  }
  if (restore.length > 0) {
    await tx.execute(sql`
      UPDATE chat SET archived_at = NULL, updated_at = now() WHERE id = ANY(${uuidArray(restore)})`);
  }
}
