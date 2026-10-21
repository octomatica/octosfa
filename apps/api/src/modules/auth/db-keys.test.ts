// S3-9 (task 3.9, ADR-0042): copies of local database keys over HTTP against a migrated Postgres,
// through the sfa_platform role — saved after sign-in, issued after a new sign-in from a phone that
// lost its secure storage, only to the same user, never after revocation or deactivation, a
// database with a live copy of another user is kept (409), and copies are deleted by the retention
// after 30 days without a refresh or 7 days after deactivation.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import { KEY_COPY_TTL_SECONDS, UPLOAD_WINDOW_SECONDS } from "./index.ts";

const MOBILE = SURFACES.mobile.prefix;
const DAY = 24 * 60 * 60;
/** The phone after it lost its secure storage: a new installation id (ADR-0012). */
const RESTORED = { ...DEVICE, device_id: "a1b2c3d4-install-restored" };

let h: Harness;
beforeAll(async () => {
  h = await harness();
});
afterAll(() => h.close());

const secrets = new Set<string>([PASSWORD]);
const newKey = () => {
  const key = randomBytes(32).toString("hex");
  secrets.add(key);
  return key;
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

async function refresh(refreshToken: string) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/auth/refresh`,
    payload: { refresh_token: refreshToken },
  });
  const body = res.json() as { access_token: string; refresh_token: string };
  if (res.statusCode === 200) {
    secrets.add(body.access_token);
    secrets.add(body.refresh_token);
  }
  return { status: res.statusCode, body };
}

async function save(token: string, dbId: string, key: unknown, app: Harness = h) {
  const res = await app.app.inject({
    method: "PUT",
    url: `${MOBILE}/db-keys/${dbId}`,
    headers: { authorization: `Bearer ${token}` },
    payload: { key },
  });
  return { status: res.statusCode, body: res.body ? res.json() : null };
}

async function fetchKey(token: string, dbId: string, app: Harness = h) {
  const res = await app.app.inject({
    method: "GET",
    url: `${MOBILE}/db-keys/${dbId}`,
    headers: { authorization: `Bearer ${token}` },
  });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> };
}

const NOT_FOUND = {
  statusCode: 404,
  error: "Not Found",
  message: "No database key copy for this database",
  code: "db_key_not_found",
};

const OTHER_USER = {
  statusCode: 409,
  error: "Conflict",
  message: "This database holds data of another user: they must sign in on this phone",
  code: "other_user",
};

async function copies(dbId: string) {
  return query<{ user_id: string; device_id: string; nonce: Buffer; ciphertext: Buffer }>(
    h.db.ownerUrl,
    "SELECT user_id, device_id, nonce, ciphertext FROM db_key_copy WHERE db_id = $1",
    [dbId],
  );
}

describe("S3-9 the key comes back after a new sign-in", () => {
  const dbId = randomUUID();
  const key = newKey();

  test("saved after sign-in: 204, repeatable, stored encrypted", async () => {
    const { access_token } = await signIn(USERS.fieldWorker.email);
    expect(await save(access_token, dbId, key)).toEqual({ status: 204, body: null });
    expect(await save(access_token, dbId, key)).toEqual({ status: 204, body: null });
    const rows = await copies(dbId);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row?.user_id).toBe(USERS.fieldWorker.id);
    expect(row?.nonce).toHaveLength(12);
    expect(row?.ciphertext.toString("hex")).not.toContain(key);
  });

  test("a new installation of the same user gets the key, and moves the copy to it", async () => {
    const { access_token } = await signIn(USERS.fieldWorker.email, RESTORED);
    expect(await fetchKey(access_token, dbId)).toEqual({ status: 200, body: { key } });
    expect(await save(access_token, dbId, key)).toEqual({ status: 204, body: null });
    // Most recent sign-in first: the restored installation.
    const [restored] = await h.accounts.devices(USERS.fieldWorker.id);
    expect((await copies(dbId)).map((r) => r.device_id)).toEqual([restored?.id]);
  });

  test("an unknown database gets 404", async () => {
    const { access_token } = await signIn(USERS.fieldWorker.email);
    expect(await fetchKey(access_token, randomUUID())).toEqual({ status: 404, body: NOT_FOUND });
  });
});

describe("S3-9 the copy is given only to its own user (ADR-0042 п. 4, 8)", () => {
  test("another user of the same database has a copy of their own and never gets the first", async () => {
    const dbId = randomUUID();
    const key = newKey();
    const worker = await signIn(USERS.fieldWorker.email);
    expect((await save(worker.access_token, dbId, key)).status).toBe(204);

    // The phone changed hands after it lost its key: the data of the first user stays on it.
    const other = await signIn(USERS.supervisor.email);
    expect(await fetchKey(other.access_token, dbId)).toEqual({ status: 409, body: OTHER_USER });
    // After a change of user on the phone both keep a copy (ADR-0042 п. 1).
    expect((await save(other.access_token, dbId, key)).status).toBe(204);
    expect((await copies(dbId)).map((r) => r.user_id).sort()).toEqual(
      [USERS.fieldWorker.id, USERS.supervisor.id].sort(),
    );
    expect(await fetchKey(worker.access_token, dbId)).toEqual({ status: 200, body: { key } });
  });

  test("an admin token, no token and malformed input are refused", async () => {
    const dbId = randomUUID();
    const admin = await h.app.inject({
      method: "POST",
      url: `${SURFACES.admin.prefix}/auth/login`,
      payload: { email: USERS.supervisor.email, password: PASSWORD },
    });
    const adminToken = (admin.json() as { access_token: string }).access_token;
    secrets.add(adminToken);
    expect((await fetchKey(adminToken, dbId)).status).toBe(401);
    expect((await save(adminToken, dbId, newKey())).status).toBe(401);
    const none = await h.app.inject({ method: "GET", url: `${MOBILE}/db-keys/${dbId}` });
    expect(none.statusCode).toBe(401);

    const { access_token } = await signIn(USERS.fieldWorker.email);
    for (const bad of ["ABCD", newKey().toUpperCase(), `${newKey()}00`, 42]) {
      expect((await save(access_token, dbId, bad)).status).toBe(400);
    }
    expect((await fetchKey(access_token, "not-a-uuid")).status).toBe(400);
    expect(await copies(dbId)).toEqual([]);
  });
});

describe("409 only while the copy of the other user is alive", () => {
  test("the device of the other user revoked: 404, the phone may start clean", async () => {
    const dbId = randomUUID();
    const phone = { ...DEVICE, device_id: "a1b2c3d4-install-handed", model: "Handed phone" };
    const worker = await signIn(USERS.fieldWorker.email, phone);
    expect((await save(worker.access_token, dbId, newKey())).status).toBe(204);
    const other = await signIn(USERS.supervisor.email);
    expect((await fetchKey(other.access_token, dbId)).status).toBe(409);

    const handed = (await h.accounts.devices(USERS.fieldWorker.id)).find(
      (d) => d.model === "Handed phone",
    );
    if (!handed) throw new Error("no device");
    await h.accounts.revokeDevice(USERS.fieldWorker.id, handed.id, h.app.log);
    expect(await fetchKey(other.access_token, dbId)).toEqual({ status: 404, body: NOT_FOUND });
  });
});

describe("refusals the routes cannot tell apart (ADR-0042 п. 4)", () => {
  test("a revoked device saves nothing while its access token lives (403)", async () => {
    const dbId = randomUUID();
    const phone = { ...DEVICE, device_id: "a1b2c3d4-install-revoked", model: "Revoked phone" };
    const { access_token } = await signIn(USERS.fieldWorker.email, phone);
    const revoked = (await h.accounts.devices(USERS.fieldWorker.id)).find(
      (d) => d.model === "Revoked phone",
    );
    if (!revoked) throw new Error("no device");
    await h.accounts.revokeDevice(USERS.fieldWorker.id, revoked.id, h.app.log);
    expect(await save(access_token, dbId, newKey())).toEqual({
      status: 403,
      body: { statusCode: 403, error: "Forbidden", message: "This device is revoked" },
    });
    expect(await copies(dbId)).toEqual([]);
  });

  test("a copy of a revoked device, a copy that does not decrypt, a deactivated user: 404", async () => {
    // One installation per database: a new database saved from a device replaces the old copy.
    const phone = (name: string) => ({
      ...DEVICE,
      device_id: `a1b2c3d4-install-${name}`,
      model: name,
    });
    const tokens = new Map<string, string>();
    const dbs = { revoked: randomUUID(), broken: randomUUID(), deactivated: randomUUID() };
    for (const [name, dbId] of Object.entries(dbs)) {
      const { access_token } = await signIn(USERS.fieldWorker.email, phone(`raced-${name}`));
      tokens.set(name, access_token);
      expect((await save(access_token, dbId, newKey())).status).toBe(204);
    }
    const token = (name: string) => tokens.get(name) ?? "";
    // Copies survive these only in a race with revocation or after a change of the secret.
    await query(
      h.db.ownerUrl,
      "UPDATE device SET revoked_at = now() WHERE model = 'raced-revoked'",
    );
    await query(h.db.ownerUrl, "UPDATE db_key_copy SET ciphertext = $2 WHERE db_id = $1", [
      dbs.broken,
      randomBytes(48),
    ]);
    const restored = await signIn(USERS.fieldWorker.email, RESTORED);
    expect(await fetchKey(restored.access_token, dbs.revoked)).toEqual({
      status: 404,
      body: NOT_FOUND,
    });
    expect(await fetchKey(token("broken"), dbs.broken)).toEqual({ status: 404, body: NOT_FOUND });

    // Deactivated a moment ago: the access token still passes the guard, the key is not given.
    await h.accounts.deactivate(USERS.fieldWorker.id, h.app.log);
    expect(await fetchKey(token("deactivated"), dbs.deactivated)).toEqual({
      status: 404,
      body: NOT_FOUND,
    });
    await h.accounts.reactivate(USERS.fieldWorker.id);

    const reasons = h.sink.lines
      .filter((l) => l.event === "auth.db_key_refused")
      .map((l) => l.reason);
    expect(reasons).toEqual(
      expect.arrayContaining(["device_revoked", "undecryptable", "user_deactivated"]),
    );
  });
});

describe("one database per installation", () => {
  test("a new database saved from the same device replaces the user's old copy there", async () => {
    const { access_token } = await signIn(USERS.fieldWorker.email);
    const old = randomUUID();
    const fresh = randomUUID();
    expect((await save(access_token, old, newKey())).status).toBe(204);
    expect((await save(access_token, fresh, newKey())).status).toBe(204);
    expect(await copies(old)).toEqual([]);
    expect(await copies(fresh)).toHaveLength(1);
  });
});

describe("S3-9 after the device is revoked the key is not given", () => {
  test("revocation deletes the copies of the device; a new installation gets 404", async () => {
    const dbId = randomUUID();
    const phone = { ...DEVICE, device_id: "a1b2c3d4-install-lost", model: "Lost phone" };
    const { access_token } = await signIn(USERS.fieldWorker.email, phone);
    expect((await save(access_token, dbId, newKey())).status).toBe(204);
    const lost = (await h.accounts.devices(USERS.fieldWorker.id)).find(
      (d) => d.model === "Lost phone",
    );
    if (!lost) throw new Error("no device");
    await h.accounts.revokeDevice(USERS.fieldWorker.id, lost.id, h.app.log);
    expect(await copies(dbId)).toEqual([]);

    const again = await signIn(USERS.fieldWorker.email, RESTORED);
    expect(await fetchKey(again.access_token, dbId)).toEqual({ status: 404, body: NOT_FOUND });
    const revoked = h.sink.lines.find((l) => l.event === "auth.device_revoked");
    expect(revoked).toMatchObject({ deleted_key_copies: 1 });
  });
});

describe("retention: 30 days without a refresh, 7 days after deactivation", () => {
  test("a refresh from the device keeps the copy; 30 days without one end it", async () => {
    const dbId = randomUUID();
    const phone = { ...DEVICE, device_id: "a1b2c3d4-install-idle", model: "Idle phone" };
    const key = newKey();
    const tokens = await signIn(USERS.supervisor.email, phone);
    expect((await save(tokens.access_token, dbId, key)).status).toBe(204);

    h.advance(KEY_COPY_TTL_SECONDS - DAY);
    expect((await refresh(tokens.refresh_token)).status).toBe(200);
    h.advance(2 * DAY);
    expect(await h.dbKeys.deleteExpired()).toEqual({ stale: expect.any(Number), deactivated: 0 });
    expect(await copies(dbId)).toHaveLength(1);
    // The phone that lost its key signs in as a new installation.
    const restored = await signIn(USERS.supervisor.email, RESTORED);
    expect(await fetchKey(restored.access_token, dbId)).toEqual({ status: 200, body: { key } });

    h.advance(KEY_COPY_TTL_SECONDS);
    // Not issued before the timer runs either.
    const late = await signIn(USERS.supervisor.email, RESTORED);
    expect(await fetchKey(late.access_token, dbId)).toEqual({ status: 404, body: NOT_FOUND });
    const deleted = await h.dbKeys.deleteExpired();
    expect(deleted.stale).toBeGreaterThanOrEqual(1);
    expect(await copies(dbId)).toEqual([]);
  });

  test("an outbox-only token gets 403; the copies go once the upload window is over", async () => {
    const dbId = randomUUID();
    const tokens = await signIn(USERS.fieldWorker.email);
    expect((await save(tokens.access_token, dbId, newKey())).status).toBe(204);
    await h.accounts.deactivate(USERS.fieldWorker.id, h.app.log);

    h.advance(DAY);
    const outboxOnly = await refresh(tokens.refresh_token);
    expect(outboxOnly.status).toBe(200);
    expect((await fetchKey(outboxOnly.body.access_token, dbId)).status).toBe(403);
    expect((await save(outboxOnly.body.access_token, dbId, newKey())).status).toBe(403);
    expect(await h.dbKeys.deleteExpired()).toMatchObject({ deactivated: 0 });
    expect(await copies(dbId)).toHaveLength(1);

    h.advance(UPLOAD_WINDOW_SECONDS);
    expect((await h.dbKeys.deleteExpired()).deactivated).toBeGreaterThanOrEqual(1);
    expect(await copies(dbId)).toEqual([]);
    await h.accounts.reactivate(USERS.fieldWorker.id);
  });
});

describe("security log", () => {
  test("names the user, the database and the reason, never a key or a token", () => {
    const events = h.sink.lines.map((l) => l.event);
    expect(events).toEqual(
      expect.arrayContaining(["auth.db_key_saved", "auth.db_key_issued", "auth.db_key_refused"]),
    );
    const refused = h.sink.lines.filter((l) => l.event === "auth.db_key_refused");
    expect(refused.map((l) => l.reason)).toEqual(expect.arrayContaining(["no_copy", "expired"]));
    for (const secret of secrets) expect(h.sink.text).not.toContain(secret);
  });
});

describe("DB_KEY_SECRET not set", () => {
  let off: Harness;
  beforeAll(async () => {
    off = await harness(undefined, { dbKeySecret: null });
  });
  afterAll(() => off.close());

  test("both routes answer 503 and nothing is stored", async () => {
    const res = await off.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/login`,
      payload: { email: USERS.fieldWorker.email, password: PASSWORD, device: DEVICE },
    });
    const { access_token } = res.json() as { access_token: string };
    const dbId = randomUUID();
    const unavailable = {
      statusCode: 503,
      error: "Service Unavailable",
      message: "Database key copies are not available, try again later",
    };
    expect(await save(access_token, dbId, newKey(), off)).toEqual({
      status: 503,
      body: unavailable,
    });
    expect(await fetchKey(access_token, dbId, off)).toEqual({ status: 503, body: unavailable });
  });
});
