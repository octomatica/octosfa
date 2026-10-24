// `send-test-push` (task P.7, ADR-0121) against Postgres and a fake FCM: one visible push per live
// device of a member, never a token in the output; a gone token is cleared; refusals of arguments,
// environment and unknown people.
import { pushDataSchema } from "@sfa/config";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  addPushDevice,
  createWorld,
  migratedDatabase,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { type FakeFcm, fcmError, startFakeFcm } from "../../test/fcm.ts";
import { createFcmClient, type FcmClient } from "./fcm.ts";
import { parseArgs, runSendTestPush, USAGE } from "./test-push.ts";

let db: TestDatabase;
let fake: FakeFcm;
let fcm: FcmClient;
let a: World;
let b: World;

beforeAll(async () => {
  [db, fake] = await Promise.all([migratedDatabase(), startFakeFcm()]);
  fcm = createFcmClient(fake.account, { endpoint: fake.url });
  a = await createWorld(db.ownerUrl, "Test push A");
  b = await createWorld(db.ownerUrl, "Test push B");
  // The worker of A is also a member of B: one push per device, not per project.
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'field_worker')`,
    [b.tenant, b.project, a.worker],
  );
});

afterAll(async () => {
  await fake?.stop();
});

beforeEach(async () => {
  fake.reset();
  await query(db.ownerUrl, "DELETE FROM auth_session");
  await query(db.ownerUrl, "DELETE FROM device");
});

const email = async (user: string) =>
  (await query<{ email: string }>(db.ownerUrl, `SELECT email FROM "user" WHERE id = $1`, [user]))[0]
    ?.email as string;

async function run(argv: string[], env: Record<string, string | undefined> = {}) {
  const lines: string[] = [];
  const code = await runSendTestPush(
    argv,
    { DATABASE_URL_APP: db.appUrl, ...env },
    (line) => lines.push(line),
    fcm,
  );
  return { code, lines };
}

describe("send-test-push", () => {
  test("a visible push to every device of the user, once each; no token printed", async () => {
    const phone = await addPushDevice(db.ownerUrl, a.worker, "secret-token-1");
    const tablet = await addPushDevice(db.ownerUrl, a.worker, "secret-token-2");
    await addPushDevice(db.ownerUrl, a.supervisor, "secret-token-3");
    const { code, lines } = await run(["--user", (await email(a.worker)).toUpperCase()]);
    expect(code).toBe(0);
    expect(lines.sort()).toEqual(
      [`device ${phone} (android, ru): sent`, `device ${tablet} (android, ru): sent`].sort(),
    );
    expect(lines.join()).not.toContain("secret");
    expect(fake.requests.map((r) => r.token).sort()).toEqual(["secret-token-1", "secret-token-2"]);
    const message = fake.requests[0]?.message as {
      data: unknown;
      notification: unknown;
      android: unknown;
    };
    expect(message.notification).toEqual({
      title: "Проверка push",
      body: "Уведомления на этом телефоне работают.",
    });
    expect(message.android).toMatchObject({
      priority: "HIGH",
      notification: { channel_id: "tasks" },
    });
    expect(pushDataSchema.safeParse(message.data).success).toBe(true);
  });

  test("--project limits it to that project; another project's member is not found", async () => {
    await addPushDevice(db.ownerUrl, a.worker, "token-a");
    const own = await run(["--user", await email(a.worker), "--project", a.project]);
    expect(own.code).toBe(0);
    expect(fake.requests[0]?.message).toMatchObject({ data: { project_id: a.project } });
    const other = await run(["--user", await email(a.supervisor), "--project", b.project]);
    expect(other).toEqual({ code: 1, lines: ["no such member in the project"] });
    expect(await run(["--user", "nobody@example.test"])).toEqual({
      code: 1,
      lines: ["no such member in any project"],
    });
  });

  test("a member without a device: nothing sent, a hint", async () => {
    const { code, lines } = await run(["--user", await email(a.admin)]);
    expect(code).toBe(1);
    expect(lines).toEqual([
      "no device with a push token: sign in on the phone and allow notifications",
    ]);
  });

  test("a gone token is cleared; an error is printed by its code", async () => {
    const device = await addPushDevice(db.ownerUrl, a.supervisor, "gone-token");
    fake.answer("gone-token", fcmError(404, "NOT_FOUND", "UNREGISTERED"));
    const { code, lines } = await run(["--user", await email(a.supervisor)]);
    expect(code).toBe(1);
    expect(lines).toEqual([`device ${device} (android, ru): unregistered UNREGISTERED`]);
    const [row] = await query(db.ownerUrl, "SELECT push_token FROM device WHERE id = $1", [device]);
    expect(row?.push_token).toBeNull();
  });

  test("iOS in English: an alert of priority 10; settings do not stop it; a refused key is said", async () => {
    const device = await addPushDevice(db.ownerUrl, a.supervisor, "ios-token", { tasks: false });
    await query(
      db.ownerUrl,
      "UPDATE device SET push_platform = 'ios', push_locale = 'en' WHERE id = $1",
      [device],
    );
    const ok = await run(["--user", await email(a.supervisor)]);
    expect(ok).toEqual({ code: 0, lines: [`device ${device} (ios, en): sent`] });
    expect(fake.requests[0]?.message).toMatchObject({
      notification: { title: "Test push", body: "Notifications work on this phone." },
      apns: { headers: { "apns-push-type": "alert", "apns-priority": "10" } },
    });
    fake.answer("ios-token", fcmError(403, "PERMISSION_DENIED", "SENDER_ID_MISMATCH"));
    const refused = await run(["--user", await email(a.supervisor)]);
    expect(refused.code).toBe(1);
    expect(refused.lines[0]).toMatch(new RegExp(`^device ${device} \\(ios, en\\): \\w+ `));
    const [row] = await query(db.ownerUrl, "SELECT push_token FROM device WHERE id = $1", [device]);
    expect(row?.push_token).toBe("ios-token");
  });

  test("arguments and environment", async () => {
    expect(parseArgs([])).toBe(USAGE);
    expect(parseArgs(["--user", "x"])).toBe(USAGE);
    expect(parseArgs(["--user", "a@b.c", "--project", "nope"])).toMatch(/^--project must be/);
    expect(parseArgs(["--x"])).toMatch(/^unknown argument --x/);
    expect(parseArgs(["--user", "a@b.c"])).toEqual({ email: "a@b.c", project: undefined });
    const lines: string[] = [];
    const out = (line: string) => lines.push(line);
    expect(await runSendTestPush(["--user", "a@b.c"], {}, out)).toBe(2);
    expect(await runSendTestPush(["--user", "a@b.c"], { DATABASE_URL_APP: db.appUrl }, out)).toBe(
      2,
    );
    expect(
      await runSendTestPush(
        ["--user", "a@b.c"],
        { DATABASE_URL_APP: db.appUrl, FCM_SERVICE_ACCOUNT_JSON: "secret-not-json" },
        out,
      ),
    ).toBe(2);
    expect(lines.slice(0, 2)).toEqual([
      "DATABASE_URL_APP is not set",
      "FCM_SERVICE_ACCOUNT_JSON is not set: push is off",
    ]);
    expect(lines[2]).toMatch(/^FCM_SERVICE_ACCOUNT_JSON /);
    expect(lines.join()).not.toContain("secret-not-json");
  });
});
