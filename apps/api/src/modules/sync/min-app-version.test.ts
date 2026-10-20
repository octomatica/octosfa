// Task 3.8, S3-8 (ADR-0044): the minimum app version of the mobile API against Postgres in a
// container — the header of every mobile response, 426 on pull and config, the outbox and sign-in
// accepted from an older app, the version the app reports kept on its device, and the devices whose
// app does not understand a config version.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const MOBILE = SURFACES.mobile.prefix;
const P = IDS.project;
const MINIMUM = "1.4.0+12";
/** Version with the templates of the slice 1 fixture (version 1 of `seedVisits` is empty). */
const CONFIG = 2;

async function seed(db: TestDatabase) {
  await seedVisits(db);
  const doc = JSON.parse(
    readFileSync(
      new URL("../../../../../contracts/fixtures/configs/slice1_visit.json", import.meta.url),
      "utf8",
    ),
  );
  doc.config_version = CONFIG;
  await query(
    db.ownerUrl,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, $3, $4::jsonb, $5)`,
    [IDS.tenant, P, CONFIG, JSON.stringify(doc), USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
    [IDS.tenant, P, USERS.fieldWorker.id, OUTLET.a],
  );
}

let h: Harness;
let worker: string;

beforeAll(async () => {
  h = await harness(undefined, { seed, minAppVersion: MINIMUM });
  worker = await mobileToken(h, USERS.fieldWorker.email);
});

afterAll(async () => {
  await h?.close();
});

const versions = (app?: string, schema?: string) => ({
  ...(app === undefined ? {} : { "x-app-version": app }),
  ...(schema === undefined ? {} : { "x-config-schema-version": schema }),
});

function pull(headers: Record<string, string>, o: { token?: string; project?: string } = {}) {
  return h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${o.project ?? P}/sync/pull`,
    headers: { authorization: `Bearer ${o.token ?? worker}`, ...headers },
    payload: { streams: { outlets: { cursor: null } } },
  });
}

function config(headers: Record<string, string>) {
  return h.app.inject({
    method: "GET",
    url: `${MOBILE}/projects/${P}/config/${CONFIG}`,
    headers: { authorization: `Bearer ${worker}`, ...headers },
  });
}

function putVisit(id: string, headers: Record<string, string>) {
  const [before, after] = [randomUUID(), randomUUID()];
  const photo = (photoId: string, key: string) => ({
    id: photoId,
    question_key: key,
    taken_at: "2026-10-15T08:10:00Z",
    source: "camera",
  });
  return h.app.inject({
    method: "PUT",
    url: `${MOBILE}/projects/${P}/visits/${id}`,
    headers: {
      authorization: `Bearer ${worker}`,
      "x-device-time": "2026-10-15T10:31:00+02:00",
      ...headers,
    },
    payload: {
      outlet_id: OUTLET.a,
      config_version: CONFIG,
      template_key: "slice1_visit",
      revision: 1,
      started_at: "2026-10-15T08:00:00Z",
      finished_at: "2026-10-15T08:25:00Z",
      answers: [
        { key: "shelf_photo_before", value: [before] },
        { key: "display_ok", value: true },
        { key: "price_tags_ok", value: false },
        { key: "shelf_photo_after", value: [after] },
      ],
      photos: [photo(before, "shelf_photo_before"), photo(after, "shelf_photo_after")],
    },
  });
}

async function deviceOf(userId: string) {
  const [row] = await query(
    h.db.ownerUrl,
    `SELECT id, app_version, max_schema_version, updated_at FROM device WHERE user_id = $1`,
    [userId],
  );
  return row as {
    id: string;
    app_version: string;
    max_schema_version: number | null;
    updated_at: Date;
  };
}

describe("every mobile response tells the minimum", () => {
  test("sign-in, its refusal, a missing token, pull and the outbox", async () => {
    const answers = [
      await h.app.inject({
        method: "POST",
        url: `${MOBILE}/auth/login`,
        payload: { email: USERS.fieldWorker.email, password: PASSWORD, device: DEVICE },
      }),
      await h.app.inject({
        method: "POST",
        url: `${MOBILE}/auth/login`,
        payload: { email: USERS.fieldWorker.email, password: "wrong", device: DEVICE },
      }),
      await h.app.inject({
        method: "POST",
        url: `${MOBILE}/projects/${P}/sync/pull`,
        payload: { streams: {} },
      }),
      await pull(versions("1.0.0")),
      await pull(versions(MINIMUM)),
      await putVisit(randomUUID(), {}),
    ];
    expect(answers.map((r) => r.statusCode)).toEqual([200, 401, 401, 426, 200, 201]);
    for (const res of answers) expect(res.headers["x-min-app-version"]).toBe(MINIMUM);
  });

  test("admin responses do not carry it", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${SURFACES.admin.prefix}/auth/login`,
      payload: { email: USERS.projectAdmin.email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["x-min-app-version"]).toBeUndefined();
  });
});

describe("pull and config refuse an older app with 426", () => {
  test.each([
    ["the minimum", MINIMUM, 200],
    ["a later build", "1.4.0+13", 200],
    ["a later version without a build", "1.5.0", 200],
    ["an earlier build", "1.4.0+11", 426],
    ["an earlier version", "1.3.9+99", 426],
    ["no build number: build 0", "1.4.0", 426],
    ["no header", undefined, 426],
    ["not a version", "latest", 426],
  ])("%s", async (_, app, status) => {
    const res = await pull(versions(app));
    expect(res.statusCode, res.body).toBe(status);
    if (status === 426) {
      expect(res.json()).toEqual({
        statusCode: 426,
        error: "Upgrade Required",
        message: "Update the app: this version is older than the minimum",
        code: "app_update_required",
        min_app_version: MINIMUM,
      });
    }
    expect((await config(versions(app))).statusCode).toBe(status);
  });

  test("the refusal is logged with the version, not the user's data", async () => {
    await pull(versions("0.9.0+1"));
    expect(h.sink.lines.findLast((l) => l.event === "sync.app_update_required")).toMatchObject({
      user_id: USERS.fieldWorker.id,
      app_version: "0.9.0+1",
    });
  });

  test("a stranger to the project gets 403 first, whatever the version", async () => {
    const res = await pull(versions("0.1.0"), { project: B.project });
    expect(res.statusCode).toBe(403);
  });
});

describe("an older app keeps its outbox and its session", () => {
  test("a visit is accepted and its photos are not refused by version", async () => {
    const id = randomUUID();
    const res = await putVisit(id, versions("0.1.0"));
    expect(res.statusCode, res.body).toBe(201);
    // No photo storage in this harness: 503, never 426.
    const photo = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${P}/photos/${randomUUID()}/upload-url`,
      headers: { authorization: `Bearer ${worker}`, ...versions("0.1.0") },
    });
    expect(photo.statusCode).toBe(503);
  });

  test("refresh works", async () => {
    const login = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/login`,
      payload: { email: USERS.fieldWorker.email, password: PASSWORD, device: DEVICE },
    });
    const res = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/refresh`,
      headers: versions("0.1.0"),
      payload: { refresh_token: login.json().refresh_token },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe("the device keeps what the app reports on pull", () => {
  test("app version and schema version; the last sign-in stays", async () => {
    const before = await deviceOf(USERS.fieldWorker.id);
    expect(before).toMatchObject({ app_version: DEVICE.app_version, max_schema_version: null });
    await pull(versions("1.4.1+20", "2"));
    const after = await deviceOf(USERS.fieldWorker.id);
    expect(after).toMatchObject({ app_version: "1.4.1+20", max_schema_version: 2 });
    expect(after.updated_at).toEqual(before.updated_at);
  });

  test("an older app reports too, and a schema version that is not a number is unknown", async () => {
    expect((await pull(versions("1.0.0+1", "two"))).statusCode).toBe(426);
    expect(await deviceOf(USERS.fieldWorker.id)).toMatchObject({
      app_version: "1.0.0+1",
      max_schema_version: null,
    });
  });

  test("a sign-in with another build forgets the schema version, the same build keeps it", async () => {
    await pull(versions("1.4.1+20", "2"));
    const signIn = (appVersion: string) =>
      h.app.inject({
        method: "POST",
        url: `${MOBILE}/auth/login`,
        payload: {
          email: USERS.fieldWorker.email,
          password: PASSWORD,
          device: { ...DEVICE, app_version: appVersion },
        },
      });
    expect((await signIn("1.4.1+20")).statusCode).toBe(200);
    expect(await deviceOf(USERS.fieldWorker.id)).toMatchObject({ max_schema_version: 2 });
    // A build before 3.8 never reports it: the device must count as understanding 1 again.
    const login = await signIn("1.3.0+5");
    expect(login.statusCode).toBe(200);
    expect(await deviceOf(USERS.fieldWorker.id)).toMatchObject({
      app_version: "1.3.0+5",
      max_schema_version: null,
    });
    worker = login.json().access_token;
  });

  test("no header changes nothing", async () => {
    await pull(versions("1.4.1+20", "2"));
    await pull({});
    expect(await deviceOf(USERS.fieldWorker.id)).toMatchObject({
      app_version: "1.4.1+20",
      max_schema_version: 2,
    });
  });
});

describe("devices whose app does not understand a config version (publication warning)", () => {
  test("by the reported schema version; not reported — 1; only devices in use", async () => {
    // The worker's app understands 2 (above); the supervisor's has not reported: 1.
    await mobileToken(h, USERS.supervisor.email);
    await pull(versions("1.4.1+20", "2"));
    const supervisorDevice = await deviceOf(USERS.supervisor.id);
    expect(await h.accounts.outdatedDevices(P, 1)).toEqual([]);
    expect(await h.accounts.outdatedDevices(P, 2)).toEqual([
      {
        id: supervisorDevice.id,
        userId: USERS.supervisor.id,
        userName: "supervisor",
        model: DEVICE.model,
        appVersion: DEVICE.app_version,
        maxSchemaVersion: null,
      },
    ]);
    const workerDevice = await deviceOf(USERS.fieldWorker.id);
    expect((await h.accounts.outdatedDevices(P, 3)).map((d) => d.id)).toEqual([
      // By user name: "fieldWorker" before "supervisor".
      workerDevice.id,
      supervisorDevice.id,
    ]);
    // Other projects see none of them.
    expect(await h.accounts.outdatedDevices(B.project, 3)).toEqual([]);

    // A revoked device is not in use.
    await h.accounts.revokeDevice(USERS.supervisor.id, supervisorDevice.id);
    expect((await h.accounts.outdatedDevices(P, 3)).map((d) => d.id)).toEqual([workerDevice.id]);
    // A signed-out device neither: its sessions are revoked.
    await query(h.db.ownerUrl, "UPDATE auth_session SET revoked_at = now() WHERE device_id = $1", [
      workerDevice.id,
    ]);
    expect(await h.accounts.outdatedDevices(P, 3)).toEqual([]);
  });
});
