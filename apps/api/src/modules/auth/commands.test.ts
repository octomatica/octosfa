// S0-U6 first Platform admin, S0-U11 password reset and S3-7 deactivation and device revocation
// (task 3.10): operator commands through sfa_platform.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { testSecret } from "../../../test/secrets.ts";
import { SURFACES } from "../../app.ts";
import {
  type CommandIO,
  runCreatePlatformAdmin,
  runDeactivateUser,
  runListDevices,
  runReactivateUser,
  runResetPassword,
  runRevokeDevice,
} from "./commands.ts";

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
      PLATFORM_ADMIN_PASSWORD: testSecret("other"),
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
    const run = io({ PLATFORM_ADMIN_EMAIL: USERS.observer.email, PLATFORM_ADMIN_PASSWORD: SECRET });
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
    // An existing admin with a short password is fine: every staging deploy re-runs the command.
    const rerun = io({
      PLATFORM_ADMIN_EMAIL: USERS.platformAdmin.email,
      PLATFORM_ADMIN_PASSWORD: "short",
    });
    expect(await runCreatePlatformAdmin(rerun.io)).toBe(0);
    const short = io({
      PLATFORM_ADMIN_EMAIL: "short@octomatica.test",
      PLATFORM_ADMIN_PASSWORD: "123456789",
    });
    expect(await runCreatePlatformAdmin(short.io)).toBe(1);
    expect(short.out).toEqual([
      "error: the password must be at least 10 characters, nothing changed",
    ]);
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

    // ADR-0051 п. 3: at least 10 characters; the stored hash is not touched.
    const hashOf = async () =>
      (
        await query(h.db.ownerUrl, `SELECT password_hash FROM "user" WHERE id = $1`, [
          USERS.observer.id,
        ])
      )[0]?.password_hash;
    const before = await hashOf();
    const short = io({ NEW_PASSWORD: "123456789" });
    expect(await runResetPassword([USERS.observer.email], short.io)).toBe(1);
    expect(short.out).toEqual([
      "error: the password must be at least 10 characters, nothing changed",
    ]);
    expect(await hashOf()).toBe(before);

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

describe("S3-7 deactivation and device revocation by an operator", () => {
  const AT = new Date("2026-10-20T09:00:00Z");
  const withClock = (env: Record<string, string> = {}) => {
    const run = io(env);
    run.io.now = () => AT;
    return run;
  };
  const email = USERS.fieldWorker.email;

  /** Output of a script, with ` (exit N)` appended when it fails. */
  function runScript(name: string, args: string[]): Promise<string> {
    const script = fileURLToPath(new URL(`../../../scripts/${name}.ts`, import.meta.url));
    return new Promise<string>((resolve) => {
      execFile(
        process.execPath,
        [script, ...args],
        { env: { PATH: process.env.PATH, DATABASE_URL_PLATFORM: h.db.platformUrl } },
        (err, stdout, stderr) => resolve(stdout + stderr + (err ? ` (exit ${err.code})` : "")),
      );
    });
  }

  test("list and revoke a device; a second revocation changes nothing", async () => {
    const login = await h.app.inject({
      method: "POST",
      url: `${SURFACES.mobile.prefix}/auth/login`,
      payload: { email, password: PASSWORD, device: DEVICE },
    });
    expect(login.statusCode).toBe(200);

    const list = withClock();
    expect(await runListDevices([email], list.io)).toBe(0);
    expect(list.out).toHaveLength(1);
    expect(list.out[0]).toMatch(
      /^[0-9a-f-]{36} {2}Samsung Galaxy A15, OS Android 14, app 0\.1\.0, last sign-in .+, active$/,
    );
    const id = list.out[0]?.slice(0, 36) as string;

    const revoke = withClock();
    expect(await runRevokeDevice([email, id.toUpperCase()], revoke.io)).toBe(0);
    expect(revoke.out).toEqual([`revoked device ${id.toUpperCase()} of ${email}`]);
    const again = withClock();
    expect(await runRevokeDevice([email, id], again.io)).toBe(0);
    expect(again.out).toEqual([
      `device ${id} of ${email} is already revoked (${AT.toISOString()}), nothing changed`,
    ]);
    const after = withClock();
    await runListDevices([email], after.io);
    expect(after.out[0]).toMatch(new RegExp(`, revoked ${AT.toISOString()}$`));

    const refresh = await h.app.inject({
      method: "POST",
      url: `${SURFACES.mobile.prefix}/auth/refresh`,
      payload: { refresh_token: login.json().refresh_token },
    });
    expect(refresh.statusCode).toBe(403);
    expect(refresh.json().code).toBe("device_revoked");
  });

  test("deactivate and reactivate, both idempotent", async () => {
    const until = new Date(AT.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const first = withClock();
    const events: unknown[] = [];
    first.io.log = { info: () => {}, warn: (o: unknown) => events.push(o) };
    expect(await runDeactivateUser([email], first.io)).toBe(0);
    expect(events).toEqual([expect.objectContaining({ event: "auth.user_deactivated" })]);
    expect(first.out).toEqual([`deactivated ${email}; outbox accepted until ${until}`]);
    const second = withClock();
    expect(await runDeactivateUser([email], second.io)).toBe(0);
    expect(second.out).toEqual([
      `${email} is already deactivated (since ${AT.toISOString()}), outbox accepted until ${until}, nothing changed`,
    ]);
    const [row] = await query(h.db.ownerUrl, `SELECT deactivated_at FROM "user" WHERE id = $1`, [
      USERS.fieldWorker.id,
    ]);
    expect(row?.deactivated_at).toEqual(AT);

    const back = withClock();
    expect(await runReactivateUser([email], back.io)).toBe(0);
    expect(back.out).toEqual([`reactivated ${email}`]);
    const active = withClock();
    expect(await runReactivateUser([email], active.io)).toBe(0);
    expect(active.out).toEqual([`${email} is active, nothing changed`]);
  });

  test("usage errors: arguments, unknown user, unknown device, no database", async () => {
    const usage = withClock();
    expect(await runDeactivateUser([], usage.io)).toBe(1);
    expect(await runReactivateUser([email, "extra"], usage.io)).toBe(1);
    expect(await runListDevices(["not-an-email"], usage.io)).toBe(1);
    expect(await runRevokeDevice([email], usage.io)).toBe(1);
    expect(await runRevokeDevice([email, "not-a-uuid"], usage.io)).toBe(1);
    expect(usage.out.every((l) => l.startsWith("usage:"))).toBe(true);

    const unknown = withClock();
    expect(await runDeactivateUser(["nobody@example.test"], unknown.io)).toBe(1);
    expect(unknown.out).toEqual(["error: no user nobody@example.test"]);

    const device = "0d000000-0000-4000-8000-0000000000ff";
    const noDevice = withClock();
    expect(await runRevokeDevice([USERS.observer.email, device], noDevice.io)).toBe(1);
    expect(noDevice.out).toEqual([`error: ${USERS.observer.email} has no device ${device}`]);
    const none = withClock();
    expect(await runListDevices([USERS.observer.email], none.io)).toBe(0);
    expect(none.out).toEqual([`${USERS.observer.email} has no devices`]);

    expect(await runDeactivateUser([email], io({ DATABASE_URL_PLATFORM: "" }).io)).toBe(1);
  });

  test("the scripts run the commands", async () => {
    const user = USERS.supervisor.email;
    expect(await runScript("list-devices", [user])).toContain(`${user} has no devices`);
    expect(await runScript("deactivate-user", [user])).toContain(`deactivated ${user}`);
    expect(await runScript("reactivate-user", [user])).toContain(`reactivated ${user}`);
    const device = "0d000000-0000-4000-8000-0000000000ff";
    expect(await runScript("revoke-device", [user, device])).toBe(
      `error: ${user} has no device ${device}\n (exit 1)`,
    );
  });
});
