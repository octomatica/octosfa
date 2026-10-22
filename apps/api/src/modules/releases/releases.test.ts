// Task 7.6, S7-6 and S7-7 (API part), ADR-0069 п. 4–7, 12–15: releases of the mobile app against
// Postgres in a container — the admin API by role, the rules of the minimum, devices in use by
// version, the minimum from the table with MIN_APP_VERSION as its floor, `X-Latest-App-Version`.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const ADMIN = SURFACES.admin.prefix;
const MOBILE = SURFACES.mobile.prefix;
/** The projects of the fixture with their names, as the warning shows them (task 7.7). */
const MERCH = { project_id: IDS.project, project_name: "Demo Merch", tenant_name: "Demo" };
const AUDIT = { project_id: IDS.otherProject, project_name: "Demo Audit", tenant_name: "Demo" };
/** A field worker of the other project of the same client. */
const OTHER = { id: randomUUID(), email: "other.field@example.test" };

async function seed(db: TestDatabase) {
  await query(
    db.ownerUrl,
    `INSERT INTO "user" (id, email, name, password_hash)
     SELECT $1, $2, 'Other field', password_hash FROM "user" WHERE id = $3`,
    [OTHER.id, OTHER.email, USERS.fieldWorker.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'field_worker')`,
    [IDS.tenant, IDS.otherProject, OTHER.id],
  );
}

let h: Harness;
const tokens = { platform: "", admin: "", observer: "", supervisor: "", worker: "" };

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().access_token;
}

/** Signs in on the phone `deviceId` with this app version: a device in use. */
async function phone(email: string, appVersion: string, deviceId: string) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/auth/login`,
    payload: {
      email,
      password: PASSWORD,
      device: { ...DEVICE, device_id: deviceId, app_version: appVersion },
    },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().access_token as string;
}

/** Many sign-ins: every test signs in again on a clock moved past the version cache. */
const LIMITS = { perEmail: 1000, perIp: 1000, windowSeconds: 60 };

beforeAll(async () => {
  h = await harness(LIMITS, { seed });
});

afterAll(async () => {
  await h?.close();
});

beforeEach(async () => {
  await query(h.db.ownerUrl, "DELETE FROM app_release");
  // The cache of the versions: a direct write of the table is seen after a minute. Tokens are
  // signed in again on the moved clock, the phones with their versions again (a pull reports one).
  h.advance(60);
  tokens.platform = await adminToken(USERS.platformAdmin.email);
  tokens.admin = await adminToken(USERS.projectAdmin.email);
  tokens.observer = await adminToken(USERS.observer.email);
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.worker = await phone(USERS.fieldWorker.email, "1.0.0+40", "worker-1");
  await phone(USERS.fieldWorker.email, "1.1.0+45", "worker-2");
  await phone(USERS.supervisor.email, "1.1.0+46", "supervisor-1");
  await phone(OTHER.email, "0.9.0+30", "other-1");
});

const call = (method: "GET" | "POST" | "PATCH", url: string, token: string, payload?: object) =>
  h.app.inject({
    method,
    url: `${ADMIN}${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload }),
  });

const RELEASE = {
  version: "1.0.0",
  build: 40,
  platforms: ["android", "ios"],
  status: "released",
  released_at: "2026-10-20",
  notes: "- First release",
};

async function add(body: object, token = tokens.platform) {
  const res = await call("POST", "/app-releases", token, { ...RELEASE, ...body });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: string } & Record<string, unknown>;
}

const list = async (token = tokens.platform) => {
  const res = await call("GET", "/app-releases", token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

const pull = (appVersion: string) =>
  h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${IDS.project}/sync/pull`,
    headers: { authorization: `Bearer ${tokens.worker}`, "x-app-version": appVersion },
    payload: { streams: {} },
  });

describe("Platform admin adds and edits releases", () => {
  test("added with defaults; listed newest first by version, not by build or insertion", async () => {
    const first = await add({ notes: undefined });
    expect(first).toMatchObject({
      version: "1.0.0",
      build: 40,
      platforms: ["android", "ios"],
      status: "released",
      released_at: "2026-10-20",
      notes: "",
      min_supported: false,
      play_store_url: null,
      app_store_url: null,
    });
    await add({ version: "1.10.0", build: 60, status: "testing", released_at: null });
    await add({ version: "1.9.0", build: 50, platforms: ["android"] });
    const l = await list();
    expect(l.releases.map((r: { version: string }) => r.version)).toEqual([
      "1.10.0",
      "1.9.0",
      "1.0.0",
    ]);
    expect(l.latest_version).toBe("1.9.0");
    expect(l.releases.map((r: { latest: boolean }) => r.latest)).toEqual([false, true, false]);
    expect(l.min_app_version).toBe("0.0.0");
  });

  test("a field not sent does not change; withdrawn instead of deleted", async () => {
    const r = await add({});
    const res = await call("PATCH", `/app-releases/${r.id}`, tokens.platform, {
      status: "withdrawn",
      play_store_url: "https://play.google.com/store/apps/details?id=io.octomatica.sfa",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      version: "1.0.0",
      notes: "- First release",
      status: "withdrawn",
      play_store_url: "https://play.google.com/store/apps/details?id=io.octomatica.sfa",
    });
    expect((await list()).latest_version).toBeNull();
  });

  test.each([
    ["a version with a build", { version: "1.0.0+40" }, /^body\/version/],
    ["a version with a leading zero", { version: "01.0.0" }, /^body\/version/],
    ["the minimum withdrawn", { status: "withdrawn", min_supported: true }, /^body\/min_supported/],
    ["a repeated platform", { platforms: ["ios", "ios"] }, /^body\/platforms/],
    ["no platform", { platforms: [] }, /^body\/platforms/],
    ["a link that is not https", { app_store_url: "javascript:alert(1)" }, /^body\/app_store_url/],
    ["an unknown field", { deleted: true }, /^body/],
    ["released without a day", { released_at: null }, /^body\/released_at/],
    [
      "the minimum not released",
      { status: "testing", released_at: null, min_supported: true },
      /^body\/min_supported/,
    ],
  ])("400: %s", async (_, body, message) => {
    const res = await call("POST", "/app-releases", tokens.platform, { ...RELEASE, ...body });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().message).toMatch(message);
  });

  test("409: a version or a build taken", async () => {
    await add({});
    for (const [body, field] of [
      [{ build: 41 }, "version"],
      [{ version: "1.0.1" }, "build"],
    ] as const) {
      const res = await call("POST", "/app-releases", tokens.platform, { ...RELEASE, ...body });
      expect(res.statusCode).toBe(409);
      expect(res.json().message).toMatch(new RegExp(`^body/${field} `));
    }
    const other = await add({ version: "1.1.0", build: 45 });
    const res = await call("PATCH", `/app-releases/${other.id}`, tokens.platform, {
      version: "1.0.0",
    });
    expect(res.statusCode).toBe(409);
  });

  test("404: no such release", async () => {
    const res = await call("PATCH", `/app-releases/${randomUUID()}`, tokens.platform, {
      notes: "x",
    });
    expect(res.statusCode).toBe(404);
  });

  test("Project admin and observer read only; the supervisor not at all; without a token — 401", async () => {
    const r = await add({});
    // ADR-0069 п. 13: supervisors learn of versions on the phone, not in the admin.
    const supervisor = await call("GET", "/app-releases", tokens.supervisor);
    expect(supervisor.statusCode).toBe(403);
    for (const token of [tokens.admin, tokens.observer, tokens.supervisor]) {
      expect(
        (await call("POST", "/app-releases", token, { ...RELEASE, build: 99 })).statusCode,
      ).toBe(403);
      expect((await call("PATCH", `/app-releases/${r.id}`, token, { notes: "x" })).statusCode).toBe(
        403,
      );
      if (token !== tokens.supervisor) expect((await list(token)).releases).toHaveLength(1);
    }
    const anonymous = await h.app.inject({ method: "GET", url: `${ADMIN}/app-releases` });
    expect(anonymous.statusCode).toBe(401);
    const mobile = await call("GET", "/app-releases", tokens.worker);
    expect(mobile.statusCode).toBe(401);
  });

  test("the write is logged with ids only", async () => {
    const r = await add({});
    expect(h.sink.lines.findLast((l) => l.event === "releases.created")).toMatchObject({
      release_id: r.id,
      user_id: USERS.platformAdmin.id,
    });
  });
});

describe("the minimum supported version (ADR-0069 п. 15)", () => {
  test("one row: flagging another takes the flag off the previous one", async () => {
    const a = await add({ min_supported: true });
    const b = await add({ version: "1.1.0", build: 45 });
    const res = await call("PATCH", `/app-releases/${b.id}`, tokens.platform, {
      min_supported: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    const l = await list();
    expect(
      l.releases.map((r: { id: string; min_supported: boolean }) => [r.id, r.min_supported]),
    ).toEqual([
      [b.id, true],
      [a.id, false],
    ]);
    expect(l.min_app_version).toBe("1.1.0");
  });

  test("only on a released version; the minimum stays released", async () => {
    const testing = await add({ version: "1.1.0", build: 45, status: "testing" });
    const flag = await call("PATCH", `/app-releases/${testing.id}`, tokens.platform, {
      min_supported: true,
    });
    expect(flag.statusCode).toBe(400);
    expect(flag.json().message).toMatch(/^body\/min_supported/);
    const min = await add({ min_supported: true });
    const withdraw = await call("PATCH", `/app-releases/${min.id}`, tokens.platform, {
      status: "withdrawn",
    });
    expect(withdraw.statusCode).toBe(400);
    expect(withdraw.json().message).toMatch(/^body\/status/);
    const both = await call("PATCH", `/app-releases/${min.id}`, tokens.platform, {
      status: "withdrawn",
      min_supported: false,
    });
    expect(both.statusCode, both.body).toBe(200);
    expect((await list()).min_app_version).toBe("0.0.0");
  });
});

describe("devices in use by version (ADR-0069 п. 14, 15)", () => {
  test("Platform admin: every project", async () => {
    await add({ version: "0.9.0", build: 30 });
    await add({ min_supported: true });
    await add({ version: "1.1.0", build: 45 });
    const l = await list();
    const counts = Object.fromEntries(
      l.releases.map(
        (r: { version: string; devices_on_version: number; devices_below_version: number }) => [
          r.version,
          [r.devices_on_version, r.devices_below_version],
        ],
      ),
    );
    // Field worker: 1.0.0+40 and 1.1.0+45; supervisor: 1.1.0+46; the other project: 0.9.0+30.
    expect(counts).toEqual({ "1.1.0": [2, 2], "1.0.0": [1, 1], "0.9.0": [1, 0] });
    expect(l.devices).toEqual({
      scope: "all",
      below_minimum: [{ ...AUDIT, devices: 1 }],
    });
  });

  test("Project admin and observer: their project", async () => {
    await add({ min_supported: true, version: "1.1.0", build: 45 });
    for (const token of [tokens.admin, tokens.observer]) {
      const l = await list(token);
      expect(l.releases[0]).toMatchObject({ devices_on_version: 2, devices_below_version: 1 });
      expect(l.devices).toEqual({
        scope: "own",
        below_minimum: [{ ...MERCH, devices: 1 }],
      });
    }
  });

  test("a device of a user in two projects counts once by version, in each project below the minimum", async () => {
    await add({ min_supported: true });
    await add({ version: "0.9.0", build: 30 });
    // After the sign-in: a second mobile membership would refuse the next one (RFC-0).
    await query(
      h.db.ownerUrl,
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
       VALUES ($1, $2, $3, 'field_worker')`,
      [IDS.tenant, IDS.project, OTHER.id],
    );
    try {
      const l = await list();
      expect(l.releases[1]).toMatchObject({ version: "0.9.0", devices_on_version: 1 });
      expect(l.releases[0]).toMatchObject({ version: "1.0.0", devices_below_version: 1 });
      // By client and project name: «Demo Audit» before «Demo Merch».
      expect(l.devices.below_minimum).toEqual([
        { ...AUDIT, devices: 1 },
        { ...MERCH, devices: 1 },
      ]);
    } finally {
      await query(
        h.db.ownerUrl,
        "DELETE FROM project_membership WHERE user_id = $1 AND project_id = $2",
        [OTHER.id, IDS.project],
      );
    }
  });

  test("a revoked device is not in use", async () => {
    await add({ version: "2.0.0", build: 100 });
    const token = await phone(OTHER.email, "2.0.0+100", "revoked-phone");
    expect(token).toBeTruthy();
    expect((await list()).releases[0].devices_on_version).toBe(1);
    await query(
      h.db.ownerUrl,
      `UPDATE device SET revoked_at = now() WHERE client_device_id = 'revoked-phone'`,
    );
    expect((await list()).releases[0].devices_on_version).toBe(0);
  });
});

describe("mobile responses: the minimum from the table and the latest version (ADR-0069 п. 4, 6)", () => {
  test("no release: the minimum of the environment, no latest header", async () => {
    const res = await pull("0.1.0");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["x-min-app-version"]).toBe("0.0.0");
    expect(res.headers["x-latest-app-version"]).toBeUndefined();
  });

  test("a release is told at once; a newer minimum refuses pull with 426, not the outbox", async () => {
    const r = await add({ version: "1.1.0", build: 45 });
    const told = await pull("1.0.0+40");
    expect(told.statusCode).toBe(200);
    expect(told.headers["x-latest-app-version"]).toBe("1.1.0");
    await call("PATCH", `/app-releases/${r.id}`, tokens.platform, { min_supported: true });
    const refused = await pull("1.0.0+40");
    expect(refused.statusCode).toBe(426);
    expect(refused.json().min_app_version).toBe("1.1.0");
    expect(refused.headers["x-min-app-version"]).toBe("1.1.0");
    expect((await pull("1.1.0+45")).statusCode).toBe(200);
    // Sign-in is never refused by version, and tells both versions too.
    const login = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/login`,
      payload: {
        email: USERS.fieldWorker.email,
        password: PASSWORD,
        device: { ...DEVICE, device_id: "worker-1", app_version: "1.0.0+40" },
      },
    });
    expect(login.statusCode).toBe(200);
    expect(login.headers).toMatchObject({
      "x-min-app-version": "1.1.0",
      "x-latest-app-version": "1.1.0",
    });
  });

  test("testing and withdrawn versions are not the latest", async () => {
    await add({});
    await add({ version: "1.2.0", build: 50, status: "testing", released_at: null });
    const w = await add({ version: "1.1.0", build: 45 });
    await call("PATCH", `/app-releases/${w.id}`, tokens.platform, { status: "withdrawn" });
    expect((await pull("1.0.0")).headers["x-latest-app-version"]).toBe("1.0.0");
  });

  test("a change outside the API is read within a minute (cache of 60 s)", async () => {
    await pull("1.0.0");
    await query(
      h.db.ownerUrl,
      `INSERT INTO app_release (version, build, platforms, status, released_at)
       VALUES ('3.0.0', 300, '{android}', 'released', '2026-10-22')`,
    );
    h.advance(59);
    expect((await pull("1.0.0")).headers["x-latest-app-version"]).toBeUndefined();
    h.advance(1);
    expect((await pull("1.0.0")).headers["x-latest-app-version"]).toBe("3.0.0");
  });

  test("admin responses carry neither header", async () => {
    await add({ min_supported: true });
    const res = await call("GET", "/app-releases", tokens.platform);
    expect(res.headers["x-min-app-version"]).toBeUndefined();
    expect(res.headers["x-latest-app-version"]).toBeUndefined();
  });
});

describe("MIN_APP_VERSION stays the floor", () => {
  let floor: Harness;
  beforeAll(async () => {
    floor = await harness(undefined, { minAppVersion: "1.4.0+12" });
  });
  afterAll(async () => {
    await floor?.close();
  });

  test("the higher of the variable and the table", async () => {
    const login = () =>
      floor.app.inject({
        method: "POST",
        url: `${ADMIN}/auth/login`,
        payload: { email: USERS.platformAdmin.email, password: PASSWORD },
      });
    const admin = (await login()).json().access_token;
    const post = (body: object) =>
      floor.app.inject({
        method: "POST",
        url: `${ADMIN}/app-releases`,
        headers: { authorization: `Bearer ${admin}` },
        payload: { ...RELEASE, ...body },
      });
    const mobileLogin = () =>
      floor.app.inject({
        method: "POST",
        url: `${MOBILE}/auth/login`,
        payload: { email: USERS.fieldWorker.email, password: PASSWORD, device: DEVICE },
      });
    expect((await post({ version: "1.3.0", build: 10, min_supported: true })).statusCode).toBe(201);
    expect((await mobileLogin()).headers["x-min-app-version"]).toBe("1.4.0+12");
    expect((await post({ version: "1.5.0", build: 20, min_supported: true })).statusCode).toBe(201);
    expect((await mobileLogin()).headers["x-min-app-version"]).toBe("1.5.0");
  });
});
