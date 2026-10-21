// Operator commands of `auth` (ADR-0002, ADR-0004, ADR-0038): the first Platform admin, a password
// reset, adding a user to a project, deactivating a user and revoking a device. They run on the
// server through the application roles (ADR-0001): sfa_platform for accounts, sfa_app with the
// tenant context for memberships — never as the schema owner.
// Passwords come from the environment or stdin — never from arguments — and are never printed.
import { parseArgs } from "node:util";
import { type AppDatabase, createAppDatabase } from "@sfa/db";
import type { ProjectMembers, ProjectRef } from "../projects/index.ts";
import { AccountAccess, type SecurityLog, UPLOAD_WINDOW_SECONDS } from "./accounts.ts";
import { hashPassword, MIN_PASSWORD_LENGTH } from "./password.ts";
import type { Membership, MembershipRole } from "./roles.ts";
import {
  type AuthDatabase,
  createAccount,
  findAccountByEmail,
  membershipsOf,
  openAuthDatabase,
  revokeSessions,
  setPasswordHash,
} from "./store.ts";

export interface CommandIO {
  env: Record<string, string | undefined>;
  /** One line of output for the operator. */
  print(line: string): void;
  /** Whole stdin; used when the password is not in the environment. */
  readStdin?(): Promise<string>;
  /** Clock; tests move it. */
  now?: () => Date;
  /** Security events of the account commands (ADR-0038 п. 8); the scripts log JSON to stderr. */
  log?: SecurityLog;
}

const EMAIL = /^[^\s@]+@[^\s@]+$/;

/** ADR-0051 п. 3: the error line for a password shorter than the minimum, else `undefined`. */
function shortPassword(password: string): string | undefined {
  return password.length < MIN_PASSWORD_LENGTH
    ? `error: the password must be at least ${MIN_PASSWORD_LENGTH} characters, nothing changed`
    : undefined;
}

function required(io: CommandIO, names: string[]): string[] | undefined {
  const missing = names.filter((n) => !io.env[n]);
  if (missing.length === 0) return names.map((n) => io.env[n] as string);
  io.print(`error: not set: ${missing.join(", ")}`);
  return undefined;
}

/**
 * Creates the first Platform admin from PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD (at least
 * MIN_PASSWORD_LENGTH characters) and optional PLATFORM_ADMIN_NAME. Idempotent: an existing Platform admin with that email is left
 * as is (the password is not changed — use the reset command). Exit code: 0 created or exists.
 */
export async function runCreatePlatformAdmin(io: CommandIO): Promise<number> {
  const vars = required(io, [
    "DATABASE_URL_PLATFORM",
    "PLATFORM_ADMIN_EMAIL",
    "PLATFORM_ADMIN_PASSWORD",
  ]);
  if (!vars) return 1;
  const [url, rawEmail, password] = vars as [string, string, string];
  const email = rawEmail.trim();
  if (!EMAIL.test(email)) {
    io.print("error: PLATFORM_ADMIN_EMAIL is not an email address");
    return 1;
  }
  const name = io.env.PLATFORM_ADMIN_NAME?.trim() || "Platform admin";

  const short = shortPassword(password);
  const db = openAuthDatabase(url);
  try {
    const passwordHash = await hashPassword(password);
    const outcome = await db.transaction(async (tx) => {
      const existing = await findAccountByEmail(tx, email);
      if (existing) return existing.isPlatformAdmin ? "exists" : "not_admin";
      // Checked only for a new admin: every staging deploy re-runs this command (ADR-0051 п. 3).
      if (short) return "short";
      await createAccount(tx, { email, name, isPlatformAdmin: true, passwordHash });
      return "created";
    });
    switch (outcome) {
      case "created":
        io.print(`created Platform admin ${email}`);
        return 0;
      case "exists":
        io.print(`Platform admin ${email} already exists, nothing changed`);
        return 0;
      case "short":
        io.print(short as string);
        return 1;
      default:
        io.print(`error: user ${email} exists and is not a Platform admin, nothing changed`);
        return 1;
    }
  } finally {
    await db.close();
  }
}

/**
 * Sets a new password for `<email>` (the only argument). The password is NEW_PASSWORD or, if it is
 * not set, stdin (trailing newline removed). All sessions of the user are revoked.
 */
export async function runResetPassword(args: string[], io: CommandIO): Promise<number> {
  const vars = required(io, ["DATABASE_URL_PLATFORM"]);
  if (!vars) return 1;
  const email = args[0]?.trim();
  if (args.length !== 1 || !email || !EMAIL.test(email)) {
    io.print("usage: reset-password <email>  (password from NEW_PASSWORD or stdin)");
    return 1;
  }
  const password = io.env.NEW_PASSWORD || (await io.readStdin?.())?.replace(/\r?\n$/, "");
  if (!password) {
    io.print("error: no password: set NEW_PASSWORD or pass it on stdin");
    return 1;
  }
  const short = shortPassword(password);
  if (short) {
    io.print(short);
    return 1;
  }

  const db = openAuthDatabase(vars[0] as string);
  try {
    const passwordHash = await hashPassword(password);
    const revoked = await db.transaction(async (tx) => {
      const account = await findAccountByEmail(tx, email);
      if (!account) return undefined;
      await setPasswordHash(tx, account.id, passwordHash);
      return revokeSessions(tx, { userId: account.id }, new Date());
    });
    if (!revoked) {
      io.print(`error: no user ${email}`);
      return 1;
    }
    io.print(`password of ${email} reset, ${revoked.length} session(s) revoked`);
    return 0;
  } finally {
    await db.close();
  }
}

const ROLES: readonly MembershipRole[] = [
  "project_admin",
  "observer",
  "supervisor",
  "field_worker",
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADD_MEMBER_USAGE =
  "usage: add-project-member --email <email> --name <name> --role <role>" +
  " (--tenant <client name> --project <project name> | --project <project id>)" +
  `  (role: ${ROLES.join(" | ")}; password of a new user from NEW_PASSWORD or stdin)`;

export interface AddMemberArgs {
  email: string;
  name: string;
  role: MembershipRole;
  project: ProjectRef;
}

/** Arguments of `add-project-member`, or the error line for the operator. */
export function parseAddMemberArgs(
  args: string[],
): { ok: true; value: AddMemberArgs } | { ok: false; error: string } {
  let values: Record<string, string | undefined>;
  try {
    ({ values } = parseArgs({
      args,
      strict: true,
      allowPositionals: false,
      options: {
        email: { type: "string" },
        name: { type: "string" },
        role: { type: "string" },
        tenant: { type: "string" },
        project: { type: "string" },
      },
    }) as { values: Record<string, string | undefined> });
  } catch {
    // The message of parseArgs quotes the unknown argument: it may be a misplaced password.
    return { ok: false, error: ADD_MEMBER_USAGE };
  }
  const email = values.email?.trim();
  const name = values.name?.trim();
  const role = values.role?.trim();
  const tenant = values.tenant?.trim();
  const project = values.project?.trim();
  if (!email || !name || !role || !project || tenant === "") {
    return { ok: false, error: ADD_MEMBER_USAGE };
  }
  if (!EMAIL.test(email)) return { ok: false, error: "error: --email is not an email address" };
  if (role === "platform_admin") {
    return {
      ok: false,
      error: "error: Platform admin is not a project role; use auth:create-platform-admin",
    };
  }
  if (!(ROLES as readonly string[]).includes(role)) {
    return { ok: false, error: `error: --role must be one of: ${ROLES.join(", ")}` };
  }
  if (tenant === undefined && !UUID.test(project)) {
    return { ok: false, error: "error: --project is not a project id; give --tenant with a name" };
  }
  const ref: ProjectRef = tenant === undefined ? { id: project } : { tenant, name: project };
  return { ok: true, value: { email, name, role: role as MembershipRole, project: ref } };
}

/** RFC-0 «Тенантность и доступ»: these roles are members of exactly one project. */
const ONE_PROJECT_ROLES: readonly MembershipRole[] = ["field_worker", "supervisor"];

/**
 * RFC-0: a field worker or supervisor is a member of exactly one project. Checked against all
 * memberships of the user, in every tenant. `undefined` — the membership may be added.
 */
export function membershipConflict(
  existing: readonly Pick<Membership, "projectId" | "role">[],
  projectId: string,
  role: MembershipRole,
): string | undefined {
  const same = existing.find((m) => m.projectId === projectId);
  if (same) {
    return same.role === role
      ? undefined
      : `already a member of this project as ${same.role}; the role is not changed`;
  }
  const mobile = existing.find((m) => ONE_PROJECT_ROLES.includes(m.role));
  if (mobile) {
    return `is a ${mobile.role} of another project; a ${mobile.role} is a member of exactly one project`;
  }
  if (ONE_PROJECT_ROLES.includes(role) && existing.length > 0) {
    return `is a member of another project; a ${role} is a member of exactly one project`;
  }
  return undefined;
}

/**
 * Adds a user to an existing project with a project role (ADR-0004, S0-T1):
 * `add-project-member --email … --name … --role … --tenant <client> --project <project>` (names,
 * case-insensitive) or `--project <id>`. A user with that email that
 * does not exist yet is created as a global account; the password is NEW_PASSWORD or stdin and is
 * needed only then. An existing user keeps their name and password. Idempotent: the same membership
 * again changes nothing. Exit code: 0 added or already there, 1 refused or invalid.
 */
export async function runAddProjectMember(
  args: string[],
  io: CommandIO,
  /** `projectMembers` of the `projects` module; passed in so that `auth` does not import it. */
  openProjects: (appDb: AppDatabase, platformDb: AuthDatabase) => ProjectMembers,
): Promise<number> {
  const parsed = parseAddMemberArgs(args);
  if (!parsed.ok) {
    io.print(parsed.error);
    return 1;
  }
  const vars = required(io, ["DATABASE_URL_PLATFORM", "DATABASE_URL_APP"]);
  if (!vars) return 1;
  const [platformUrl, appUrl] = vars as [string, string];
  const { email, name, role, project } = parsed.value;

  const platformDb = openAuthDatabase(platformUrl);
  const appDb = createAppDatabase(appUrl);
  try {
    const members = openProjects(appDb, platformDb);
    const target = await members.find(project);
    if (!target) {
      io.print(
        "id" in project
          ? `error: no project ${project.id}`
          : `error: no project "${project.name}" of client "${project.tenant}"`,
      );
      return 1;
    }
    const projectId = target.id;

    // The password is read only for a new user: an existing account keeps its own.
    let account = await platformDb.transaction((tx) => findAccountByEmail(tx, email));
    let created = false;
    if (!account) {
      const password = io.env.NEW_PASSWORD || (await io.readStdin?.())?.replace(/\r?\n$/, "");
      if (!password) {
        io.print(
          `error: no user ${email} yet and no password: set NEW_PASSWORD or pass it on stdin`,
        );
        return 1;
      }
      const short = shortPassword(password);
      if (short) {
        io.print(short);
        return 1;
      }
      const passwordHash = await hashPassword(password);
      const outcome = await platformDb.transaction(async (tx) => {
        const raced = await findAccountByEmail(tx, email);
        if (raced) return { account: raced, created: false };
        const id = await createAccount(tx, { email, name, isPlatformAdmin: false, passwordHash });
        return {
          account: { id, email, name, isPlatformAdmin: false, passwordHash, deactivatedAt: null },
          created: true,
        };
      });
      ({ account, created } = outcome);
    }

    const existing = await platformDb.transaction((tx) => membershipsOf(tx, account.id));
    const conflict = membershipConflict(existing, projectId, role);
    if (conflict) {
      io.print(`error: user ${email} ${conflict}; nothing changed`);
      return 1;
    }
    if (created) io.print(`created user ${email}`);
    else if (account.name !== name) {
      io.print(`user ${email} exists as "${account.name}", name and password not changed`);
    }
    const added = await members.add({
      tenantId: target.tenantId,
      projectId,
      userId: account.id,
      role,
    });
    io.print(
      added
        ? `added ${email} to project "${target.name}" as ${role}`
        : `${email} is already ${role} of project "${target.name}", nothing changed`,
    );
    return 0;
  } finally {
    await Promise.all([platformDb.close(), appDb.close()]);
  }
}

/**
 * Common part of the account commands: DATABASE_URL_PLATFORM, `<email>` and `extra` more
 * arguments; `run` gets the account access and the user id. Unknown email — exit code 1.
 */
async function withAccount(
  args: string[],
  io: CommandIO,
  usage: string,
  extra: number,
  run: (access: AccountAccess, userId: string, email: string) => Promise<number>,
): Promise<number> {
  const vars = required(io, ["DATABASE_URL_PLATFORM"]);
  if (!vars) return 1;
  const email = args[0]?.trim();
  if (args.length !== 1 + extra || !email || !EMAIL.test(email)) {
    io.print(`usage: ${usage}`);
    return 1;
  }
  const db = openAuthDatabase(vars[0] as string);
  try {
    const account = await db.transaction((tx) => findAccountByEmail(tx, email));
    if (!account) {
      io.print(`error: no user ${email}`);
      return 1;
    }
    return await run(new AccountAccess(db, UPLOAD_WINDOW_SECONDS, io.now), account.id, email);
  } finally {
    await db.close();
  }
}

/**
 * Deactivates `<email>` (ADR-0038): no sign-in, admin sessions end, the mobile outbox is accepted
 * for 7 days, then the app wipes its data. Idempotent: an already deactivated user keeps the date.
 */
export function runDeactivateUser(args: string[], io: CommandIO): Promise<number> {
  return withAccount(args, io, "deactivate-user <email>", 0, async (access, userId, email) => {
    const result = await access.deactivate(userId, io.log);
    if (!result.found) throw new Error("account disappeared");
    const until = result.uploadUntil.toISOString();
    io.print(
      result.changed
        ? `deactivated ${email}; outbox accepted until ${until}`
        : `${email} is already deactivated (since ${result.deactivatedAt.toISOString()}), outbox accepted until ${until}, nothing changed`,
    );
    return 0;
  });
}

/** Reactivates `<email>`. Idempotent: an active user — "nothing changed". */
export function runReactivateUser(args: string[], io: CommandIO): Promise<number> {
  return withAccount(args, io, "reactivate-user <email>", 0, async (access, userId, email) => {
    const result = await access.reactivate(userId, io.log);
    if (!result.found) throw new Error("account disappeared");
    io.print(result.changed ? `reactivated ${email}` : `${email} is active, nothing changed`);
    return 0;
  });
}

/** Devices of `<email>`: one line each, the id is what `revoke-device` takes. */
export function runListDevices(args: string[], io: CommandIO): Promise<number> {
  return withAccount(args, io, "list-devices <email>", 0, async (access, userId, email) => {
    const devices = await access.devices(userId);
    if (devices.length === 0) io.print(`${email} has no devices`);
    for (const d of devices) {
      const state = d.revokedAt ? `revoked ${d.revokedAt.toISOString()}` : "active";
      io.print(
        `${d.id}  ${d.model}, OS ${d.osVersion}, app ${d.appVersion}, last sign-in ${d.lastSignInAt.toISOString()}, ${state}`,
      );
    }
    return 0;
  });
}

/**
 * Revokes one device of `<email>` (ADR-0038): its sessions end, its next refresh tells the app to
 * wipe local data; other devices are not touched. Idempotent.
 */
export function runRevokeDevice(args: string[], io: CommandIO): Promise<number> {
  const usage = "revoke-device <email> <device id>  (ids: list-devices <email>)";
  const deviceId = args[1]?.trim();
  if (args.length === 2 && !(deviceId && UUID.test(deviceId))) {
    io.print(`usage: ${usage}`);
    return Promise.resolve(1);
  }
  return withAccount(args, io, usage, 1, async (access, userId, email) => {
    const result = await access.revokeDevice(userId, (deviceId as string).toLowerCase(), io.log);
    if (!result.found) {
      io.print(`error: ${email} has no device ${deviceId}`);
      return 1;
    }
    io.print(
      result.changed
        ? `revoked device ${deviceId} of ${email}`
        : `device ${deviceId} of ${email} is already revoked (${result.revokedAt.toISOString()}), nothing changed`,
    );
    return 0;
  });
}
