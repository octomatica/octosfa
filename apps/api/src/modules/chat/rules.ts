// Who talks to whom in the messenger (ADR-0100 п. 4, ADR-0102 п. 2): pure rules over the members
// of a project, for the service and its unit test. The org structure (ADR-0050) comes from
// `orgStructure.members` of `projects`; the subtree of a supervisor is computed here from the
// `supervisor_id` of every member, so a request reads the members once.
import type { MembershipRole } from "../auth/index.ts";

/** A member of the project as the rules see it. */
export interface Person {
  id: string;
  name: string;
  role: MembershipRole;
  supervisorId: string | null;
  deactivated: boolean;
}

/** Roles of the messenger: the observer of the client never takes part (ADR-0100 п. 4). */
const CHAT_ROLES: readonly MembershipRole[] = ["project_admin", "supervisor", "field_worker"];

/** Takes part in chats: a member of the project with a role of the messenger. */
export const takesPart = (p: Person | undefined): p is Person =>
  p !== undefined && CHAT_ROLES.includes(p.role);

/** Flags of the project for the chats the server keeps (task M.9, ADR-0110). */
export interface ChatFlags {
  teamChats: boolean;
  announcements: boolean;
}

/**
 * Whether a chat of this kind is shown: a team chat and «Announcements» turned off by their flag are
 * hidden from everyone — the list leaves them out, their routes answer 404, no event is delivered.
 */
export const shown = (flags: ChatFlags, kind: string): boolean =>
  kind === "team" ? flags.teamChats : kind === "announcements" ? flags.announcements : true;

/** The members of one project, by id, with their supervisors. */
export class Org {
  private readonly byId: Map<string, Person>;

  constructor(members: readonly Person[]) {
    this.byId = new Map(members.map((m) => [m.id, m]));
  }

  get(id: string): Person | undefined {
    return this.byId.get(id);
  }

  all(): Person[] {
    return [...this.byId.values()];
  }

  /**
   * Whether `ancestorId` is above `id` in the org structure at any depth. A repeated id stops the
   * walk, so even broken data cannot loop.
   */
  isAbove(ancestorId: string, id: string): boolean {
    const seen = new Set<string>();
    for (let at = this.byId.get(id)?.supervisorId; at; at = this.byId.get(at)?.supervisorId) {
      if (at === ancestorId) return true;
      if (seen.has(at)) return false;
      seen.add(at);
    }
    return false;
  }
}

/** The rule for `a` alone; `mayTalk` applies it both ways. */
function reaches(org: Org, a: Person, b: Person): boolean {
  if (a.role === "project_admin") return true;
  // Members of one team: the same supervisor.
  if (a.supervisorId !== null && a.supervisorId === b.supervisorId) return true;
  // A supervisor and everyone of their subtree, their own supervisor included from below.
  return a.role === "supervisor" && org.isAbove(a.id, b.id);
}

/**
 * Whether two people may have a direct chat now (ADR-0100 п. 4): both active members with a role of
 * the messenger, and one of them a Project admin, or both of one team, or one in the subtree of the
 * other. A direct chat that no longer passes stays readable and closed for writing (В2).
 */
export function mayTalk(org: Org, aId: string, bId: string): boolean {
  if (aId === bId) return false;
  const a = org.get(aId);
  const b = org.get(bId);
  if (!takesPart(a) || !takesPart(b) || a.deactivated || b.deactivated) return false;
  return reaches(org, a, b) || reaches(org, b, a);
}

/** People `actorId` may start a direct chat with, in the order of `org`. */
export function contacts(org: Org, actorId: string): Person[] {
  return org.all().filter((p) => mayTalk(org, actorId, p.id));
}

/** Who makes groups (ADR-0100 п. 4): a supervisor and the Project admin. */
export const makesGroups = (p: Person | undefined): boolean =>
  p !== undefined && !p.deactivated && (p.role === "supervisor" || p.role === "project_admin");

/**
 * Whether `actorId` may put `memberId` into a group: a Project admin — any active member of the
 * messenger, a supervisor — anyone active of their subtree.
 */
export function mayAddToGroup(org: Org, actorId: string, memberId: string): boolean {
  const actor = org.get(actorId);
  const member = org.get(memberId);
  if (!makesGroups(actor) || !takesPart(member) || member.deactivated) return false;
  if (actor?.role === "project_admin" || actorId === memberId) return true;
  return org.isAbove(actorId, memberId);
}
