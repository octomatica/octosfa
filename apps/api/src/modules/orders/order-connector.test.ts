// Task O.8 against a migrated Postgres: the connector of orders of a project and its webhook
// secret (RFC-7 «Коннекторы», «Админка», ADR-0134) — who may, the secret shown once and sealed with
// the key of the environment, a new secret, the address rules, the key not configured, and the
// isolation of projects. «Повторить передачу» and the schedule on acceptance are in
// accept-orders.test.ts, where there are orders.
import { openSecret } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  CONNECTOR_TEST_KEYS,
  type Harness,
  harness,
  IDS,
  PASSWORD,
  USERS,
} from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const OTHER = IDS.otherProject;

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "" };

async function token(app: Harness, email: string): Promise<string> {
  const res = await app.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

beforeAll(async () => {
  h = await harness();
  for (const role of Object.keys(tokens) as (keyof typeof tokens)[]) {
    tokens[role] = await token(h, USERS[role].email);
  }
});
afterAll(() => h.close());

const call = (
  method: "GET" | "PUT" | "POST",
  path: string,
  as = tokens.projectAdmin,
  payload?: unknown,
  app = h,
) =>
  app.app.inject({
    method,
    url: `${ADMIN}/projects/${path}`,
    headers: { authorization: `Bearer ${as}` },
    ...(payload !== undefined && { payload: payload as Record<string, unknown> }),
  });

const sealedOf = async (project: string) => {
  const [row] = await query<{
    tenant_id: string;
    secret_key_id: string;
    secret_nonce: Buffer;
    secret_ciphertext: Buffer;
  }>(
    h.db.ownerUrl,
    `SELECT tenant_id, secret_key_id, secret_nonce, secret_ciphertext FROM order_connector
      WHERE project_id = $1`,
    [project],
  );
  if (!row) throw new Error("no connector row");
  return openSecret(
    CONNECTOR_TEST_KEYS,
    { tenantId: row.tenant_id, projectId: project },
    { keyId: row.secret_key_id, nonce: row.secret_nonce, ciphertext: row.secret_ciphertext },
  );
};

describe("connector settings", () => {
  test("no row: connector «Нет», no address, no secret", async () => {
    const res = await call("GET", `${P}/order-connector`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      connector: "none",
      webhook_url: null,
      webhook_secret: null,
      secrets_available: true,
    });
  });

  test("the first webhook gets its secret once; it is sealed, the settings never show it", async () => {
    const res = await call("PUT", `${P}/order-connector`, tokens.projectAdmin, {
      connector: "webhook",
      webhook_url: "https://erp.example.com/orders",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const secret = res.json().secret as string;
    expect(secret).toMatch(/^whsec_[\w-]{43}$/);
    expect(res.json()).toMatchObject({
      connector: "webhook",
      webhook_url: "https://erp.example.com/orders",
      webhook_secret: { prefix: secret.slice(0, 12), created_at: expect.any(String) },
    });
    expect(await sealedOf(P)).toBe(secret);
    const [raw] = await query<{ c: Buffer }>(
      h.db.ownerUrl,
      "SELECT secret_ciphertext AS c FROM order_connector WHERE project_id = $1",
      [P],
    );
    expect(raw?.c.toString("utf8")).not.toContain(secret.slice(6));

    const read = await call("GET", `${P}/order-connector`);
    expect(read.body).not.toContain(secret);
    expect(read.json().webhook_secret.prefix).toBe(secret.slice(0, 12));
    // Changing the address keeps the secret.
    const again = await call("PUT", `${P}/order-connector`, tokens.projectAdmin, {
      connector: "webhook",
      webhook_url: "https://erp.example.com/v2/orders",
    });
    expect(again.json()).toMatchObject({
      secret: null,
      webhook_url: "https://erp.example.com/v2/orders",
    });
    expect(await sealedOf(P)).toBe(secret);
    expect(h.sink.text).not.toContain(secret);
  });

  test("a new secret replaces the old one and is in its response only", async () => {
    const old = await sealedOf(P);
    const res = await call("POST", `${P}/order-connector/webhook-secret`);
    expect(res.statusCode).toBe(201);
    expect(res.headers["cache-control"]).toBe("no-store");
    const secret = res.json().secret as string;
    expect(secret).not.toBe(old);
    expect(res.json().prefix).toBe(secret.slice(0, 12));
    expect(await sealedOf(P)).toBe(secret);
    expect(h.sink.text).not.toContain(secret);
  });

  test("«Нет» keeps the address and the secret, so switching back needs nothing new", async () => {
    const secret = await sealedOf(P);
    const off = await call("PUT", `${P}/order-connector`, tokens.projectAdmin, {
      connector: "none",
    });
    expect(off.json()).toMatchObject({
      connector: "none",
      webhook_url: "https://erp.example.com/v2/orders",
      secret: null,
    });
    const on = await call("PUT", `${P}/order-connector`, tokens.platformAdmin, {
      connector: "webhook",
      webhook_url: "https://erp.example.com/v2/orders",
    });
    expect(on.json()).toMatchObject({ connector: "webhook", secret: null });
    expect(await sealedOf(P)).toBe(secret);
  });

  test.each([
    ["no address for the webhook", { connector: "webhook" }],
    ["an http address", { connector: "webhook", webhook_url: "http://erp.example.com" }],
    ["not a URL", { connector: "webhook", webhook_url: "erp" }],
    [
      "credentials in the URL",
      { connector: "webhook", webhook_url: "https://u:p@erp.example.com" },
    ],
    [
      "a too long address",
      { connector: "webhook", webhook_url: `https://e.com/${"a".repeat(2000)}` },
    ],
    ["an unknown connector", { connector: "ftp" }],
    ["an unknown field", { connector: "none", secret: "x" }],
  ])("refuses %s: 400", async (_, payload) => {
    const res = await call("PUT", `${OTHER}/order-connector`, tokens.platformAdmin, payload);
    expect(res.statusCode).toBe(400);
  });

  test("Russian texts of refusals", async () => {
    const res = await h.app.inject({
      method: "PUT",
      url: `${ADMIN}/projects/${OTHER}/order-connector`,
      headers: { authorization: `Bearer ${tokens.platformAdmin}`, "accept-language": "ru" },
      payload: { connector: "webhook" },
    });
    expect(res.json().message).toContain("Коннектору «Вебхук» нужен адрес https://");
  });
});

describe("who may", () => {
  test("the observer and the supervisor: 403 on every route; another client's project: 404", async () => {
    for (const as of [tokens.observer, tokens.supervisor]) {
      expect((await call("GET", `${P}/order-connector`, as)).statusCode).toBe(403);
      expect(
        (await call("PUT", `${P}/order-connector`, as, { connector: "none" })).statusCode,
      ).toBe(403);
      expect((await call("POST", `${P}/order-connector/webhook-secret`, as)).statusCode).toBe(403);
    }
    const unknown = "0d000000-0000-4000-8000-0000000000ff";
    expect((await call("GET", `${unknown}/order-connector`)).statusCode).toBe(404);
    expect((await call("POST", `${unknown}/order-connector/webhook-secret`)).statusCode).toBe(404);
  });

  test("projects do not see each other's connector (RLS)", async () => {
    const other = await call("GET", `${OTHER}/order-connector`, tokens.platformAdmin);
    expect(other.json()).toMatchObject({ connector: "none", webhook_secret: null });
    const rows = await query<{ project_id: string }>(
      h.db.appUrl,
      "SELECT project_id FROM order_connector",
    );
    expect(rows).toEqual([]);
  });
});

describe("the key of the environment not set", () => {
  let bare: Harness;
  let pa: string;
  beforeAll(async () => {
    bare = await harness(undefined, { connectorKeys: null });
    pa = await token(bare, USERS.projectAdmin.email);
  });
  afterAll(() => bare.close());

  test("no secret can be issued: 503; «Нет» and reading still work", async () => {
    const read = await call("GET", `${P}/order-connector`, pa, undefined, bare);
    expect(read.json()).toMatchObject({ secrets_available: false });
    const webhook = await call(
      "PUT",
      `${P}/order-connector`,
      pa,
      { connector: "webhook", webhook_url: "https://erp.example.com/orders" },
      bare,
    );
    expect(webhook.statusCode).toBe(503);
    expect(
      (await call("POST", `${P}/order-connector/webhook-secret`, pa, undefined, bare)).statusCode,
    ).toBe(503);
    const none = await call("PUT", `${P}/order-connector`, pa, { connector: "none" }, bare);
    expect(none.statusCode).toBe(200);
  });
});
