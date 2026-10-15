// S0-U6 first Platform admin and S0-U11 password reset: operator commands through sfa_platform.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { testSecret } from "../../../test/secrets.ts";
import { SURFACES } from "../../app.ts";
import { type CommandIO, runCreatePlatformAdmin, runResetPassword } from "./commands.ts";

let h: Harness;
beforeAll(async () => {
  h = await harness();
});
afterAll(() => h.close());

function io(env: Record<string, string>, stdin?: string) {
  const out: string[] = [];
  const value: CommandIO = {
    env: { DATABASE_URL_PLATFORM: h.db.platformUrl, ...env },
    print: (line) => out.push(line),
    ...(stdin === undefined ? {} : { readStdin: async () => stdin }),
  };
  return { io: value, out };
}

const adminLogin = (email: string, password: string) =>
  h.app.inject({
    method: "POST",
    url: `${SURFACES.admin.prefix}/auth/login`,
    payload: { email, password },
  });

describe("S0-U6 first Platform admin", () => {
  const NEW_ADMIN = "ops@octomatica.test";
  const SECRET = testSecret("bootstrap");

  test("creates a Platform admin who can sign in; a second run creates no duplicate", async () => {
    const env = { PLATFORM_ADMIN_EMAIL: NEW_ADMIN, PLATFORM_ADMIN_PASSWORD: SECRET };
    const first = io(env);
    expect(await runCreatePlatformAdmin(first.io)).toBe(0);
    expect(first.out).toEqual([`created Platform admin ${NEW_ADMIN}`]);

    const login = await adminLogin(NEW_ADMIN, SECRET);
    expect(login.statusCode).toBe(200);
    expect(login.json().user).toMatchObject({
      email: NEW_ADMIN,
      is_platform_admin: true,
      name: "Platform admin",
    });

    const second = io({
      ...env,
      PLATFORM_ADMIN_EMAIL: "OPS@octomatica.test",
      PLATFORM_ADMIN_PASSWORD: "other",
    });
    expect(await runCreatePlatformAdmin(second.io)).toBe(0);
    expect(second.out).toEqual([
      "Platform admin OPS@octomatica.test already exists, nothing changed",
    ]);
    const rows = await query(
      h.db.ownerUrl,
      `SELECT count(*)::int AS n FROM "user" WHERE lower(email) = $1`,
      [NEW_ADMIN],
    );
    expect(rows[0]?.n).toBe(1);
    // The password of the existing admin is not changed by a re-run.
    expect((await adminLogin(NEW_ADMIN, SECRET)).statusCode).toBe(200);
    expect([...first.out, ...second.out].join("\n")).not.toContain(SECRET);
  });

  test("an existing non-admin with that email is reported, not promoted", async () => {
    const run = io({ PLATFORM_ADMIN_EMAIL: USERS.observer.email, PLATFORM_ADMIN_PASSWORD: "x" });
    expect(await runCreatePlatformAdmin(run.io)).toBe(1);
    expect(run.out[0]).toMatch(/exists and is not a Platform admin/);
    const [row] = await query(h.db.ownerUrl, `SELECT is_platform_admin FROM "user" WHERE id = $1`, [
      USERS.observer.id,
    ]);
    expect(row?.is_platform_admin).toBe(false);
  });

  test("missing or invalid variables are named, values are not printed", async () => {
    const missing = io({ DATABASE_URL_PLATFORM: "" });
    expect(await runCreatePlatformAdmin(missing.io)).toBe(1);
    expect(missing.out).toEqual([
      "error: not set: DATABASE_URL_PLATFORM, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD",
    ]);
    const invalid = io({ PLATFORM_ADMIN_EMAIL: "not-an-email", PLATFORM_ADMIN_PASSWORD: SECRET });
    expect(await runCreatePlatformAdmin(invalid.io)).toBe(1);
    expect(invalid.out.join("\n")).not.toContain(SECRET);
  });
});

describe("S0-U11 password reset by an operator", () => {
  const NEW_PASSWORD = testSecret("reset");

  test("old password stops working, the new one works, all refresh tokens are revoked", async () => {
    const before = await adminLogin(USERS.projectAdmin.email, PASSWORD);
    expect(before.statusCode).toBe(200);
    const cookie = String(before.headers["set-cookie"]).split(";")[0];

    const run = io({ NEW_PASSWORD });
    expect(await runResetPassword([USERS.projectAdmin.email], run.io)).toBe(0);
    expect(run.out).toEqual([
      `password of ${USERS.projectAdmin.email} reset, 1 session(s) revoked`,
    ]);
    expect(run.out.join("\n")).not.toContain(NEW_PASSWORD);

    expect((await adminLogin(USERS.projectAdmin.email, PASSWORD)).statusCode).toBe(401);
    expect((await adminLogin(USERS.projectAdmin.email, NEW_PASSWORD)).statusCode).toBe(200);
    const refresh = await h.app.inject({
      method: "POST",
      url: `${SURFACES.admin.prefix}/auth/refresh`,
      headers: { cookie },
    });
    expect(refresh.statusCode).toBe(401);
  });

  test("password from stdin when NEW_PASSWORD is not set", async () => {
    const password = testSecret("stdin");
    const run = io({}, `${password}\n`);
    expect(await runResetPassword([USERS.observer.email], run.io)).toBe(0);
    expect((await adminLogin(USERS.observer.email, password)).statusCode).toBe(200);
  });

  test("usage errors: no email, extra arguments, unknown user, no password", async () => {
    const usage = io({ NEW_PASSWORD });
    expect(await runResetPassword([], usage.io)).toBe(1);
    expect(await runResetPassword(["a@example.test", NEW_PASSWORD], usage.io)).toBe(1);
    expect(usage.out.every((l) => l.startsWith("usage:"))).toBe(true);

    const unknown = io({ NEW_PASSWORD });
    expect(await runResetPassword(["nobody@example.test"], unknown.io)).toBe(1);
    expect(unknown.out).toEqual(["error: no user nobody@example.test"]);

    const empty = io({}, "\n");
    expect(await runResetPassword([USERS.observer.email], empty.io)).toBe(1);
    expect(empty.out).toEqual(["error: no password: set NEW_PASSWORD or pass it on stdin"]);

    expect(
      await runResetPassword([USERS.observer.email], io({ DATABASE_URL_PLATFORM: "" }).io),
    ).toBe(1);
  });

  test("the script reads the password from stdin and never prints it", async () => {
    const script = fileURLToPath(new URL("../../../scripts/reset-password.ts", import.meta.url));
    const secret = testSecret("piped");
    const output = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [script, USERS.supervisor.email],
        { env: { PATH: process.env.PATH, DATABASE_URL_PLATFORM: h.db.platformUrl } },
        (err, stdout, stderr) => (err ? reject(err) : resolve(stdout + stderr)),
      );
      child.stdin?.end(`${secret}\n`);
    });
    expect(output).toContain(`password of ${USERS.supervisor.email} reset`);
    expect(output).not.toContain(secret);
    expect((await adminLogin(USERS.supervisor.email, secret)).statusCode).toBe(200);
  });
});
