// S1-S1…S1-S3, S1-4, S1-11 (task 1.6, ADR-0019): mobile pull and config download against
// Postgres in a container; RLS as the second line; change_seq in commit order under concurrent
// writers (ADR-0019 п. 1).
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { syncOutlets } from "../catalog/index.ts";
import { CatalogRepository } from "../catalog/repository.ts";
import { configDocuments } from "../config/index.ts";
import { encodeCursor } from "./cursor.ts";
import { OUTLETS_STREAM_VERSION, PAGE_SIZE } from "./service.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const OUTLETS = 1200;
/** Settings of a new project in every pull (ADR-0031 п. 8, ADR-0041 п. 4). */
const DEFAULT_SETTINGS = {
  mark_rest_on_shelf: false,
  edit_window_hours: 0,
  sync_reminder_time: "19:00",
  price_hint: false,
  messenger_enabled: false,
  location_log_enabled: false,
  timezone: "Europe/Warsaw",
  orders: {
    enabled: false,
    allow_price_list_edit: false,
    allow_warehouse_edit: true,
    discount_edit: false,
    delivery_type_enabled: false,
    promo_enabled: false,
    vat_rate: null,
  },
  cancel_reasons: [
    { key: "no_access", name: "No access", active: true },
    { key: "outlet_closed", name: "Outlet closed", active: true },
    { key: "started_by_mistake", name: "Started by mistake", active: true },
  ],
};
/** Published only in project B: project A has no version 3. */
const B_ONLY_VERSION = 3;

async function seed(db: TestDatabase) {
  await seedVisits(db);
  // 1200 outlets of project A assigned to the field worker (S1-S1); every third one has an attribute.
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (tenant_id, project_id, external_code, name, city, latitude, longitude,
                         timezone, attributes)
     SELECT $1, $2, 'S-' || lpad(n::text, 4, '0'), 'Shop ' || n, 'Warsaw', 52.2, 21.0,
            'Europe/Warsaw', CASE WHEN n % 3 = 0 THEN '{"format":"mini"}'::jsonb ELSE '{}' END
       FROM generate_series(1, $3::int) AS n`,
    [IDS.tenant, P, OUTLETS],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id)
     SELECT tenant_id, project_id, $2, id FROM outlet WHERE project_id = $1 AND external_code LIKE 'S-%'`,
    [P, USERS.fieldWorker.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
    [B.tenant, B.project, B.worker.id, OUTLET.b],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 2, '{}', $3), ($1, $2, $4, '{}', $3)`,
    [B.tenant, B.project, USERS.projectAdmin.id, B_ONLY_VERSION],
  );
}

let h: Harness;
const tokens = { worker: "", supervisor: "", workerB: "", admin: "" };

beforeAll(async () => {
  h = await harness(undefined, { seed });
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  tokens.supervisor = await mobileToken(h, USERS.supervisor.email);
  tokens.workerB = await mobileToken(h, B.worker.email);
  const login = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email: USERS.projectAdmin.email, password: PASSWORD },
  });
  tokens.admin = login.json().access_token;
});

afterAll(async () => {
  await h?.close();
});

interface OutletRecord {
  id: string;
  external_code: string;
  name: string;
  active: boolean;
  attributes: Record<string, string>;
  [key: string]: unknown;
}

interface StreamPage {
  records: OutletRecord[];
  next_cursor: string | null;
  has_more: boolean;
  scope_changed: boolean;
}

function pull(
  token: string,
  body: unknown,
  o: { project?: string; headers?: Record<string, string> } = {},
) {
  return h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${o.project ?? P}/sync/pull`,
    headers: { authorization: `Bearer ${token}`, ...o.headers },
    payload: body as object,
  });
}

async function outletsPage(token: string, cursor: string | null, project = P): Promise<StreamPage> {
  const res = await pull(token, { streams: { outlets: { cursor } } }, { project });
  expect(res.statusCode).toBe(200);
  return res.json().streams.outlets;
}

/** Pulls `outlets` until `has_more` is false; the pages and the final cursor. */
async function pullAll(token: string, cursor: string | null = null, project = P) {
  const pages: StreamPage[] = [];
  let next = cursor;
  for (;;) {
    const page = await outletsPage(token, next, project);
    pages.push(page);
    if (page.scope_changed) return { pages, cursor: null, records: [] };
    next = page.next_cursor;
    if (!page.has_more) break;
  }
  return { pages, cursor: next, records: pages.flatMap((p) => p.records) };
}

const admin = (url: string, payload: object) =>
  h.app.inject({
    method: "POST",
    url: `${ADMIN}${url}`,
    headers: { authorization: `Bearer ${tokens.admin}` },
    payload,
  });

async function outletIdByCode(code: string): Promise<string> {
  const [row] = await query<{ id: string }>(
    h.db.ownerUrl,
    "SELECT id FROM outlet WHERE project_id = $1 AND external_code = $2",
    [P, code],
  );
  if (!row) throw new Error(`no outlet ${code}`);
  return row.id;
}

/** Resolves true if `p` settles within `ms`. */
const settles = (p: Promise<unknown>, ms = 400) =>
  Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);

function gate() {
  let open = () => {};
  const opened = new Promise<void>((r) => {
    open = r;
  });
  return { open, opened };
}

describe("S1-S1: paged pull", () => {
  let all: Awaited<ReturnType<typeof pullAll>>;

  test("1200 assigned outlets come in three pages of at most 500", async () => {
    all = await pullAll(tokens.worker);
    expect(all.pages.map((p) => p.records.length)).toEqual([PAGE_SIZE, PAGE_SIZE, 200]);
    expect(all.pages.map((p) => p.has_more)).toEqual([true, true, false]);
    expect(all.pages.every((p) => !p.scope_changed && typeof p.next_cursor === "string")).toBe(
      true,
    );
    expect(new Set(all.records.map((r) => r.id)).size).toBe(OUTLETS);
    // Only the S-… outlets are assigned; O-1 of the visits fixture is not.
    expect(all.records.every((r) => r.external_code.startsWith("S-"))).toBe(true);
    const third = all.records.find((r) => r.external_code === "S-0003");
    expect(third).toEqual({
      id: expect.any(String),
      external_code: "S-0003",
      name: "Shop 3",
      public_name: null,
      address: null,
      city: "Warsaw",
      region: null,
      chain: null,
      channel: null,
      latitude: 52.2,
      longitude: 21,
      geofence_radius_m: null,
      timezone: "Europe/Warsaw",
      attributes: { format: "mini" },
      active: true,
      own: true,
    });
  });

  test("the same cursor gives the same records again", async () => {
    const cursor = all.pages[0]?.next_cursor ?? null;
    const again = await outletsPage(tokens.worker, cursor);
    expect(again).toEqual(all.pages[1]);
  });

  test("nothing changed: the last cursor gives an empty page and keeps working", async () => {
    const page = await outletsPage(tokens.worker, all.cursor);
    expect(page).toEqual({
      records: [],
      next_cursor: all.cursor,
      has_more: false,
      scope_changed: false,
    });
  });

  test("a deactivated outlet comes again with active = false", async () => {
    const id = await outletIdByCode("S-0007");
    await query(h.db.ownerUrl, "UPDATE outlet SET active = false WHERE id = $1", [id]);
    const page = await outletsPage(tokens.worker, all.cursor);
    expect(page.records.map((r) => [r.id, r.active])).toEqual([[id, false]]);
    expect(page.has_more).toBe(false);
    expect(page.scope_changed).toBe(false);
    all.cursor = page.next_cursor;
  });
});

describe("S1-S2: assignments change the scope", () => {
  let cursor: string | null;

  beforeAll(async () => {
    cursor = (await pullAll(tokens.worker)).cursor;
  });

  test("a new assignment: the old cursor gives scope_changed; from the beginning it comes", async () => {
    const res = await admin(`/projects/${P}/assignments`, {
      user_id: USERS.fieldWorker.id,
      outlet_ids: [OUTLET.a],
    });
    expect(res.statusCode).toBe(200);
    expect(await outletsPage(tokens.worker, cursor)).toEqual({
      records: [],
      next_cursor: null,
      has_more: false,
      scope_changed: true,
    });
    const again = await pullAll(tokens.worker);
    expect(again.records).toHaveLength(OUTLETS + 1);
    expect(new Set(again.records.map((r) => r.id)).size).toBe(OUTLETS + 1);
    expect(again.records.some((r) => r.id === OUTLET.a)).toBe(true);
    cursor = again.cursor;
  });

  test("a removed assignment: scope_changed, and the full download no longer has it", async () => {
    const removed = await outletIdByCode("S-0100");
    const res = await admin(`/projects/${P}/assignments/remove`, { outlet_ids: [removed] });
    expect(res.statusCode).toBe(200);
    expect((await outletsPage(tokens.worker, cursor)).scope_changed).toBe(true);
    const again = await pullAll(tokens.worker);
    expect(again.records).toHaveLength(OUTLETS);
    expect(again.records.some((r) => r.id === removed)).toBe(false);
    // The fresh cursor fits the new scope.
    expect((await outletsPage(tokens.worker, again.cursor)).scope_changed).toBe(false);
  });

  test("a cursor that does not decode, or of another format version: scope_changed, not 400", async () => {
    const { cursor: fresh } = await pullAll(tokens.worker);
    const decoded = JSON.parse(Buffer.from(fresh ?? "", "base64url").toString("utf8"));
    for (const bad of [
      "garbage!",
      "",
      "x".repeat(300),
      Buffer.from("not json").toString("base64url"),
      Buffer.from('{"v":1}').toString("base64url"),
      encodeCursor({ ...decoded, v: OUTLETS_STREAM_VERSION + 1 }),
      encodeCursor({ ...decoded, scope: decoded.scope + 1 }),
    ]) {
      const page = await outletsPage(tokens.worker, bad);
      expect(page.scope_changed, bad).toBe(true);
      expect(page.next_cursor).toBeNull();
    }
  });

  test("another worker's cursor: scope_changed", async () => {
    const { cursor: ofB } = await pullAll(tokens.workerB, null, B.project);
    const res = await pull(tokens.worker, { streams: { outlets: { cursor: ofB } } });
    expect(res.json().streams.outlets.scope_changed).toBe(true);
  });
});

describe("request and response shape", () => {
  test("only the requested streams; empty streams — only config_version", async () => {
    const res = await pull(tokens.worker, { streams: {} });
    expect(res.statusCode).toBe(200);
    const empty = { config_version: null, settings: DEFAULT_SETTINGS, streams: {} };
    expect(res.json()).toEqual(empty);
    const missing = await pull(tokens.worker, { streams: { outlets: null } });
    expect(missing.json()).toEqual(empty);
  });

  test("config_version is the current published version of the project", async () => {
    await query(
      h.db.ownerUrl,
      `UPDATE project SET current_config_version_id =
         (SELECT id FROM config_version WHERE project_id = $1 AND version = 1) WHERE id = $1`,
      [P],
    );
    expect((await pull(tokens.worker, { streams: {} })).json().config_version).toBe(1);
  });

  test("an unknown stream or a body off the contract is 400", async () => {
    for (const body of [
      { streams: { team_status: { cursor: null } } },
      { streams: { outlets: { cursor: null }, visits: {} } },
      {},
      { streams: { outlets: { cursor: 5 } } },
    ]) {
      const res = await pull(tokens.worker, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
  });

  test("a supervisor gets an empty stream in slice 1 (ADR-0019 п. 9)", async () => {
    const page = await outletsPage(tokens.supervisor, null);
    expect(page.records).toEqual([]);
    expect(page.has_more).toBe(false);
    expect(page.scope_changed).toBe(false);
    expect(typeof page.next_cursor).toBe("string");
    expect((await outletsPage(tokens.supervisor, page.next_cursor)).scope_changed).toBe(false);
  });
});

describe("access", () => {
  test("another project is 403; an admin token or none is 401", async () => {
    const other = await pull(tokens.worker, { streams: {} }, { project: B.project });
    expect(other.statusCode).toBe(403);
    expect(other.json().message).toBe("No access to this project");
    expect(
      (await pull(tokens.worker, { streams: {} }, { project: IDS.otherProject })).statusCode,
    ).toBe(403);
    expect((await pull(tokens.admin, { streams: {} })).statusCode).toBe(401);
    const none = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${P}/sync/pull`,
      payload: { streams: {} },
    });
    expect(none.statusCode).toBe(401);
  });

  test("tenant B sees only its own outlet", async () => {
    const { records } = await pullAll(tokens.workerB, null, B.project);
    expect(records.map((r) => r.id)).toEqual([OUTLET.b]);
  });

  test("RLS alone hides other projects' outlets, assignments and versions (S1-11)", async () => {
    const bScope = { userIds: [B.worker.id], planOutletIds: [OUTLET.b] };
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      // The context of project A with the id of B's worker: as if the check in code had a bug.
      const asA = { tenantId: IDS.tenant, projectId: P, userId: B.worker.id };
      await appDb.withContext(asA, async (tx) => {
        expect(await syncOutlets.page(tx, bScope, bScope, 0, 10)).toEqual([]);
        expect(await syncOutlets.scope(tx, bScope)).toEqual({
          assignments: 0,
          planned: [OUTLET.b],
        });
        expect(await syncOutlets.inactive(tx, [OUTLET.b])).toEqual([]);
        expect(await configDocuments.findVersion(tx, P, B_ONLY_VERSION)).toBeUndefined();
      });
      // Project B's id under tenant A's context: nothing at all.
      const mixed = { tenantId: IDS.tenant, projectId: B.project, userId: B.worker.id };
      await appDb.withContext(mixed, async (tx) => {
        expect(await syncOutlets.page(tx, bScope, bScope, 0, 10)).toEqual([]);
        expect(await configDocuments.findVersion(tx, B.project, 2)).toBeUndefined();
      });
    } finally {
      await appDb.close();
    }
  });
});

describe("X-Device-Time is optional in pull (ADR-0019 п. 11)", () => {
  test("a valid value logs only the skew and the user id; a wrong one is logged without it", async () => {
    const before = h.sink.raw.length;
    const ok = await pull(
      tokens.worker,
      { streams: {} },
      { headers: { "x-device-time": "2026-10-15T10:00:05+02:00" } },
    );
    expect(ok.statusCode).toBe(200);
    const wrong = await pull(
      tokens.worker,
      { streams: {} },
      { headers: { "x-device-time": "yesterday-ish 4242" } },
    );
    expect(wrong.statusCode).toBe(200);
    const lines = h.sink.lines.slice(before);
    const skew = lines.find((l) => l.msg === "sync.device_time");
    expect(skew).toMatchObject({ user_id: USERS.fieldWorker.id, clock_skew_ms: 5000 });
    expect(lines.find((l) => l.msg === "sync.device_time_invalid")).toMatchObject({
      user_id: USERS.fieldWorker.id,
    });
    const text = h.sink.raw.slice(before).join("\n");
    expect(text).not.toContain("yesterday-ish");
    expect(text).not.toContain("10:00:05");
    expect(text).not.toContain(USERS.fieldWorker.email);
  });
});

describe("S1-S3: config by ETag", () => {
  const config = (version: number | string, headers: Record<string, string> = {}, project = P) =>
    h.app.inject({
      method: "GET",
      url: `${MOBILE}/projects/${project}/config/${version}`,
      headers: { authorization: `Bearer ${tokens.worker}`, ...headers },
    });

  test("a published version comes with a strong ETag and immutable caching", async () => {
    const [row] = await query<{ id: string; document: unknown }>(
      h.db.ownerUrl,
      "SELECT id, document FROM config_version WHERE project_id = $1 AND version = 1",
      [P],
    );
    const res = await config(1);
    expect(res.statusCode).toBe(200);
    expect(res.headers.etag).toBe(`"${row?.id}"`);
    expect(res.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    expect(res.json()).toEqual(row?.document);
  });

  test("If-None-Match with the ETag, in a list, weak, or * — 304 without a body", async () => {
    const etag = (await config(1)).headers.etag as string;
    for (const header of [etag, `"other", ${etag}`, `W/${etag}`, "*"]) {
      const res = await config(1, { "if-none-match": header });
      expect(res.statusCode, header).toBe(304);
      expect(res.body).toBe("");
      expect(res.headers.etag).toBe(etag);
    }
    expect((await config(1, { "if-none-match": '"something-else"' })).statusCode).toBe(200);
  });

  test("an unknown version, or one of another project, is 404 — also with *", async () => {
    for (const version of [99, B_ONLY_VERSION]) {
      expect((await config(version)).statusCode).toBe(404);
      expect((await config(version, { "if-none-match": "*" })).statusCode).toBe(404);
    }
    expect((await config(0)).statusCode).toBe(400);
    expect((await config("one")).statusCode).toBe(400);
  });

  test("another project is 403, an admin token 401; X-Device-Time is optional", async () => {
    expect((await config(2, {}, B.project)).statusCode).toBe(403);
    const asAdmin = await h.app.inject({
      method: "GET",
      url: `${MOBILE}/projects/${P}/config/1`,
      headers: { authorization: `Bearer ${tokens.admin}` },
    });
    expect(asAdmin.statusCode).toBe(401);
    expect((await config(1, { "x-device-time": "not a time" })).statusCode).toBe(200);
  });
});

describe("ADR-0019 п. 1: concurrent writers never make a pull skip rows", () => {
  const ctx = { tenantId: IDS.tenant, projectId: P, userId: USERS.projectAdmin.id };

  /** An import transaction of the catalog that renames `code` and waits for `release`. */
  function heldImport(code: string, name: string, release: Promise<void>) {
    const appDb = createAppDatabase(h.db.appUrl);
    const started = gate();
    const done = new CatalogRepository(appDb)
      .transaction(ctx, async (tx) => {
        await tx.lockProject();
        const [stored] = (await tx.outletsByCode([code])).values();
        if (!stored) throw new Error(`no outlet ${code}`);
        const { id, externalCode: _code, ...values } = stored;
        await tx.updateOutlet(id, { ...values, name });
        started.open();
        await release;
      })
      .finally(() => appDb.close());
    return { started: started.opened, done };
  }

  const seqOf = async (table: "outlet" | "assignment", where: string, params: unknown[]) =>
    Number(
      (
        await query<{ s: string }>(
          h.db.ownerUrl,
          `SELECT change_seq AS s FROM ${table} WHERE ${where}`,
          params,
        )
      )[0]?.s,
    );

  test("import and another import: a pull between them misses nothing", async () => {
    const { cursor } = await pullAll(tokens.worker);
    const release = gate();
    const first = heldImport("S-0010", "Renamed by the first import", release.opened);
    await first.started;
    // A second import through the API: waits for the first one's commit.
    const csv = Buffer.from("external_code,name\nS-0011,Renamed by the second import\n");
    const second = admin(`/projects/${P}/outlets/import`, {
      format: "csv",
      content_base64: csv.toString("base64"),
    });
    expect(await settles(second)).toBe(false);
    // A pull now sees neither import.
    const between = await outletsPage(tokens.worker, cursor);
    expect(between.records).toEqual([]);
    release.open();
    await first.done;
    expect((await second).statusCode).toBe(200);
    const after = await pullAll(tokens.worker, between.next_cursor);
    expect(after.records.map((r) => [r.external_code, r.name])).toEqual([
      ["S-0010", "Renamed by the first import"],
      ["S-0011", "Renamed by the second import"],
    ]);
  });

  // The assignment cannot start before the import commits (ADR-0019 п. 1), so there is no moment
  // "between the two commits" to pull at: the test proves the order instead.
  test("import and assignment: the assignment waits and takes a greater change_seq", async () => {
    const release = gate();
    const held = heldImport("S-0012", "Renamed while assigning", release.opened);
    await held.started;
    const assigned = admin(`/projects/${P}/assignments`, {
      user_id: USERS.fieldWorker.id,
      outlet_ids: [await outletIdByCode("S-0100")],
    });
    expect(await settles(assigned)).toBe(false);
    const { cursor } = await pullAll(tokens.worker);
    release.open();
    await held.done;
    expect((await assigned).statusCode).toBe(200);
    const outletSeq = await seqOf("outlet", "project_id = $1 AND external_code = 'S-0012'", [P]);
    const assignmentSeq = await seqOf(
      "assignment",
      "outlet_id = (SELECT id FROM outlet WHERE project_id = $1 AND external_code = 'S-0100')",
      [P],
    );
    expect(assignmentSeq).toBeGreaterThan(outletSeq);
    // The cursor of the pull between them: the scope changed, the full download has both.
    expect((await outletsPage(tokens.worker, cursor)).scope_changed).toBe(true);
    const all = await pullAll(tokens.worker);
    // OUTLET.a was assigned in S1-S2; S-0100, removed there, is assigned again here.
    expect(all.records).toHaveLength(OUTLETS + 1);
    expect(all.records.find((r) => r.external_code === "S-0012")?.name).toBe(
      "Renamed while assigning",
    );
    expect(all.records.some((r) => r.external_code === "S-0100")).toBe(true);
  });

  test("a writer of another project does not wait", async () => {
    const release = gate();
    const held = heldImport("S-0013", "Held", release.opened);
    await held.started;
    const other = await query(
      h.db.ownerUrl,
      "UPDATE outlet SET name = 'B renamed' WHERE id = $1 RETURNING id",
      [OUTLET.b],
    );
    expect(other).toHaveLength(1);
    release.open();
    await held.done;
  });
});
