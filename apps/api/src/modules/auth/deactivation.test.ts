// S3-7 (task 3.10, ADR-0037): user deactivation and device revocation over HTTP against a migrated
// Postgres, through the sfa_platform role. Outbox acceptance by the real visit route is checked in
// `visits/upload.test.ts`; here the outbox guard is the probe route.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  DEVICE,
  type Harness,
  harness,
  MOBILE_OUTBOX_PROBE,
  MOBILE_PROBE,
  PASSWORD,
  USERS,
} from "../../../test/auth-fixture.ts";
import { SURFACES } from "../../app.ts";
import { UPLOAD_WINDOW_SECONDS } from "./index.ts";

const MOBILE = `${SURFACES.mobile.prefix}/auth`;
const ADMIN = `${SURFACES.admin.prefix}/auth`;
const DAY = 24 * 60 * 60;
const PHONE_2 = { ...DEVICE, device_id: "a1b2c3d4-install-2", model: "Xiaomi Redmi 13C" };

let h: Harness;
beforeAll(async () => {
  h = await harness();
});
afterAll(() => h.close());

/** Every secret that went over the wire in this file: none may reach the log. */
const secrets = new Set<string>([PASSWORD]);

function remember<T>(body: T): T {
  for (const key of ["access_token", "refresh_token"] as const) {
    const value = (body as Record<string, unknown>)[key];
    if (typeof value === "string") secrets.add(value);
  }
  return body;
}

async function mobileLogin(email: string, device = DEVICE) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/login`,
    payload: { email, password: PASSWORD, device },
  });
  return { status: res.statusCode, body: remember(res.json()) };
}

async function mobileRefresh(refresh_token: string) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/refresh`,
    payload: { refresh_token },
  });
  return { status: res.statusCode, body: remember(res.json()) };
}

async function probe(url: string, token: string) {
  const res = await h.app.inject({
    method: "GET",
    url,
    headers: { authorization: `Bearer ${token}` },
  });
  return { status: res.statusCode, body: res.json() };
}

async function deviceId(userId: string, model: string): Promise<string> {
  const device = (await h.accounts.devices(userId)).find((d) => d.model === model);
  if (!device) throw new Error(`no device ${model}`);
  return device.id;
}

const WIPE = (code: string) => ({
  statusCode: 403,
  error: "Forbidden",
  message: "Access revoked: delete local data and sign in again",
  code,
});

describe("S3-7 deactivation: outbox for 7 days, then the wipe answer", () => {
  let first: { refresh: string };
  let second: { refresh: string };
  let deactivatedAt: Date;

  test("deactivation: no sign-in, refresh gives an outbox-only token with the deadline", async () => {
    const one = await mobileLogin(USERS.fieldWorker.email);
    const two = await mobileLogin(USERS.fieldWorker.email, PHONE_2);
    expect([one.status, two.status]).toEqual([200, 200]);

    const result = await h.accounts.deactivate(USERS.fieldWorker.id, h.app.log);
    if (!result.found) throw new Error("not found");
    expect(result.changed).toBe(true);
    deactivatedAt = result.deactivatedAt;
    expect(result.uploadUntil.getTime() - deactivatedAt.getTime()).toBe(
      UPLOAD_WINDOW_SECONDS * 1000,
    );

    // The access token issued before deactivation lives out its 15 minutes (as a role change).
    expect((await probe(MOBILE_PROBE, one.body.access_token)).status).toBe(200);

    const login = await mobileLogin(USERS.fieldWorker.email);
    expect(login).toEqual({
      status: 403,
      body: { statusCode: 403, error: "Forbidden", message: "This account is deactivated" },
    });

    h.advance(2 * DAY);
    const refreshed = await mobileRefresh(one.body.refresh_token);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body).toEqual({
      access_token: expect.any(String),
      access_expires_in: 15 * 60,
      refresh_token: expect.any(String),
      refresh_expires_in: 30 * DAY,
      upload_until: result.uploadUntil.toISOString(),
    });
    first = { refresh: refreshed.body.refresh_token };
    second = { refresh: two.body.refresh_token };

    const outbox = await probe(MOBILE_OUTBOX_PROBE, refreshed.body.access_token);
    expect(outbox).toEqual({
      status: 200,
      body: { id: USERS.fieldWorker.id, is_platform_admin: false },
    });
    const pull = await probe(MOBILE_PROBE, refreshed.body.access_token);
    expect(pull).toEqual({
      status: 403,
      body: {
        statusCode: 403,
        error: "Forbidden",
        message: "Account deactivated: only the outbox upload is accepted",
      },
    });
  });

  test("a retry after a lost reply within the window gets an outbox-only token too (ADR-0014)", async () => {
    const lost = await mobileRefresh(first.refresh);
    expect(lost.status).toBe(200);
    const retried = await mobileRefresh(first.refresh);
    expect(retried.status).toBe(200);
    expect(retried.body.upload_until).toBe(lost.body.upload_until);
    first = { refresh: retried.body.refresh_token };
  });

  test("the outbox-only token does not outlive the window", async () => {
    // 2 days passed; move to one minute before the end of the window.
    h.advance(UPLOAD_WINDOW_SECONDS - 2 * DAY - 60);
    const refreshed = await mobileRefresh(first.refresh);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.access_expires_in).toBe(60);
    first = { refresh: refreshed.body.refresh_token };
    h.advance(60);
    expect((await probe(MOBILE_OUTBOX_PROBE, refreshed.body.access_token)).status).toBe(401);
  });

  test("after the window every device of the user gets the wipe answer, again and again", async () => {
    const one = await mobileRefresh(first.refresh);
    expect(one).toEqual({ status: 403, body: WIPE("user_deactivated") });
    // Its session is revoked now, but the token still gets the wipe answer, not 401.
    expect(await mobileRefresh(first.refresh)).toEqual({
      status: 403,
      body: WIPE("user_deactivated"),
    });
    expect(await mobileRefresh(second.refresh)).toEqual({
      status: 403,
      body: WIPE("user_deactivated"),
    });
  });

  test("a second deactivation keeps the first date", async () => {
    const again = await h.accounts.deactivate(USERS.fieldWorker.id);
    expect(again).toMatchObject({ found: true, changed: false, deactivatedAt });
  });

  test("security events name the user and the reason, never a token", () => {
    const events = h.sink.lines.map((l) => l.event);
    expect(events).toEqual(
      expect.arrayContaining([
        "auth.user_deactivated",
        "auth.login_deactivated",
        "auth.refresh_upload_only",
        "auth.refresh_wipe",
      ]),
    );
    const wipe = h.sink.lines.find((l) => l.event === "auth.refresh_wipe");
    expect(wipe).toMatchObject({ user_id: USERS.fieldWorker.id, reason: "user_deactivated" });
    for (const secret of secrets) expect(h.sink.text).not.toContain(secret);
  });
});

describe("deactivation of an admin-app user, reactivation", () => {
  test("admin sessions end at once and sign-in is refused", async () => {
    const login = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/login`,
      payload: { email: USERS.observer.email, password: PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    const cookie = /^sfa_admin_refresh=([^;]*)/.exec(String(login.headers["set-cookie"]))?.[1];
    if (cookie) secrets.add(cookie);

    await h.accounts.deactivate(USERS.observer.id);
    const refresh = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/refresh`,
      headers: { cookie: `sfa_admin_refresh=${cookie}` },
    });
    expect(refresh.statusCode).toBe(401);
    const again = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/login`,
      payload: { email: USERS.observer.email, password: PASSWORD },
    });
    expect(again.statusCode).toBe(403);

    await h.accounts.reactivate(USERS.observer.id);
    const back = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/login`,
      payload: { email: USERS.observer.email, password: PASSWORD },
    });
    expect(back.statusCode).toBe(200);
  });

  test("a mobile session that lived through the deactivation refreshes normally after reactivation", async () => {
    const login = await mobileLogin(USERS.supervisor.email);
    await h.accounts.deactivate(USERS.supervisor.id);
    const limited = await mobileRefresh(login.body.refresh_token);
    expect(limited.body.upload_until).toEqual(expect.any(String));

    expect(await h.accounts.reactivate(USERS.supervisor.id)).toEqual({
      found: true,
      changed: true,
    });
    expect(await h.accounts.reactivate(USERS.supervisor.id)).toEqual({
      found: true,
      changed: false,
    });
    const full = await mobileRefresh(limited.body.refresh_token);
    expect(full.status).toBe(200);
    expect(full.body.upload_until).toBeUndefined();
    expect((await probe(MOBILE_PROBE, full.body.access_token)).status).toBe(200);
  });

  test("unknown user", async () => {
    const nobody = "0c000000-0000-4000-8000-0000000000ff";
    expect(await h.accounts.deactivate(nobody)).toEqual({ found: false });
    expect(await h.accounts.reactivate(nobody)).toEqual({ found: false });
    expect(await h.accounts.revokeDevice(nobody, nobody)).toEqual({ found: false });
  });
});

describe("S3-7 device revocation", () => {
  test("the revoked device gets the wipe answer, the other device of the user works on", async () => {
    const one = await mobileLogin(USERS.supervisor.email);
    const two = await mobileLogin(USERS.supervisor.email, PHONE_2);
    const id = await deviceId(USERS.supervisor.id, DEVICE.model);

    const revoked = await h.accounts.revokeDevice(USERS.supervisor.id, id, h.app.log);
    expect(revoked).toMatchObject({ found: true, changed: true });
    expect(await mobileRefresh(one.body.refresh_token)).toEqual({
      status: 403,
      body: WIPE("device_revoked"),
    });
    const other = await mobileRefresh(two.body.refresh_token);
    expect(other.status).toBe(200);
    expect(other.body.upload_until).toBeUndefined();

    const devices = await h.accounts.devices(USERS.supervisor.id);
    expect(devices.find((d) => d.id === id)?.revokedAt).toEqual(expect.any(Date));
    expect(devices.find((d) => d.model === PHONE_2.model)?.revokedAt).toBeNull();
    expect(await h.accounts.revokeDevice(USERS.supervisor.id, id)).toMatchObject({
      found: true,
      changed: false,
    });
    const event = h.sink.lines.find((l) => l.event === "auth.device_revoked");
    expect(event).toMatchObject({ user_id: USERS.supervisor.id, device: id });
  });

  test("a device of another user is not found", async () => {
    const id = await deviceId(USERS.supervisor.id, PHONE_2.model);
    expect(await h.accounts.revokeDevice(USERS.observer.id, id)).toEqual({ found: false });
  });

  test("a new sign-in with the password on the revoked device clears the revocation", async () => {
    const login = await mobileLogin(USERS.supervisor.email);
    expect(login.status).toBe(200);
    const id = await deviceId(USERS.supervisor.id, DEVICE.model);
    expect(
      (await h.accounts.devices(USERS.supervisor.id)).find((d) => d.id === id)?.revokedAt,
    ).toBeNull();
    const refreshed = await mobileRefresh(login.body.refresh_token);
    expect(refreshed.status).toBe(200);
  });

  test("no token reaches the log", () => {
    for (const secret of secrets) expect(h.sink.text).not.toContain(secret);
  });
});
