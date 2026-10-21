// Import of the users of a project from CSV or XLSX (task 4.3, ADR-0052): every row goes through the
// users service of 4.2, so the rules of ADR-0051 (existing email, one project, cycle, shared
// account) are the same as on the screen. A row with an error is skipped; the others are imported.
// Generated passwords are in the answer only, once.
import type { CurrentUser, SecurityLog } from "../auth/index.ts";
import type { importFiles } from "../catalog/index.ts";
import {
  type Table,
  type UserColumn,
  type UserRow,
  type UserRowError,
  type UserRowErrorCode,
  UsersFileError,
  userRows,
} from "./user-rows.ts";
import type { MemberRow, UserChange, UserRefusal, UsersService } from "./users.ts";

/** The catalog's reader of import files, given by the app wiring (ADR-0052). */
export type ImportFiles = typeof importFiles;

export interface Credential {
  row: number;
  email: string;
  name: string;
  /** Generated, shown once: the server keeps only its hash. */
  password: string;
}

export interface ImportedUsers {
  /** New accounts: each has a password in `credentials`. */
  created: number;
  /** Accounts that existed (ADR-0051 п. 4): only the membership is added, the password stays. */
  joined: number;
  /** Members whose name, role or supervisor the file changed. */
  updated: number;
  /** Members the file matches exactly. */
  unchanged: number;
  errors: UserRowError[];
  credentials: Credential[];
}

export type ImportRefusal =
  | { ok: false; reason: "not_found" | "forbidden" }
  | { ok: false; reason: "invalid_file"; message: string };

/** How a refusal of the users service reads in a row of the file. */
const ROW_REFUSALS: Partial<Record<UserRefusal, readonly [UserRowErrorCode, UserColumn, string]>> =
  {
    already_member: ["already_member", "email", "Already a member of the project"],
    other_client: [
      "other_client",
      "email",
      "This email belongs to a user of another client: only Platform admin adds them",
    ],
    other_project: [
      "other_project",
      "email",
      "A field worker or supervisor is a member of exactly one project",
    ],
    supervisor_unknown: [
      "unknown_supervisor",
      "supervisor_email",
      "Not a supervisor of this project",
    ],
    supervisor_not_allowed: [
      "supervisor_not_allowed",
      "supervisor_email",
      "Only a field worker or supervisor reports to a supervisor",
    ],
    cycle: [
      "cycle",
      "supervisor_email",
      "Cycle in the org structure: this supervisor reports to the user",
    ],
    shared_account: [
      "shared_account",
      "name",
      "The account is also a member of other projects: only Platform admin renames it",
    ],
    self: ["self", "role", "You cannot change your own role"],
  };

const MOBILE = new Set(["supervisor", "field_worker"]);

export class UsersImport {
  private readonly users: UsersService;
  private readonly files: ImportFiles;

  constructor(deps: { users: UsersService; files: ImportFiles }) {
    this.users = deps.users;
    this.files = deps.files;
  }

  async import(
    user: CurrentUser,
    projectId: string,
    file: { format: "csv" | "xlsx"; content: Buffer },
    log?: SecurityLog,
  ): Promise<{ ok: true; value: ImportedUsers } | ImportRefusal> {
    // Rights first: a supervisor gets 403 whatever the file is.
    const listed = await this.users.list(user, projectId, {});
    if (!listed.ok)
      return { ok: false, reason: listed.reason === "forbidden" ? "forbidden" : "not_found" };

    const table = await this.files.read(file.format, file.content);
    if (!table.ok) return { ok: false, reason: "invalid_file", message: table.message };
    let parsed: ReturnType<typeof userRows>;
    try {
      parsed = userRows(table.value satisfies Table);
    } catch (err) {
      if (err instanceof UsersFileError) {
        return { ok: false, reason: "invalid_file", message: err.message };
      }
      throw err;
    }

    const run = new ImportRun(this.users, user, projectId, listed.value, parsed, log);
    run.check(parsed.users);
    for (const row of parsed.users) await run.apply(row);
    const summary = run.summary();
    log?.info(
      {
        event: "projects.users_imported",
        project_id: projectId,
        by: user.id,
        created: summary.created,
        joined: summary.joined,
        updated: summary.updated,
        unchanged: summary.unchanged,
        errors: summary.errors.length,
      },
      "users imported",
    );
    return { ok: true, value: summary };
  }
}

/** One import: the members as the file changes them, and the outcome of each row. */
class ImportRun {
  /** Members of the project by lower-case email, kept current as rows are applied. */
  private readonly members = new Map<string, MemberRow>();
  /** Rows of the file that passed the checks so far, by lower-case email. */
  private readonly rows = new Map<string, UserRow>();
  /** Rows already applied (`true`) or refused (`false`), by lower-case email. */
  private readonly done = new Map<string, boolean>();
  private readonly counts = { created: 0, joined: 0, updated: 0, unchanged: 0 };
  private readonly credentials: Credential[] = [];
  private readonly errors: UserRowError[];
  private readonly headers: Record<UserColumn, string>;
  private readonly users: UsersService;
  private readonly user: CurrentUser;
  private readonly projectId: string;
  private readonly log: SecurityLog | undefined;

  constructor(
    users: UsersService,
    user: CurrentUser,
    projectId: string,
    members: MemberRow[],
    file: { errors: UserRowError[]; headers: Record<UserColumn, string> },
    log: SecurityLog | undefined,
  ) {
    this.users = users;
    this.user = user;
    this.projectId = projectId;
    this.log = log;
    for (const m of members) this.members.set(key(m.email), m);
    this.errors = [...file.errors];
    this.headers = file.headers;
  }

  /**
   * Checks of the org structure the file will make (ADR-0052 п. 5): the supervisor is a supervisor
   * after the import — in the file, which may name them below their reports, or in the project —
   * and no chain of supervisors comes back to the row. The service checks again on each write.
   */
  check(rows: UserRow[]): void {
    for (const row of rows) this.rows.set(key(row.email), row);
    // Against the whole file first: a refused row must not change the verdict on the others.
    const refusals: [UserRow, "unknown_supervisor" | "cycle", string][] = [];
    for (const row of rows) {
      const sup = row.supervisorEmail;
      if (!sup) continue;
      if (this.finalRole(sup) !== "supervisor") {
        refusals.push([
          row,
          "unknown_supervisor",
          "Not a supervisor of this project or of this file",
        ]);
      } else if (this.chainReaches(sup, key(row.email))) {
        refusals.push([
          row,
          "cycle",
          "Cycle in the org structure: this supervisor reports to the user",
        ]);
      }
    }
    for (const [row, code, message] of refusals)
      this.refuse(row, code, "supervisor_email", message);
  }

  /** Applies a row after the row of its supervisor, wherever that row is in the file. */
  async apply(row: UserRow, path: ReadonlySet<string> = new Set()): Promise<void> {
    const email = key(row.email);
    if (this.done.has(email) || !this.rows.has(email)) return;
    const sup = row.supervisorEmail;
    const supRow = sup ? this.rows.get(sup) : undefined;
    // `path` stops a cycle the checks missed; the service then refuses the row.
    if (sup && supRow && !path.has(sup)) await this.apply(supRow, new Set([...path, email]));
    // `undefined` — the file has no supervisor column: the supervisor stays.
    let supervisorId: string | null | undefined = sup;
    if (sup) {
      const supMember = this.members.get(sup);
      if (supMember?.role !== "supervisor") {
        this.refuse(
          row,
          "unknown_supervisor",
          "supervisor_email",
          this.done.get(sup) === false
            ? "The row of this supervisor has an error"
            : "Not a supervisor of this project",
        );
        return;
      }
      supervisorId = supMember.id;
    }

    const member = this.members.get(email);
    if (member) await this.update(row, member, supervisorId);
    else await this.create(row, supervisorId ?? null);
  }

  summary(): ImportedUsers {
    return {
      ...this.counts,
      errors: [...this.errors].sort((a, b) => a.row - b.row),
      credentials: [...this.credentials].sort((a, b) => a.row - b.row),
    };
  }

  private async create(row: UserRow, supervisorId: string | null): Promise<void> {
    const result = await this.users.create(
      this.user,
      this.projectId,
      { email: row.email, name: row.name, role: row.role, supervisorId },
      this.log,
    );
    if (!result.ok) return this.refused(row, result.reason);
    const { member, password } = result.value;
    this.members.set(key(row.email), member);
    this.done.set(key(row.email), true);
    if (password === null) this.counts.joined += 1;
    else {
      // A new account, or one without memberships that got a new password (ADR-0051 п. 4).
      this.counts.created += 1;
      this.credentials.push({ row: row.row, email: member.email, name: member.name, password });
    }
  }

  /** `supervisorId` left out — the file has no supervisor column: the supervisor stays. */
  private async update(
    row: UserRow,
    member: MemberRow,
    supervisorId: string | null | undefined,
  ): Promise<void> {
    const change: UserChange = {};
    if (row.name !== member.name) change.name = row.name;
    if (row.role !== member.role) change.role = row.role;
    const wanted = !MOBILE.has(row.role)
      ? null
      : supervisorId === undefined
        ? member.supervisorId
        : supervisorId;
    if (wanted !== member.supervisorId) change.supervisorId = wanted;
    if (Object.keys(change).length === 0) {
      this.done.set(key(row.email), true);
      this.counts.unchanged += 1;
      return;
    }
    const result = await this.users.update(this.user, this.projectId, member.id, change, this.log);
    if (!result.ok) return this.refused(row, result.reason);
    this.members.set(key(row.email), result.value.member);
    // A supervisor who stopped being one: the reports went to their own supervisor (ADR-0051 п. 6).
    const moved = new Set(result.value.movedReports);
    for (const [email, m] of this.members) {
      if (moved.has(m.id)) this.members.set(email, { ...m, supervisorId: member.supervisorId });
    }
    this.done.set(key(row.email), true);
    this.counts.updated += 1;
  }

  /** Role after the import: the file's, or the project's for a member not in the file. */
  private finalRole(email: string): string | undefined {
    return this.rows.get(email)?.role ?? this.members.get(email)?.role;
  }

  /** Supervisor after the import, by email: the file's when it says, otherwise the project's. */
  private finalSupervisor(email: string): string | null {
    const row = this.rows.get(email);
    if (row && !MOBILE.has(row.role)) return null;
    if (row && row.supervisorEmail !== undefined) return row.supervisorEmail;
    // A supervisor the file demotes hands the reports to their own supervisor at that moment, the
    // project's one (ADR-0051 п. 6): the same walk as the service's.
    let up = this.memberById(this.members.get(email)?.supervisorId);
    while (up && this.finalRole(key(up.email)) !== "supervisor") {
      up = this.memberById(up.supervisorId);
    }
    return up ? key(up.email) : null;
  }

  private memberById(id: string | null | undefined): MemberRow | undefined {
    return id ? [...this.members.values()].find((m) => m.id === id) : undefined;
  }

  /** Whether the chain of supervisors from `from` up reaches `target`. */
  private chainReaches(from: string, target: string): boolean {
    const seen = new Set<string>();
    for (let at: string | null = from; at !== null; at = this.finalSupervisor(at)) {
      if (at === target) return true;
      if (seen.has(at)) return false; // a cycle above that does not pass the row: its own rows fail
      seen.add(at);
    }
    return false;
  }

  private refused(row: UserRow, reason: UserRefusal): void {
    const known = ROW_REFUSALS[reason];
    if (known) this.refuse(row, known[0], known[1], known[2]);
    else {
      this.refuse(
        row,
        "conflict",
        undefined,
        "The user changed during the import: import the file again",
      );
    }
  }

  private refuse(
    row: UserRow,
    code: UserRowErrorCode,
    column: UserColumn | undefined,
    message: string,
  ): void {
    this.rows.delete(key(row.email));
    this.done.set(key(row.email), false);
    this.errors.push({
      row: row.row,
      ...(column ? { column: this.headers[column] } : {}),
      code,
      message,
    });
  }
}

const key = (email: string) => email.toLowerCase();
