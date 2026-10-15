// Operator commands of `auth` (ADR-0002): the first Platform admin and a password reset. They run
// on the server through the sfa_platform role (ADR-0001, ADR-0004), never as the schema owner.
// Passwords come from the environment or stdin — never from arguments — and are never printed.
import { hashPassword } from "./password.ts";
import {
  createAccount,
  findAccountByEmail,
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
}

const EMAIL = /^[^\s@]+@[^\s@]+$/;

function required(io: CommandIO, names: string[]): string[] | undefined {
  const missing = names.filter((n) => !io.env[n]);
  if (missing.length === 0) return names.map((n) => io.env[n] as string);
  io.print(`error: not set: ${missing.join(", ")}`);
  return undefined;
}

/**
 * Creates the first Platform admin from PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD (and
 * optional PLATFORM_ADMIN_NAME). Idempotent: an existing Platform admin with that email is left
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

  const db = openAuthDatabase(url);
  try {
    const passwordHash = await hashPassword(password);
    const outcome = await db.transaction(async (tx) => {
      const existing = await findAccountByEmail(tx, email);
      if (existing) return existing.isPlatformAdmin ? "exists" : "not_admin";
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
