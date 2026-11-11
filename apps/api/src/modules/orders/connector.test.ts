// Task O.5 against a migrated Postgres: the API key of a project and the batches of its connector
// (scenarios O-3 and O-13, ADR-0133) — issue, replace, revoke and who may; refused keys change
// nothing; errors of elements, an unknown field; the same result as a file (O-2); the access log;
// the limit of requests; RLS between projects.
import { createAppDatabase, sql } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const ADMIN = SURFACES.admin.prefix;
const CONNECTOR = SURFACES.connector.prefix;
const P = IDS.project;
const OTHER = IDS.otherProject;
const ROUTE = `${CONNECTOR}/projects/:projectId/directories/:directory`;
/** A project of another client. */
const FOREIGN = {
  tenant: "0d000000-0000-4000-8000-0000000000f1",
  project: "0d000000-0000-4000-8000-0000000000f2",
};

const SKU = {
  one: "0d000000-0000-4000-8000-0000000000c1",
  two: "0d000000-0000-4000-8000-0000000000c2",
  three: "0d000000-0000-4000-8000-0000000000c3",
};

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "" };

async function token(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

beforeAll(async () => {
  h = await harness(undefined, {
    seed: async (db) => {
      await query(
        db.ownerUrl,
        `INSERT INTO product (id, tenant_id, project_id, external_code, name) VALUES
           ($1, $4, $5, 'SKU-1', 'Juice'), ($2, $4, $5, 'SKU-2', 'Water'),
           ($3, $4, $5, 'SKU-3', 'Tea')`,
        [SKU.one, SKU.two, SKU.three, IDS.tenant, P],
      );
      await query(db.ownerUrl, "INSERT INTO tenant (id, name) VALUES ($1, 'Foreign')", [
        FOREIGN.tenant,
      ]);
      await query(
        db.ownerUrl,
        `INSERT INTO project (id, tenant_id, name, timezone)
         VALUES ($1, $2, 'Foreign project', 'Europe/Berlin')`,
        [FOREIGN.project, FOREIGN.tenant],
      );
    },
  });
  tokens.platformAdmin = await token(USERS.platformAdmin.email);
  tokens.projectAdmin = await token(USERS.projectAdmin.email);
  tokens.observer = await token(USERS.observer.email);
  tokens.supervisor = await token(USERS.supervisor.email);
});
afterAll(() => h.close());

function admin(method: "GET" | "POST" | "DELETE", project = P, as = tokens.projectAdmin) {
  return h.app.inject({
    method,
    url: `${ADMIN}/projects/${project}/api-key`,
    headers: { authorization: `Bearer ${as}` },
  });
}

async function issue(project = P, as = tokens.projectAdmin): Promise<string> {
  const res = await admin("POST", project, as);
  expect(res.statusCode, res.body).toBe(201);
  return res.json().key;
}

function send(
  key: string | undefined,
  directory: string,
  rows: unknown,
  project = P,
  extra: Record<string, string> = {},
) {
  return h.app.inject({
    method: "POST",
    url: `${CONNECTOR}/projects/${project}/directories/${directory}`,
    headers: { ...(key === undefined ? {} : { authorization: `Bearer ${key}` }), ...extra },
    payload: { rows },
  });
}

interface Summary {
  created: number;
  updated: number;
  unchanged: number;
  deactivated: number;
  errors: { row: number; column?: string; code: string }[];
}

async function load(key: string, directory: string, rows: unknown[]): Promise<Summary> {
  const res = await send(key, directory, rows);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const count = async (table: string, project = P) =>
  (
    await query<{ n: number }>(
      h.db.ownerUrl,
      `SELECT count(*)::int AS n FROM ${table} WHERE project_id = $1`,
      [project],
    )
  )[0]?.n;

const csv = (lines: string[]) => Buffer.from(`${lines.join("\n")}\n`).toString("base64");

async function importFile(directory: string, lines: string[]): Promise<Summary> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/projects/${P}/order-directories/${directory}/import`,
    headers: { authorization: `Bearer ${tokens.projectAdmin}` },
    payload: { format: "csv", content_base64: csv(lines) },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

/** Prices of a price list of project P: code → [price, active]. */
async function pricesOf(priceList: string) {
  const rows = await query<{ code: string; price: string; active: boolean }>(
    h.db.ownerUrl,
    `SELECT p.external_code AS code, pp.price::text AS price, pp.active
       FROM product_price pp
       JOIN price_list pl ON pl.id = pp.price_list_id
       JOIN product p ON p.id = pp.product_id
      WHERE pl.project_id = $1 AND pl.external_code = $2
      ORDER BY p.external_code`,
    [P, priceList],
  );
  return rows.map((r) => [r.code, Number(r.price), r.active]);
}

describe("the key in the admin", () => {
  test("observer and supervisor — 403, a project the admin does not see — 404", async () => {
    for (const method of ["GET", "POST", "DELETE"] as const) {
      expect((await admin(method, P, tokens.observer)).statusCode).toBe(403);
      expect((await admin(method, P, tokens.supervisor)).statusCode).toBe(403);
      expect((await admin(method, OTHER)).statusCode).toBe(404);
    }
    const res = await admin("POST", P, tokens.observer);
    expect(res.json().message).toMatch(/API key/);
  });

  test("issue: the key once, no-store; then only its prefix; the server keeps a hash", async () => {
    const before = h.sink.raw.length;
    const res = await admin("POST");
    expect(res.statusCode).toBe(201);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.json();
    expect(body.key).toMatch(/^sfa_[A-Za-z0-9_-]{43}$/);
    expect(body.prefix).toBe(body.key.slice(0, 12));
    expect(body.last_used_at).toBeNull();

    const state = await admin("GET");
    expect(state.statusCode).toBe(200);
    expect(state.json()).toEqual({
      api_key: { prefix: body.prefix, created_at: body.created_at, last_used_at: null },
    });
    expect(state.body).not.toContain(body.key);

    const stored = await query<{ hash: string; prefix: string }>(
      h.db.ownerUrl,
      `SELECT encode(key_hash, 'hex') AS hash, prefix FROM project_api_key
        WHERE project_id = $1 AND revoked_at IS NULL`,
      [P],
    );
    const { createHash } = await import("node:crypto");
    expect(stored).toEqual([
      { hash: createHash("sha256").update(body.key).digest("hex"), prefix: body.prefix },
    ]);
    const lines = h.sink.raw.slice(before).join("\n");
    expect(lines).not.toContain(body.key.slice(12));
    expect(h.sink.lines.slice(before).map((l) => l.event)).toContain("orders.api_key.issued");
  });

  test("replace: the old key stops working at once; one live key per project", async () => {
    const old = await issue(P, tokens.platformAdmin);
    const fresh = await issue();
    expect(
      (await send(old, "price-lists", [{ external_code: "PL-R", name: "R" }])).statusCode,
    ).toBe(401);
    expect(
      (await send(fresh, "price-lists", [{ external_code: "PL-R", name: "R" }])).statusCode,
    ).toBe(200);
    const live = await query<{ n: number }>(
      h.db.ownerUrl,
      "SELECT count(*)::int AS n FROM project_api_key WHERE project_id = $1 AND revoked_at IS NULL",
      [P],
    );
    expect(live).toEqual([{ n: 1 }]);
  });

  test("two issues at once: both answer, one live key, and it is the one that works", async () => {
    const [a, b] = await Promise.all([admin("POST"), admin("POST", P, tokens.platformAdmin)]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    const live = await query<{ prefix: string }>(
      h.db.ownerUrl,
      "SELECT prefix FROM project_api_key WHERE project_id = $1 AND revoked_at IS NULL",
      [P],
    );
    expect(live).toHaveLength(1);
    const rows = [{ external_code: "PL-C", name: "Concurrent" }];
    const codes = [
      (await send(a.json().key, "price-lists", rows)).statusCode,
      (await send(b.json().key, "price-lists", rows)).statusCode,
    ].sort();
    expect(codes).toEqual([200, 401]);
    const working = (await send(a.json().key, "price-lists", rows)).statusCode === 200 ? a : b;
    expect(live[0]?.prefix).toBe(working.json().prefix);
  });

  test("revoke: 204, the key is refused; no key — 404 and GET says none", async () => {
    const key = await issue();
    const before = h.sink.raw.length;
    expect((await admin("DELETE")).statusCode).toBe(204);
    expect(h.sink.lines.slice(before).map((l) => l.event)).toContain("orders.api_key.revoked");
    expect(
      (await send(key, "price-lists", [{ external_code: "PL-X", name: "X" }])).statusCode,
    ).toBe(401);
    const again = await admin("DELETE");
    expect(again.statusCode).toBe(404);
    expect(again.json().message).toBe("The project has no API key");
    expect((await admin("GET")).json()).toEqual({ api_key: null });
  });
});

describe("refused keys (O-3, O-13)", () => {
  test("no key, garbage, another project's key, a revoked key — 401 and nothing changes", async () => {
    const otherKey = await issue(OTHER, tokens.platformAdmin);
    const revoked = await issue();
    await admin("DELETE");
    const before = await count("price_list");
    const rows = [{ external_code: "PL-NO", name: "Nope" }];
    const malformed = `sfa_${"x".repeat(43)}`;
    for (const res of [
      await send(undefined, "price-lists", rows),
      await send("garbage", "price-lists", rows),
      await send(malformed, "price-lists", rows),
      await send(otherKey, "price-lists", rows),
      await send(revoked, "price-lists", rows),
      await send(tokens.projectAdmin, "price-lists", rows),
      await h.app.inject({
        method: "POST",
        url: `${CONNECTOR}/projects/${P}/directories/price-lists`,
        headers: { authorization: `Basic ${revoked}` },
        payload: { rows },
      }),
    ]) {
      expect(res.statusCode).toBe(401);
      expect(res.headers["www-authenticate"]).toBe("Bearer");
      expect(res.json()).toEqual({
        statusCode: 401,
        error: "Unauthorized",
        message: "A valid API key of the project is required",
      });
    }
    expect(await count("price_list")).toBe(before);
    // The key of a project of another client: 401 on this project, nothing written here.
    const foreignKey = await issue(FOREIGN.project, tokens.platformAdmin);
    const foreign = await send(foreignKey, "price-lists", rows);
    expect(foreign.statusCode).toBe(401);
    expect(foreign.json().message).toBe("A valid API key of the project is required");
    expect(await count("price_list")).toBe(before);
    expect((await send(foreignKey, "price-lists", rows, FOREIGN.project)).statusCode).toBe(200);
    // The key of the other project works in its own project only.
    expect((await send(otherKey, "price-lists", rows, OTHER)).statusCode).toBe(200);
    expect(await count("price_list", OTHER)).toBe(1);
    expect(await count("price_list")).toBe(before);
  });
});

describe("batches", () => {
  let key: string;
  beforeAll(async () => {
    key = await issue();
  });

  test("errors of elements: the number of the element from 1 and the field; the rest is loaded", async () => {
    const result = await load(key, "price-lists", [
      { external_code: "PL-E1", name: "First" },
      { external_code: "PL-E2", name: null },
      { external_code: "PL-E3", name: "Third", active: "maybe" },
      { external_code: "PL-E1", name: "Again" },
      { external_code: 42, name: "Number code", active: false },
    ]);
    expect(result).toMatchObject({ created: 2, updated: 0, unchanged: 0, deactivated: 0 });
    expect(result.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, "name", "required"],
      [3, "active", "invalid_active"],
      [4, "external_code", "duplicate_code"],
    ]);
    const stored = await query<{ code: string; active: boolean }>(
      h.db.ownerUrl,
      "SELECT external_code AS code, active FROM price_list WHERE project_id = $1 AND external_code IN ('PL-E1', '42') ORDER BY 1",
      [P],
    );
    expect(stored).toEqual([
      { code: "42", active: false },
      { code: "PL-E1", active: true },
    ]);
  });

  test("an unknown field — 400 with its path; a missing required field — 400; nothing changes", async () => {
    const before = await count("price_list");
    const unknown = await send(key, "price-lists", [
      { external_code: "PL-U1", name: "One" },
      { external_code: "PL-U2", name: "Two", colour: "red" },
    ]);
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().message).toBe("body/rows/1/colour is not a column of price-lists");
    const missing = await send(key, "price-lists", [{ external_code: "PL-U3" }]);
    expect(missing.statusCode).toBe(400);
    expect(missing.json().message).toMatch(/name/);
    for (const rows of [[], [{ external_code: { nested: true } }], "rows"]) {
      const res = await send(key, "price-lists", rows);
      expect(res.statusCode, JSON.stringify(rows)).toBe(400);
      expect(res.json().message).toMatch(/^body\/rows/);
    }
    expect((await send(key, "no-such-directory", [{ a: 1 }])).statusCode).toBe(400);
    expect(await count("price_list")).toBe(before);
  });

  test("a field missing from an element is empty there; missing from all — kept", async () => {
    await load(key, "product-groups", [
      { external_code: "G-1", name: "Drinks", sort_index: 5 },
      { external_code: "G-2", name: "Food", sort_index: 7 },
    ]);
    // `sort_index` only in the first element: the second is cleared; `active` in none — kept.
    const result = await load(key, "product-groups", [
      { external_code: "G-1", name: "Drinks", sort_index: 5 },
      { external_code: "G-2", name: "Food" },
    ]);
    expect(result).toMatchObject({ created: 0, updated: 1, unchanged: 1, errors: [] });
    const groups = await query<{ code: string; sort_index: number | null }>(
      h.db.ownerUrl,
      "SELECT external_code AS code, sort_index FROM product_group WHERE project_id = $1 ORDER BY 1",
      [P],
    );
    expect(groups).toEqual([
      { code: "G-1", sort_index: 5 },
      { code: "G-2", sort_index: null },
    ]);
  });

  test("prices: the same result as a file (O-2), a repeated batch is unchanged", async () => {
    await importFile("price-lists", ["external_code,name", "PL-FILE,By file"]);
    await load(key, "price-lists", [{ external_code: "PL-API", name: "By API" }]);

    const file = await importFile("prices", [
      "price_list_code,product_code,price",
      "PL-FILE,SKU-1,10.5",
      "PL-FILE,SKU-2,3",
      "PL-FILE,SKU-404,1",
      "PL-FILE,SKU-3,abc",
    ]);
    const api = await load(key, "prices", [
      { price_list_code: "PL-API", product_code: "SKU-1", price: 10.5 },
      { price_list_code: "PL-API", product_code: "SKU-2", price: "3" },
      { price_list_code: "PL-API", product_code: "SKU-404", price: 1 },
      { price_list_code: "PL-API", product_code: "SKU-3", price: "abc" },
    ]);
    const codes = (s: Summary) => s.errors.map((e) => [e.column, e.code]);
    expect(api).toMatchObject({ created: 2, updated: 0, unchanged: 0, deactivated: 0 });
    expect({ ...api, errors: codes(api) }).toEqual({ ...file, errors: codes(file) });
    // A file counts the header as row 1, a batch counts its elements from 1.
    expect(file.errors.map((e) => e.row)).toEqual([4, 5]);
    expect(api.errors.map((e) => e.row)).toEqual([3, 4]);
    expect(await pricesOf("PL-API")).toEqual(await pricesOf("PL-FILE"));

    const repeat = await load(key, "prices", [
      { price_list_code: "PL-API", product_code: "SKU-1", price: "10.50" },
      { price_list_code: "PL-API", product_code: "SKU-2", price: 3 },
    ]);
    expect(repeat).toEqual({ created: 0, updated: 0, unchanged: 2, deactivated: 0, errors: [] });

    // Full per price list within one request: what the batch lacks is deactivated.
    const fileFull = await importFile("prices", [
      "price_list_code,product_code,price",
      "PL-FILE,SKU-1,11",
    ]);
    const apiFull = await load(key, "prices", [
      { price_list_code: "PL-API", product_code: "SKU-1", price: 11 },
    ]);
    expect(apiFull).toEqual(fileFull);
    expect(apiFull).toMatchObject({ updated: 1, deactivated: 1 });
    expect(await pricesOf("PL-API")).toEqual([
      ["SKU-1", 11, true],
      ["SKU-2", 3, false],
    ]);
    expect(await pricesOf("PL-API")).toEqual(await pricesOf("PL-FILE"));
  });

  test("the log has the import with its counters, without the key or the rows", async () => {
    const before = h.sink.raw.length;
    await load(key, "warehouses", [{ external_code: "WH-SECRET-NAME", name: "Main" }]);
    const lines = h.sink.lines.slice(before);
    const event = lines.find((l) => l.event === "orders.connector.import");
    expect(event).toMatchObject({ directory: "warehouses", rows: 1, created: 1, errors: 0 });
    expect(typeof event?.api_key_id).toBe("string");
    const text = h.sink.raw.slice(before).join("\n");
    expect(text).not.toContain(key);
    expect(text).not.toContain(key.slice(12));
    expect(text).not.toContain("WH-SECRET-NAME");
  });
});

describe("access log (O-3)", () => {
  test("every accepted request of a key is a row with its status; refused ones are not", async () => {
    const key = await issue();
    const id = (
      await query<{ id: string }>(
        h.db.ownerUrl,
        "SELECT id FROM project_api_key WHERE project_id = $1 AND revoked_at IS NULL",
        [P],
      )
    )[0]?.id;
    await load(key, "counterparties", [{ external_code: "C-1", name: "Buyer" }]);
    expect((await send(key, "counterparties", [{ external_code: "C-2", foo: 1 }])).statusCode).toBe(
      400,
    );
    // Refused by the schema (an empty batch) and as a table without a required column.
    expect((await send(key, "counterparties", [])).statusCode).toBe(400);
    expect((await send(key, "counterparties", [{ external_code: "C-3" }])).statusCode).toBe(400);
    expect((await send(key, "counterparties", [], OTHER)).statusCode).toBe(401);
    // The status is set by the global onResponse of the access log after the response is sent
    // (`accessLog`), so `inject` may resolve before it is written: wait until every row has it.
    const read = () =>
      query<{
        user_id: string | null;
        api_key_prefix: string;
        tenant_id: string;
        project_id: string;
        method: string;
        route: string;
        status: number | null;
      }>(
        h.db.ownerUrl,
        `SELECT user_id, api_key_prefix, tenant_id, project_id, method, route, status
         FROM platform_access_log WHERE api_key_id = $1 ORDER BY at, status`,
        [id],
      );
    await expect.poll(async () => (await read()).filter((r) => r.status !== null).length).toBe(4);
    const rows = await read();
    const row = {
      user_id: null,
      api_key_prefix: key.slice(0, 12),
      tenant_id: IDS.tenant,
      project_id: P,
      method: "POST",
      route: ROUTE,
    };
    expect(rows).toEqual([
      { ...row, status: 200 },
      { ...row, status: 400 },
      { ...row, status: 400 },
      { ...row, status: 400 },
    ]);

    // The page of Platform admin shows the key instead of a person.
    const page = await h.app.inject({
      method: "GET",
      url: `${ADMIN}/access-log`,
      headers: { authorization: `Bearer ${tokens.platformAdmin}` },
    });
    expect(page.statusCode).toBe(200);
    const entry = page
      .json()
      .items.find((e: { api_key: { id: string } | null }) => e.api_key?.id === id);
    expect(entry).toMatchObject({
      user: null,
      api_key: { id, prefix: key.slice(0, 12) },
      project: { id: P },
      route: ROUTE,
    });
  });

  test("last_used_at is written at most once a minute", async () => {
    const key = await issue();
    const lastUsed = async () =>
      (
        await query<{ at: Date | null }>(
          h.db.ownerUrl,
          "SELECT last_used_at AS at FROM project_api_key WHERE project_id = $1 AND revoked_at IS NULL",
          [P],
        )
      )[0]?.at;
    await load(key, "promos", [
      { external_code: "PR-1", name: "Promo", starts_on: "2026-11-01", ends_on: "2026-11-30" },
    ]);
    const first = await lastUsed();
    expect(first?.toISOString()).toBe(h.now().toISOString());
    h.advance(30);
    await load(key, "promos", [
      { external_code: "PR-1", name: "Promo", starts_on: "2026-11-01", ends_on: "2026-11-30" },
    ]);
    expect((await lastUsed())?.toISOString()).toBe(first?.toISOString());
    h.advance(31);
    await load(key, "promos", [
      { external_code: "PR-1", name: "Promo", starts_on: "2026-11-01", ends_on: "2026-11-30" },
    ]);
    expect((await lastUsed())?.toISOString()).toBe(h.now().toISOString());
    expect((await admin("GET")).json().api_key.last_used_at).toBe(h.now().toISOString());
  });
});

test("the limit: 60 requests a minute per key, then 429 with Retry-After", async () => {
  const key = await issue();
  const rows = [{ external_code: "CP-L", name: "Limited" }];
  for (let i = 0; i < 60; i++) {
    expect((await send(key, "counterparties", rows)).statusCode).toBe(200);
  }
  const over = await send(key, "counterparties", rows);
  expect(over.statusCode).toBe(429);
  expect(Number(over.headers["retry-after"])).toBeGreaterThan(0);
  expect(over.json()).toMatchObject({ statusCode: 429, code: "rate_limited" });
  const journal = async () =>
    (
      await query<{ n: number }>(
        h.db.ownerUrl,
        "SELECT count(*)::int AS n FROM platform_access_log WHERE api_key_prefix = $1",
        [key.slice(0, 12)],
      )
    )[0]?.n;
  // The refused request is not in the journal: 60 rows for 60 accepted requests.
  expect(await journal()).toBe(60);
  // Another project's key has its own counter.
  const otherKey = await issue(OTHER, tokens.platformAdmin);
  expect((await send(otherKey, "counterparties", rows, OTHER)).statusCode).toBe(200);
  h.advance(61);
  expect((await send(key, "counterparties", rows)).statusCode).toBe(200);
  expect(await journal()).toBe(61);
});

test("RLS: the keys of another project are invisible even without the checks of the code", async () => {
  await issue();
  const app = createAppDatabase({ connectionString: h.db.appUrl, max: 1 });
  try {
    const seen = await app.withContext({ tenantId: IDS.tenant, projectId: OTHER }, (tx) =>
      tx.execute<{ project_id: string }>(sql`SELECT project_id FROM project_api_key`),
    );
    expect(seen.rows.length).toBeGreaterThan(0);
    expect(seen.rows.every((r) => r.project_id === OTHER)).toBe(true);
    const own = await app.withContext({ tenantId: IDS.tenant, projectId: P }, (tx) =>
      tx.execute<{ project_id: string }>(sql`SELECT project_id FROM project_api_key`),
    );
    expect(own.rows.every((r) => r.project_id === P)).toBe(true);
  } finally {
    await app.close();
  }
});
