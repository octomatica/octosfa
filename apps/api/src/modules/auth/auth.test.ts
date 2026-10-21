// S0-U1…S0-U10: sign-in, refresh rotation, devices, roles, limits and logs over HTTP against a
// migrated Postgres (Testcontainers), through the sfa_platform role.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  DEVICE,
  type Harness,
  harness,
  IDS,
  MOBILE_PROBE,
  PASSWORD,
  PLATFORM_PROBE,
  PROBE,
  USERS,
} from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const MOBILE = `${SURFACES.mobile.prefix}/auth`;
const ADMIN = `${SURFACES.admin.prefix}/auth`;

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

async function mobileLogin(email: string, password = PASSWORD, device = DEVICE) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/login`,
    payload: { email, password, device },
  });
  return { status: res.statusCode, body: remember(res.json()), res };
}

async function mobileRefresh(refresh_token: string) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/refresh`,
    payload: { refresh_token },
  });
  return { status: res.statusCode, body: remember(res.json()) };
}

async function adminLogin(email: string, password = PASSWORD) {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/login`,
    payload: { email, password },
  });
  const cookie = res.headers["set-cookie"];
  const value =
    typeof cookie === "string" ? /^sfa_admin_refresh=([^;]*)/.exec(cookie)?.[1] : undefined;
  if (value) secrets.add(value);
  return { status: res.statusCode, body: remember(res.json()), cookie, refresh: value, res };
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe("S0-U1 sign-in", () => {
  test("right email and password: access for 15 minutes, refresh for 30 days, the project", async () => {
    const { status, body } = await mobileLogin("anna.field@EXAMPLE.test");
    expect(status).toBe(200);
    expect(body).toEqual({
      access_token: expect.any(String),
      access_expires_in: 15 * 60,
      refresh_token: expect.any(String),
      refresh_expires_in: 30 * 24 * 60 * 60,
      user: { id: USERS.fieldWorker.id, name: "fieldWorker", email: USERS.fieldWorker.email },
      project: { id: IDS.project, name: "Demo Merch" },
    });
    // The API clock of the harness starts at 2026-10-15T08:00:00Z.
    const rows = await query<{ expires_at: Date }>(
      h.db.ownerUrl,
      `SELECT t.expires_at FROM refresh_token t JOIN auth_session s ON s.id = t.session_id
        WHERE s.user_id = $1`,
      [USERS.fieldWorker.id],
    );
    expect(rows.map((r) => r.expires_at.toISOString())).toEqual(["2026-11-14T08:00:00.000Z"]);
  });

  test("wrong password and unknown email get the same 401", async () => {
    const wrongPassword = await mobileLogin(USERS.fieldWorker.email, "wrong-password");
    const unknownEmail = await mobileLogin("nobody@example.test");
    const noPassword = await mobileLogin(USERS.noPassword.email, "");
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(wrongPassword.body).toEqual({
      statusCode: 401,
      error: "Unauthorized",
      message: "Invalid email or password",
    });
    // An empty password is rejected by validation before any lookup.
    expect(noPassword.status).toBe(400);
    const accountWithoutPassword = await mobileLogin(USERS.noPassword.email, PASSWORD);
    expect(accountWithoutPassword.body).toEqual(unknownEmail.body);
  });

  test("the database keeps only an argon2id hash of the password", async () => {
    const rows = await query<{ password_hash: string }>(
      h.db.ownerUrl,
      `SELECT password_hash FROM "user" WHERE password_hash IS NOT NULL`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const { password_hash } of rows) {
      expect(password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      expect(password_hash).not.toContain(PASSWORD);
    }
  });
});

describe("S0-U2 refresh with rotation", () => {
  test("R1 gives a new pair; R1 again once R2 is used is 401 and revokes R3 too; a security event is logged", async () => {
    const device = { ...DEVICE, device_id: "rotation-device" };
    const login = await mobileLogin(USERS.supervisor.email, PASSWORD, device);
    const r1 = login.body.refresh_token as string;

    const first = await mobileRefresh(r1);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      access_token: expect.any(String),
      access_expires_in: 900,
      refresh_token: expect.any(String),
      refresh_expires_in: 2_592_000,
    });
    const r2 = first.body.refresh_token as string;
    expect(r2).not.toBe(r1);
    // R2 reached the client and was used: R1 is no longer a lost-reply retry (ADR-0014).
    const r3 = (await mobileRefresh(r2)).body.refresh_token as string;

    const reuse = await mobileRefresh(r1);
    expect(reuse.status).toBe(401);
    expect((await mobileRefresh(r3)).status).toBe(401);

    const event = h.sink.lines.find((l) => l.event === "auth.refresh_token_reuse");
    expect(event).toMatchObject({ level: 40, user_id: USERS.supervisor.id, app: "mobile" });
    expect(JSON.stringify(event)).not.toContain(r1);
  });

  test("reuse revokes every session of the device, not other devices of the user", async () => {
    const phone = { ...DEVICE, device_id: "reuse-phone" };
    const tablet = { ...DEVICE, device_id: "reuse-tablet" };
    const onPhone = (await mobileLogin(USERS.fieldWorker.email, PASSWORD, phone)).body;
    const onTablet = (await mobileLogin(USERS.fieldWorker.email, PASSWORD, tablet)).body;
    const next = (await mobileRefresh(onPhone.refresh_token)).body.refresh_token;
    await mobileRefresh(next);
    expect((await mobileRefresh(onPhone.refresh_token)).status).toBe(401);
    expect((await mobileRefresh(onTablet.refresh_token)).status).toBe(200);
  });

  test("garbage, expired and wrong-app tokens are 401", async () => {
    expect((await mobileRefresh("not-a-token")).status).toBe(401);
    const admin = await adminLogin(USERS.supervisor.email);
    expect((await mobileRefresh(admin.refresh as string)).status).toBe(401);

    const login = await mobileLogin(USERS.fieldWorker.email, PASSWORD, {
      ...DEVICE,
      device_id: "expiry-device",
    });
    h.advance(30 * 24 * 60 * 60);
    const expired = await mobileRefresh(login.body.refresh_token);
    h.advance(-30 * 24 * 60 * 60);
    expect(expired.status).toBe(401);
    expect(expired.body.message).toBe("Invalid or expired refresh token");
  });

  test("a refresh is refused once the roles no longer allow the app", async () => {
    const login = await mobileLogin(USERS.fieldWorker.email, PASSWORD, {
      ...DEVICE,
      device_id: "demoted-device",
    });
    await query(
      h.db.ownerUrl,
      `UPDATE project_membership SET role = 'observer' WHERE user_id = $1`,
      [USERS.fieldWorker.id],
    );
    try {
      expect((await mobileRefresh(login.body.refresh_token)).status).toBe(401);
    } finally {
      await query(
        h.db.ownerUrl,
        `UPDATE project_membership SET role = 'field_worker' WHERE user_id = $1`,
        [USERS.fieldWorker.id],
      );
    }
  });
});

describe("sign-out from the mobile app", () => {
  test("logout revokes the session of the token; other devices keep theirs", async () => {
    const phone = { ...DEVICE, device_id: "logout-phone" };
    const tablet = { ...DEVICE, device_id: "logout-tablet" };
    const onPhone = (await mobileLogin(USERS.fieldWorker.email, PASSWORD, phone)).body;
    const onTablet = (await mobileLogin(USERS.fieldWorker.email, PASSWORD, tablet)).body;
    const logout = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/logout`,
      payload: { refresh_token: onPhone.refresh_token },
    });
    expect(logout.statusCode).toBe(204);
    expect((await mobileRefresh(onPhone.refresh_token)).status).toBe(401);
    expect((await mobileRefresh(onTablet.refresh_token)).status).toBe(200);
    expect(h.sink.lines.find((l) => l.event === "auth.logout" && l.app === "mobile")).toMatchObject(
      { user_id: USERS.fieldWorker.id },
    );
  });

  test("unknown and admin tokens are ignored: 204, the admin session stays", async () => {
    const unknown = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/logout`,
      payload: { refresh_token: "unknown" },
    });
    expect(unknown.statusCode).toBe(204);
    const admin = await adminLogin(USERS.supervisor.email);
    const wrongApp = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/logout`,
      payload: { refresh_token: admin.refresh },
    });
    expect(wrongApp.statusCode).toBe(204);
    const refreshed = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/refresh`,
      headers: { cookie: `sfa_admin_refresh=${admin.refresh}` },
    });
    expect(refreshed.statusCode).toBe(200);
    const rotated = /^sfa_admin_refresh=([^;]+)/.exec(String(refreshed.headers["set-cookie"]))?.[1];
    if (rotated) secrets.add(rotated);
    secrets.add(refreshed.json().access_token);
  });
});

describe("S0-U3 expired access token", () => {
  test("accepted for 15 minutes, then 401 on a protected endpoint", async () => {
    const { body } = await adminLogin(USERS.projectAdmin.email);
    const ok = await h.app.inject({ url: PROBE, headers: bearer(body.access_token) });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ id: USERS.projectAdmin.id, is_platform_admin: false });

    h.advance(15 * 60);
    const expired = await h.app.inject({ url: PROBE, headers: bearer(body.access_token) });
    h.advance(-15 * 60);
    expect(expired.statusCode).toBe(401);
    expect(expired.headers["www-authenticate"]).toBe("Bearer");
  });

  test("no token, a malformed header and a token of the other app are 401", async () => {
    expect((await h.app.inject({ url: PROBE })).statusCode).toBe(401);
    expect(
      (await h.app.inject({ url: PROBE, headers: { authorization: "Basic x" } })).statusCode,
    ).toBe(401);
    const mobile = await mobileLogin(USERS.supervisor.email, PASSWORD, {
      ...DEVICE,
      device_id: "cross-app",
    });
    const res = await h.app.inject({ url: PROBE, headers: bearer(mobile.body.access_token) });
    expect(res.statusCode).toBe(401);
    const onMobile = await h.app.inject({
      url: MOBILE_PROBE,
      headers: bearer(mobile.body.access_token),
    });
    expect(onMobile.statusCode).toBe(200);
  });
});

describe("S0-U4 device registration", () => {
  test("the device is stored for the user and the refresh token is bound to it", async () => {
    const device = {
      device_id: "u4-device",
      model: "Redmi 13",
      os_version: "Android 15",
      app_version: "0.1.0",
    };
    const first = await mobileLogin(USERS.fieldWorker.email, PASSWORD, device);
    expect(first.status).toBe(200);
    const devices = await query(
      h.db.ownerUrl,
      `SELECT d.id, d.model, d.os_version, d.app_version FROM device d
        WHERE d.user_id = $1 AND d.client_device_id = $2`,
      [USERS.fieldWorker.id, "u4-device"],
    );
    expect(devices).toEqual([
      { id: expect.any(String), model: "Redmi 13", os_version: "Android 15", app_version: "0.1.0" },
    ]);
    const bound = await query(
      h.db.ownerUrl,
      `SELECT s.device_id FROM refresh_token t JOIN auth_session s ON s.id = t.session_id
        WHERE s.device_id = $1 AND s.app = 'mobile'`,
      [devices[0]?.id],
    );
    expect(bound).toHaveLength(1);

    // Same device again (updated app): no new device; the previous session of the device ends.
    const second = await mobileLogin(USERS.fieldWorker.email, PASSWORD, {
      ...device,
      app_version: "0.2.0",
    });
    expect(second.status).toBe(200);
    const after = await query(
      h.db.ownerUrl,
      `SELECT id, app_version FROM device WHERE user_id = $1 AND client_device_id = $2`,
      [USERS.fieldWorker.id, "u4-device"],
    );
    expect(after).toEqual([{ id: devices[0]?.id, app_version: "0.2.0" }]);
    expect((await mobileRefresh(first.body.refresh_token)).status).toBe(401);
    expect((await mobileRefresh(second.body.refresh_token)).status).toBe(200);
  });

  test("admin sign-in with an empty email: 400 in the ErrorResponse shape of admin.yaml", async () => {
    const res = await adminLogin("", PASSWORD);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      statusCode: 400,
      error: "Bad Request",
      message: expect.stringMatching(/email/),
    });
    expect(res.cookie).toBeUndefined();
  });

  test("mobile sign-in without device data is rejected by validation", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/login`,
      payload: { email: USERS.fieldWorker.email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("S0-U5 roles", () => {
  test("Project admin gets 403 on a Platform admin endpoint, Platform admin gets through", async () => {
    const pa = await adminLogin(USERS.projectAdmin.email);
    const denied = await h.app.inject({
      url: PLATFORM_PROBE,
      headers: bearer(pa.body.access_token),
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toMatchObject({ statusCode: 403, message: "Platform admin only" });

    const admin = await adminLogin(USERS.platformAdmin.email);
    const allowed = await h.app.inject({
      url: PLATFORM_PROBE,
      headers: bearer(admin.body.access_token),
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json()).toEqual({ id: USERS.platformAdmin.id, is_platform_admin: true });
  });
});

describe("S0-U9 which roles sign in where", () => {
  test.each([
    ["platformAdmin", false, true],
    ["projectAdmin", false, true],
    ["observer", false, true],
    ["supervisor", true, true],
    ["fieldWorker", true, false],
    ["twoProjects", false, false],
  ] as const)("%s: mobile %s, admin %s", async (who, mobile, admin) => {
    const email = USERS[who].email;
    const m = await mobileLogin(email, PASSWORD, { ...DEVICE, device_id: `u9-${who}` });
    const a = await adminLogin(email);
    expect(m.status).toBe(mobile ? 200 : 403);
    expect(a.status).toBe(admin ? 200 : 403);
    if (!mobile) {
      expect(m.body).toEqual({
        statusCode: 403,
        error: "Forbidden",
        message: "This account cannot sign in to the mobile app",
      });
    }
    if (!admin) {
      expect(a.body.message).toBe("This account cannot sign in to the admin app");
      expect(a.cookie).toBeUndefined();
    }
    for (const r of [m, a]) {
      if (r.status === 403) expect(Object.keys(r.body)).not.toContain("access_token");
    }
  });

  test("a refused app creates no device and no session", async () => {
    await mobileLogin(USERS.observer.email, PASSWORD, { ...DEVICE, device_id: "observer-phone" });
    const rows = await query(
      h.db.ownerUrl,
      `SELECT (SELECT count(*) FROM device WHERE user_id = $1)::int AS devices,
              (SELECT count(*) FROM auth_session WHERE user_id = $1 AND app = 'mobile')::int AS sessions`,
      [USERS.observer.id],
    );
    expect(rows[0]).toEqual({ devices: 0, sessions: 0 });
  });
});

describe("S0-U10 admin session", () => {
  test("refresh comes only as an httpOnly, Secure, SameSite=Strict cookie", async () => {
    const { status, body, cookie } = await adminLogin(USERS.observer.email);
    expect(status).toBe(200);
    expect(body).toEqual({
      access_token: expect.any(String),
      access_expires_in: 900,
      user: {
        id: USERS.observer.id,
        name: "observer",
        email: USERS.observer.email,
        is_platform_admin: false,
        memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }],
      },
    });
    expect(Object.keys(body)).not.toContain("refresh_token");
    expect(cookie).toMatch(/^sfa_admin_refresh=[A-Za-z0-9_-]{43}; /);
    const flags = (cookie as string).split("; ").slice(1);
    expect(flags).toEqual(
      expect.arrayContaining([
        "Path=/api/admin/v1/auth",
        "Max-Age=2592000",
        "HttpOnly",
        "Secure",
        "SameSite=Strict",
      ]),
    );
  });

  test("refresh rotates the cookie; logout revokes the session and clears the cookie", async () => {
    const login = await adminLogin(USERS.platformAdmin.email);
    const refreshed = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/refresh`,
      headers: { cookie: `theme=dark; sfa_admin_refresh=${login.refresh}` },
    });
    expect(refreshed.statusCode).toBe(200);
    expect(refreshed.json().user.is_platform_admin).toBe(true);
    const rotated = /^sfa_admin_refresh=([^;]+)/.exec(String(refreshed.headers["set-cookie"]))?.[1];
    expect(rotated).toBeDefined();
    expect(rotated).not.toBe(login.refresh);
    secrets.add(rotated as string);
    secrets.add(refreshed.json().access_token);

    const logout = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/logout`,
      headers: { cookie: `sfa_admin_refresh=${rotated}` },
    });
    expect(logout.statusCode).toBe(204);
    expect(logout.headers["set-cookie"]).toMatch(/^sfa_admin_refresh=; .*Max-Age=0/);

    const after = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/refresh`,
      headers: { cookie: `sfa_admin_refresh=${rotated}` },
    });
    expect(after.statusCode).toBe(401);
    expect(after.headers["set-cookie"]).toMatch(/Max-Age=0/);
  });

  test("refresh and logout without a cookie", async () => {
    expect((await h.app.inject({ method: "POST", url: `${ADMIN}/refresh` })).statusCode).toBe(401);
    expect((await h.app.inject({ method: "POST", url: `${ADMIN}/logout` })).statusCode).toBe(204);
    const unknown = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/logout`,
      headers: { cookie: "sfa_admin_refresh=unknown" },
    });
    expect(unknown.statusCode).toBe(204);
  });

  test("CORS: the admin origin with credentials; other origins and the mobile API get nothing", async () => {
    const preflight = (url: string, origin: string) =>
      h.app.inject({
        method: "OPTIONS",
        url,
        headers: { origin, "access-control-request-method": "POST" },
      });
    const ok = await preflight(`${ADMIN}/login`, "https://admin.example.test");
    expect(ok.headers["access-control-allow-origin"]).toBe("https://admin.example.test");
    expect(ok.headers["access-control-allow-credentials"]).toBe("true");
    // Saving the visit-config draft is a PUT (ADR-0028), project settings a PATCH (ADR-0031),
    // removing a project member a DELETE (ADR-0051).
    expect(ok.headers["access-control-allow-methods"]).toBe("GET, HEAD, POST, PUT, PATCH, DELETE");
    const evil = await preflight(`${ADMIN}/login`, "https://evil.example");
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
    const mobile = await preflight(`${MOBILE}/login`, "https://admin.example.test");
    expect(mobile.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("S0-U7 no passwords or tokens in the logs", () => {
  test("after every sign-in, refresh and failure above, the log holds none of them", () => {
    expect(secrets.size).toBeGreaterThan(10);
    const log = h.sink.text;
    expect(log).toContain("auth.login");
    for (const secret of secrets) expect(log).not.toContain(secret);
    // Personal data stays out too: events carry ids, not emails.
    for (const { email } of Object.values(USERS))
      expect(log.toLowerCase()).not.toContain(email.toLowerCase());
  });
});

describe("S0-U8 too many failed sign-ins", () => {
  let limited: Harness;
  beforeAll(async () => {
    limited = await harness({ perEmail: 3, perIp: 5, windowSeconds: 600 });
  });
  afterAll(() => limited.close());

  const login = (email: string, password: string, ip: string) =>
    limited.app.inject({
      method: "POST",
      url: `${ADMIN}/login`,
      payload: { email, password },
      remoteAddress: ip,
    });

  test("per email: 429 even with the right password, until the window ends", async () => {
    for (let i = 0; i < 3; i++) {
      expect((await login(USERS.observer.email, "wrong", `10.0.0.${i}`)).statusCode).toBe(401);
    }
    const blocked = await login(USERS.observer.email, PASSWORD, "10.0.0.9");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers["retry-after"]).toBe("600");
    expect(blocked.json().message).toBe("Too many sign-in attempts, try again later");
    expect(limited.sink.lines.some((l) => l.event === "auth.login_rate_limited")).toBe(true);

    limited.advance(600);
    expect((await login(USERS.observer.email, PASSWORD, "10.0.0.9")).statusCode).toBe(200);
  });

  test("per IP: 429 for any email from that address", async () => {
    for (let i = 0; i < 5; i++) {
      await login(`spray${i}@example.test`, "wrong", "192.0.2.1");
    }
    expect((await login(USERS.projectAdmin.email, PASSWORD, "192.0.2.1")).statusCode).toBe(429);
    expect((await login(USERS.projectAdmin.email, PASSWORD, "192.0.2.2")).statusCode).toBe(200);
  });
});
