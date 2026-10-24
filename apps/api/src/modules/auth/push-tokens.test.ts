// Task P.2 (ADR-0116 п. 3, 8), scenarios P-5 and P-6: push tokens and notification settings of the
// device over HTTP against a migrated Postgres, through the sfa_platform role — saved repeatably,
// moved to the new user of the same installation, cleared at sign-out, revocation and deactivation,
// refused from a revoked or signed-out session, never logged.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const MOBILE = SURFACES.mobile.prefix;
const OTHER_PHONE = { ...DEVICE, device_id: "a1b2c3d4-install-2", model: "Xiaomi Redmi 13" };

let h: Harness;
beforeAll(async () => {
  h = await harness();
});
afterAll(() => h.close());

const secrets = new Set<string>([PASSWORD]);
let tokenSeq = 0;
/** A token shaped like an FCM one, unique per test. */
const fcmToken = () => {
  const token = `fcm${++tokenSeq}:APA91b${"x".repeat(140)}${tokenSeq}`;
  secrets.add(token);
  return token;
};

async function signIn(email: string, device = DEVICE) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/auth/login`,
    payload: { email, password: PASSWORD, device },
  });
  expect(res.statusCode).toBe(200);
  const body = res.json() as { access_token: string; refresh_token: string };
  secrets.add(body.access_token);
  secrets.add(body.refresh_token);
  return body;
}

async function call(
  method: "PUT" | "DELETE" | "GET",
  path: string,
  auth: string,
  payload?: unknown,
) {
  const res = await h.app.inject({
    method,
    url: `${MOBILE}/me/${path}`,
    headers: { authorization: `Bearer ${auth}` },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
}

const saveToken = (auth: string, body: unknown) => call("PUT", "push-token", auth, body);

interface PushRow {
  client_device_id: string;
  push_token: string | null;
  push_platform: string | null;
  push_locale: string | null;
  push_token_updated_at: Date | null;
  push_prefs: Record<string, boolean>;
  updated_at: Date;
}

async function devices(userId: string) {
  return query<PushRow>(
    h.db.ownerUrl,
    `SELECT client_device_id, push_token, push_platform, push_locale, push_token_updated_at,
            push_prefs, updated_at
       FROM device WHERE user_id = $1 ORDER BY client_device_id`,
    [userId],
  );
}

const tokensOf = async (userId: string) => (await devices(userId)).map((d) => d.push_token);

/** The token on one installation of the user. */
const tokenOn = async (userId: string, device = DEVICE) =>
  (await devices(userId)).find((d) => d.client_device_id === device.device_id)?.push_token;

describe("PUT /me/push-token", () => {
  test("saves the token with platform and language on the device of the session, repeatably", async () => {
    const { access_token } = await signIn(USERS.fieldWorker.email);
    const [before] = await devices(USERS.fieldWorker.id);
    const token = fcmToken();
    const body = { token, platform: "android", locale: "ru" };
    expect(await saveToken(access_token, body)).toEqual({ status: 204, body: null });
    h.advance(60);
    expect(await saveToken(access_token, body)).toEqual({ status: 204, body: null });
    const [row] = await devices(USERS.fieldWorker.id);
    expect(row).toMatchObject({
      push_token: token,
      push_platform: "android",
      push_locale: "ru",
      push_token_updated_at: h.now(),
      // The row's `updated_at` stays the last sign-in.
      updated_at: before?.updated_at,
    });
    // The language changed in the app: sent again.
    expect((await saveToken(access_token, { ...body, locale: "en" })).status).toBe(204);
    expect((await devices(USERS.fieldWorker.id))[0]?.push_locale).toBe("en");
  });

  test("P-5: the token moves to the user who signed in on the same installation", async () => {
    const worker = await signIn(USERS.fieldWorker.email);
    const token = fcmToken();
    const body = { token, platform: "ios", locale: "en" };
    expect((await saveToken(worker.access_token, body)).status).toBe(204);
    const supervisor = await signIn(USERS.supervisor.email);
    expect((await saveToken(supervisor.access_token, body)).status).toBe(204);
    expect(await tokenOn(USERS.supervisor.id)).toBe(token);
    expect(await tokenOn(USERS.fieldWorker.id)).toBeNull();
    const [count] = await query<{ n: number }>(
      h.db.ownerUrl,
      "SELECT count(*)::int AS n FROM device WHERE push_token = $1",
      [token],
    );
    expect(count?.n).toBe(1);
  });

  test("two saves of one token at once leave one owner", async () => {
    const one = await signIn(USERS.fieldWorker.email);
    const two = await signIn(USERS.fieldWorker.email, OTHER_PHONE);
    const token = fcmToken();
    const body = { token, platform: "android", locale: "en" };
    const results = await Promise.all([
      saveToken(one.access_token, body),
      saveToken(two.access_token, body),
      saveToken(one.access_token, body),
      saveToken(two.access_token, body),
    ]);
    expect(results.map((r) => r.status)).toEqual([204, 204, 204, 204]);
    expect((await tokensOf(USERS.fieldWorker.id)).filter((t) => t === token)).toHaveLength(1);
  });

  test("an admin token, no token and malformed input are refused", async () => {
    const admin = await h.app.inject({
      method: "POST",
      url: `${SURFACES.admin.prefix}/auth/login`,
      payload: { email: USERS.supervisor.email, password: PASSWORD },
    });
    const adminToken = (admin.json() as { access_token: string }).access_token;
    secrets.add(adminToken);
    const good = { token: fcmToken(), platform: "android", locale: "en" };
    expect((await saveToken(adminToken, good)).status).toBe(401);
    expect((await call("GET", "push-settings", adminToken)).status).toBe(401);
    const none = await h.app.inject({
      method: "PUT",
      url: `${MOBILE}/me/push-token`,
      payload: good,
    });
    expect(none.statusCode).toBe(401);

    const { access_token } = await signIn(USERS.fieldWorker.email);
    const before = await tokensOf(USERS.fieldWorker.id);
    for (const bad of [
      { ...good, token: "" },
      { ...good, token: "with space" },
      { ...good, token: "x".repeat(4097) },
      { ...good, platform: "huawei" },
      { ...good, locale: "de" },
      { token: good.token, platform: "android" },
      { ...good, token: 42 },
    ]) {
      expect((await saveToken(access_token, bad)).status).toBe(400);
    }
    expect(await tokensOf(USERS.fieldWorker.id)).toEqual(before);
  });
});

describe("the token is cleared (P-5, P-6)", () => {
  test("DELETE clears it, repeatably; the settings stay", async () => {
    const { access_token } = await signIn(USERS.fieldWorker.email);
    expect(
      (await saveToken(access_token, { token: fcmToken(), platform: "android", locale: "en" }))
        .status,
    ).toBe(204);
    expect((await call("PUT", "push-settings", access_token, { tasks: false })).status).toBe(200);
    expect(await call("DELETE", "push-token", access_token)).toEqual({ status: 204, body: null });
    expect(await call("DELETE", "push-token", access_token)).toEqual({ status: 204, body: null });
    const [row] = await devices(USERS.fieldWorker.id);
    expect(row).toMatchObject({
      push_token: null,
      push_platform: null,
      push_locale: null,
      push_token_updated_at: null,
      push_prefs: { tasks: false },
    });
    expect((await call("PUT", "push-settings", access_token, { tasks: true })).status).toBe(200);
  });

  test("at sign-out, and a late save of the signed-out session is refused", async () => {
    const { access_token, refresh_token } = await signIn(USERS.fieldWorker.email);
    const body = { token: fcmToken(), platform: "android", locale: "en" };
    expect((await saveToken(access_token, body)).status).toBe(204);
    const out = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/logout`,
      payload: { refresh_token },
    });
    expect(out.statusCode).toBe(204);
    expect(await tokenOn(USERS.fieldWorker.id)).toBeNull();
    // The access token lives on for minutes: it saves nothing any more.
    const late = await saveToken(access_token, body);
    expect(late.status).toBe(403);
    expect(late.body).toMatchObject({ message: "This device is revoked or signed out" });
    expect((await call("PUT", "push-settings", access_token, { tasks: false })).status).toBe(403);
    expect(await tokenOn(USERS.fieldWorker.id)).toBeNull();
  });

  test("at revocation of the device, only on that device", async () => {
    const phone = await signIn(USERS.fieldWorker.email);
    const other = await signIn(USERS.fieldWorker.email, OTHER_PHONE);
    const kept = fcmToken();
    expect(
      (await saveToken(phone.access_token, { token: fcmToken(), platform: "ios", locale: "ru" }))
        .status,
    ).toBe(204);
    expect(
      (await saveToken(other.access_token, { token: kept, platform: "android", locale: "en" }))
        .status,
    ).toBe(204);
    const [revoked] = await query<{ id: string }>(
      h.db.ownerUrl,
      "SELECT id FROM device WHERE user_id = $1 AND client_device_id = $2",
      [USERS.fieldWorker.id, DEVICE.device_id],
    );
    const result = await h.accounts.revokeDevice(USERS.fieldWorker.id, revoked?.id ?? "");
    expect(result).toMatchObject({ found: true, changed: true });
    expect(await tokenOn(USERS.fieldWorker.id)).toBeNull();
    expect(await tokenOn(USERS.fieldWorker.id, OTHER_PHONE)).toBe(kept);
    const late = await saveToken(phone.access_token, {
      token: fcmToken(),
      platform: "ios",
      locale: "ru",
    });
    expect(late.status).toBe(403);
    expect(await tokenOn(USERS.fieldWorker.id)).toBeNull();
  });

  test("at deactivation, on every device of the user; the outbox-only token saves nothing", async () => {
    const phone = await signIn(USERS.supervisor.email);
    const other = await signIn(USERS.supervisor.email, OTHER_PHONE);
    for (const s of [phone, other]) {
      const body = { token: fcmToken(), platform: "android", locale: "en" };
      expect((await saveToken(s.access_token, body)).status).toBe(204);
    }
    expect((await tokensOf(USERS.supervisor.id)).every((t) => t !== null)).toBe(true);
    expect(await h.accounts.deactivate(USERS.supervisor.id)).toMatchObject({ changed: true });
    expect(await tokensOf(USERS.supervisor.id)).toEqual([null, null]);
    // The refresh within the upload window gives an outbox-only token: other routes answer 403.
    const refreshed = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/refresh`,
      payload: { refresh_token: phone.refresh_token },
    });
    const outboxOnly = (refreshed.json() as { access_token: string }).access_token;
    secrets.add(outboxOnly);
    const body = { token: fcmToken(), platform: "android", locale: "en" };
    expect((await saveToken(outboxOnly, body)).status).toBe(403);
    expect(await tokensOf(USERS.supervisor.id)).toEqual([null, null]);
    await h.accounts.reactivate(USERS.supervisor.id);
  });
});

describe("races with sign-in, sign-out, revocation and deactivation", () => {
  const body = () => ({ token: fcmToken(), platform: "android", locale: "en" });
  const deviceRow = async (userId: string) => {
    const [row] = await query<{ id: string }>(
      h.db.ownerUrl,
      "SELECT id FROM device WHERE user_id = $1 AND client_device_id = $2",
      [userId, DEVICE.device_id],
    );
    return row?.id ?? "";
  };

  test("an access token from before a deactivation saves nothing", async () => {
    const { access_token } = await signIn(USERS.supervisor.email);
    await h.accounts.deactivate(USERS.supervisor.id);
    expect((await saveToken(access_token, body())).status).toBe(403);
    expect((await call("PUT", "push-settings", access_token, { tasks: false })).status).toBe(403);
    expect(await tokenOn(USERS.supervisor.id)).toBeNull();
    await h.accounts.reactivate(USERS.supervisor.id);
  });

  test("saves at the same time as sign-out, a new sign-in and revocation: no deadlock, no token left", async () => {
    for (let round = 0; round < 5; round++) {
      const session = await signIn(USERS.fieldWorker.email);
      const id = await deviceRow(USERS.fieldWorker.id);
      const results = await Promise.all([
        saveToken(session.access_token, body()),
        saveToken(session.access_token, body()),
        h.app.inject({
          method: "POST",
          url: `${MOBILE}/auth/logout`,
          payload: { refresh_token: session.refresh_token },
        }),
        h.app.inject({
          method: "POST",
          url: `${MOBILE}/auth/login`,
          payload: { email: USERS.fieldWorker.email, password: PASSWORD, device: DEVICE },
        }),
        h.accounts.revokeDevice(USERS.fieldWorker.id, id).then(() => ({ statusCode: 200 })),
        h.accounts.deactivate(USERS.fieldWorker.id).then(() => ({ statusCode: 200 })),
      ]);
      const statuses = results.map((r) => ("status" in r ? r.status : r.statusCode));
      expect(statuses.every((s) => s < 500)).toBe(true);
      for (const r of results) {
        if ("headers" in r && r.statusCode === 200) {
          const login = r.json() as { access_token: string; refresh_token: string };
          secrets.add(login.access_token);
          secrets.add(login.refresh_token);
        }
      }
      // Revoked and deactivated: whatever order the writes took, no token stays.
      expect(await tokenOn(USERS.fieldWorker.id)).toBeNull();
      await h.accounts.reactivate(USERS.fieldWorker.id);
    }
  });
});

describe("push settings", () => {
  test("all on by default; a change keeps the switches it does not name", async () => {
    const fresh = { ...DEVICE, device_id: "a1b2c3d4-install-settings" };
    const { access_token } = await signIn(USERS.fieldWorker.email, fresh);
    expect(await call("GET", "push-settings", access_token)).toEqual({
      status: 200,
      body: { tasks: true, chat_messages: true },
    });
    expect(await call("PUT", "push-settings", access_token, { chat_messages: false })).toEqual({
      status: 200,
      body: { tasks: true, chat_messages: false },
    });
    expect(await call("PUT", "push-settings", access_token, { tasks: false })).toEqual({
      status: 200,
      body: { tasks: false, chat_messages: false },
    });
    expect(await call("PUT", "push-settings", access_token, {})).toEqual({
      status: 200,
      body: { tasks: false, chat_messages: false },
    });
    expect(await call("GET", "push-settings", access_token)).toEqual({
      status: 200,
      body: { tasks: false, chat_messages: false },
    });
    for (const bad of [{ tasks: "no" }, { chat_messages: null }]) {
      expect((await call("PUT", "push-settings", access_token, bad)).status).toBe(400);
    }
  });
});

describe("log", () => {
  test("names the user and the device, never a push token or credentials", () => {
    const events = h.sink.lines.map((l) => l.event);
    expect(events).toEqual(
      expect.arrayContaining(["push.token_saved", "push.token_deleted", "push.token_refused"]),
    );
    const moved = h.sink.lines.filter((l) => l.event === "push.token_saved");
    expect(moved.some((l) => l.moved_from_devices === 1)).toBe(true);
    for (const secret of secrets) expect(h.sink.text).not.toContain(secret);
  });
});
