// Task 7.3 (ADR-0085, slice 7 S7-5): the journal of Platform admin access to client data over the
// admin API against a migrated Postgres — what is written and when, who reads it, the CSV statement,
// a request that cannot write its row fails, the 24-month cleanup.
import { createAppDatabase, sql } from "@sfa/db";
import type { FastifyRequest } from "fastify";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import type { CurrentUser } from "../auth/index.ts";
import { createRecorder } from "./recorder.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;

interface Row {
  user_id: string;
  tenant_id: string;
  project_id: string | null;
  method: string;
  route: string;
  status: number | null;
  request_id: string;
}

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "" };

async function adminToken(app: Harness["app"], email: string): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

const seed = (db: TestDatabase) => seedVisits(db);

beforeAll(async () => {
  h = await harness(undefined, { seed });
  tokens.platformAdmin = await adminToken(h.app, USERS.platformAdmin.email);
  tokens.projectAdmin = await adminToken(h.app, USERS.projectAdmin.email);
  tokens.observer = await adminToken(h.app, USERS.observer.email);
});

afterAll(async () => {
  await h?.close();
});

const get = (token: string, url: string, headers: Record<string, string> = {}) =>
  h.app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}`, ...headers } });

/** Rows of a request, once its status is set: that happens after the response (onResponse). */
async function rowsOf(requestId: string): Promise<Row[]> {
  for (let attempt = 0; ; attempt++) {
    const rows = await query<Row>(
      h.db.ownerUrl,
      `SELECT user_id, tenant_id, project_id, method, route, status, request_id
         FROM platform_access_log WHERE request_id = $1 ORDER BY project_id NULLS FIRST`,
      [requestId],
    );
    if (attempt === 40 || rows.every((r) => r.status !== null)) return rows;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe("S7-5: writing", () => {
  test("Platform admin opens the visits of a client's project: one row with who, client, project, operation", async () => {
    const res = await get(tokens.platformAdmin, `${API}/projects/${P}/visits`, {
      "x-request-id": "s7-5-visits",
    });
    expect(res.statusCode).toBe(200);
    expect(await rowsOf("s7-5-visits")).toEqual([
      {
        user_id: USERS.platformAdmin.id,
        tenant_id: IDS.tenant,
        project_id: P,
        method: "GET",
        route: `${API}/projects/:projectId/visits`,
        status: 200,
        request_id: "s7-5-visits",
      },
    ]);
  });

  test("the Project admin of the client doing the same leaves no row", async () => {
    const res = await get(tokens.projectAdmin, `${API}/projects/${P}/visits`, {
      "x-request-id": "s7-5-project-admin",
    });
    expect(res.statusCode).toBe(200);
    expect(await rowsOf("s7-5-project-admin")).toEqual([]);
  });

  test("a client-level request has a row without a project", async () => {
    const res = await get(tokens.platformAdmin, `${API}/tenants/${IDS.tenant}/projects`, {
      "x-request-id": "tenant-level",
    });
    expect(res.statusCode).toBe(200);
    expect(await rowsOf("tenant-level")).toEqual([
      expect.objectContaining({ tenant_id: IDS.tenant, project_id: null, status: 200 }),
    ]);
  });

  test("a read-only transaction (reports) is logged and still read-only", async () => {
    const res = await get(tokens.platformAdmin, `${API}/projects/${P}/report-fields`, {
      "x-request-id": "read-only",
    });
    expect(res.statusCode).toBe(200);
    expect(await rowsOf("read-only")).toEqual([
      expect.objectContaining({ project_id: P, route: `${API}/projects/:projectId/report-fields` }),
    ]);
  });

  test("a change is logged with its method; the status of a refused one too", async () => {
    const patch = await h.app.inject({
      method: "PATCH",
      url: `${API}/projects/${P}/settings`,
      headers: { authorization: `Bearer ${tokens.platformAdmin}`, "x-request-id": "patch" },
      payload: { mark_rest_on_shelf: true },
    });
    expect(patch.statusCode).toBe(200);
    expect(await rowsOf("patch")).toEqual([
      expect.objectContaining({ method: "PATCH", project_id: P, status: 200 }),
    ]);
    const missing = await get(
      tokens.platformAdmin,
      `${API}/projects/${P}/visits/0f000000-0000-4000-8000-000000000999`,
      { "x-request-id": "missing" },
    );
    expect(missing.statusCode).toBe(404);
    expect(await rowsOf("missing")).toEqual([expect.objectContaining({ status: 404 })]);
  });

  test("adding an existing member is refused after the row is written (accounts are looked up through sfa_platform)", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${API}/projects/${P}/users`,
      headers: { authorization: `Bearer ${tokens.platformAdmin}`, "x-request-id": "add-member" },
      payload: { email: USERS.observer.email, name: "Observer", role: "observer" },
    });
    expect(res.statusCode).toBe(409);
    expect(await rowsOf("add-member")).toEqual([
      expect.objectContaining({ method: "POST", project_id: P, status: 409 }),
    ]);
  });

  test("the same X-Request-Id on two requests gives two rows: the key is the server's", async () => {
    for (let i = 0; i < 2; i++) {
      await get(tokens.platformAdmin, `${API}/projects/${P}/visits`, { "x-request-id": "same" });
    }
    expect(await rowsOf("same")).toHaveLength(2);
  });

  test("a request that touches no client data (the list of clients) leaves no row", async () => {
    const res = await get(tokens.platformAdmin, `${API}/tenants`, { "x-request-id": "tenants" });
    expect(res.statusCode).toBe(200);
    expect(await rowsOf("tenants")).toEqual([]);
  });
});

describe("reading", () => {
  test("Project admin and observer get 403, without a token 401", async () => {
    for (const token of [tokens.projectAdmin, tokens.observer]) {
      for (const path of ["/access-log", "/access-log/export", "/access-log/admins"]) {
        expect((await get(token, `${API}${path}`)).statusCode).toBe(403);
      }
    }
    expect((await h.app.inject({ method: "GET", url: `${API}/access-log` })).statusCode).toBe(401);
  });

  test("the list shows the newest rows first with names, filters by client, admin and period", async () => {
    await get(tokens.platformAdmin, `${API}/projects/${B.project}/visits`, {
      "x-request-id": "tenant-b",
    });
    // The status lands after the response (onResponse): wait for it before reading the list.
    expect(await rowsOf("tenant-b")).toEqual([expect.objectContaining({ status: 200 })]);
    const all = await get(tokens.platformAdmin, `${API}/access-log`);
    expect(all.statusCode).toBe(200);
    const body = all.json();
    expect(body.next_cursor).toBeNull();
    expect(body.items[0]).toMatchObject({
      user: { id: USERS.platformAdmin.id, name: "platformAdmin", email: USERS.platformAdmin.email },
      tenant: { id: B.tenant },
      project: { id: B.project },
      method: "GET",
      route: `${API}/projects/:projectId/visits`,
      status: 200,
      request_id: "tenant-b",
    });
    const ats = body.items.map((i: { at: string }) => i.at);
    expect([...ats].sort().reverse()).toEqual(ats);

    const ofA = (
      await get(tokens.platformAdmin, `${API}/access-log?tenant_id=${IDS.tenant}`)
    ).json();
    expect(ofA.items.length).toBeGreaterThan(0);
    expect(ofA.items.every((i: { tenant: { id: string } }) => i.tenant.id === IDS.tenant)).toBe(
      true,
    );
    expect(ofA.items.find((i: { project: unknown }) => i.project === null)).toBeDefined();

    const ofOther = await get(
      tokens.platformAdmin,
      `${API}/access-log?user_id=${USERS.projectAdmin.id}`,
    );
    expect(ofOther.json().items).toEqual([]);

    const future = encodeURIComponent("2999-01-01T00:00:00Z");
    expect(
      (await get(tokens.platformAdmin, `${API}/access-log?from=${future}`)).json().items,
    ).toEqual([]);
    expect(
      (await get(tokens.platformAdmin, `${API}/access-log?to=${future}`)).json().items.length,
    ).toBe(body.items.length);
    expect((await get(tokens.platformAdmin, `${API}/access-log?from=yesterday`)).statusCode).toBe(
      400,
    );
  });

  test("pages follow the cursor without gaps or repeats", async () => {
    await query(
      h.db.ownerUrl,
      `INSERT INTO platform_access_log
         (at, request_key, request_id, user_id, tenant_id, project_id, method, route, status)
       SELECT now() - make_interval(days => 300, secs => i), gen_random_uuid(), 'page-' || i, $1, $2,
              $3, 'GET', '/api/admin/v1/projects/:projectId', 200
         FROM generate_series(1, 150) i`,
      [USERS.platformAdmin.id, IDS.tenant, P],
    );
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const url = `${API}/access-log${cursor ? `?after=${cursor}` : ""}`;
      const page: { items: { id: string }[]; next_cursor: string | null } = (
        await get(tokens.platformAdmin, url)
      ).json();
      expect(page.items.length).toBeLessThanOrEqual(100);
      seen.push(...page.items.map((i) => i.id));
      cursor = page.next_cursor;
      pages++;
    } while (cursor);
    const [{ n } = { n: 0 }] = await query<{ n: number }>(
      h.db.ownerUrl,
      "SELECT count(*)::int AS n FROM platform_access_log",
    );
    expect(pages).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(n);
  });

  test("the CSV statement has the rows of the filter, with names", async () => {
    const res = await get(tokens.platformAdmin, `${API}/access-log/export?tenant_id=${B.tenant}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="access-log.csv"');
    const lines = res.body
      .replace(/^\uFEFF/, "")
      .trimEnd()
      .split("\r\n");
    expect(lines[0]).toBe(
      "Time (UTC),Platform admin,Email,Client,Project,Method,Route,Status,Request ID",
    );
    expect(lines.slice(1)).toEqual([
      expect.stringMatching(
        new RegExp(
          `^\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d,platformAdmin,${USERS.platformAdmin.email},[^,]+,[^,]+,GET,${API}/projects/:projectId/visits,200,tenant-b$`,
        ),
      ),
    ]);
  });

  test("the admins of the filter are the Platform admins", async () => {
    const res = await get(tokens.platformAdmin, `${API}/access-log/admins`);
    expect(res.json()).toEqual([
      { id: USERS.platformAdmin.id, name: "platformAdmin", email: USERS.platformAdmin.email },
    ]);
  });
});

describe("the journal cannot be skipped", () => {
  let broken: Harness;
  let token = "";

  beforeAll(async () => {
    broken = await harness(undefined, {
      seed: async (db) => {
        await seedVisits(db);
        // The append fails as an insert into the journal would fail on a real fault.
        await query(db.ownerUrl, "REVOKE INSERT ON platform_access_log FROM sfa_app");
      },
    });
    token = await adminToken(broken.app, USERS.platformAdmin.email);
  });
  afterAll(() => broken?.close());

  const flag = async () =>
    (
      await query<{ flag: boolean }>(
        broken.db.ownerUrl,
        "SELECT mark_rest_on_shelf AS flag FROM project WHERE id = $1",
        [P],
      )
    )[0]?.flag;

  test("a Platform admin request whose row cannot be written fails and changes nothing", async () => {
    const before = await flag();
    const res = await broken.app.inject({
      method: "PATCH",
      url: `${API}/projects/${P}/settings`,
      headers: { authorization: `Bearer ${token}` },
      payload: { mark_rest_on_shelf: !before },
    });
    expect(res.statusCode).toBe(500);
    expect(await flag()).toBe(before);
    const read = await broken.app.inject({
      method: "GET",
      url: `${API}/projects/${P}/visits`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(read.statusCode).toBe(500);
    expect(read.json().items).toBeUndefined();
  });

  test("a new user is not created when the row cannot be written", async () => {
    const res = await broken.app.inject({
      method: "POST",
      url: `${API}/projects/${P}/users`,
      headers: { authorization: `Bearer ${token}` },
      payload: { email: "new.person@example.test", name: "New Person", role: "observer" },
    });
    expect(res.statusCode).toBe(500);
    const [row] = await query<{ n: number }>(
      broken.db.ownerUrl,
      `SELECT count(*)::int AS n FROM "user" WHERE email = 'new.person@example.test'`,
    );
    expect(row?.n).toBe(0);
  });

  test("other users do not need the journal", async () => {
    const pa = await adminToken(broken.app, USERS.projectAdmin.email);
    const res = await broken.app.inject({
      method: "GET",
      url: `${API}/projects/${P}/visits`,
      headers: { authorization: `Bearer ${pa}` },
    });
    expect(res.statusCode).toBe(200);
  });
});

test("the cleanup deletes rows older than 24 months only", async () => {
  await query(
    h.db.ownerUrl,
    `INSERT INTO platform_access_log
       (at, request_key, request_id, user_id, tenant_id, project_id, method, route, status)
     VALUES (now() - interval '25 months', gen_random_uuid(), 'old', $1, $2, $3, 'GET', '/x', 200),
            (now() - interval '23 months', gen_random_uuid(), 'young', $1, $2, $3, 'GET', '/x', 200)`,
    [USERS.platformAdmin.id, IDS.tenant, P],
  );
  expect(await h.accessLog.deleteExpired()).toBe(1);
  expect(await rowsOf("old")).toEqual([]);
  expect(await rowsOf("young")).toHaveLength(1);
});

test("a read-only transaction stays read-only after its row; one row for two contexts of a request", async () => {
  const appDb = createAppDatabase(h.db.appUrl);
  const admin = { id: USERS.platformAdmin.id, isPlatformAdmin: true } as CurrentUser;
  const recorder = createRecorder(appDb, () => admin);
  const request = {
    id: "recorder-direct",
    method: "GET",
    routeOptions: { url: `${API}/probe` },
  } as unknown as FastifyRequest;
  try {
    const ctx = { tenantId: IDS.tenant, projectId: P, userId: admin.id };
    const outcome = await new Promise<unknown>((resolve) =>
      recorder.bind(request, {} as never, () => {
        const readOnly = recorder.db.withContext(
          ctx,
          (tx) => tx.execute(sql`UPDATE project SET name = name WHERE id = ${P}`),
          { accessMode: "read only" },
        );
        readOnly.then(resolve, resolve);
      }),
    );
    expect(
      (outcome as { cause?: { code?: string } }).cause?.code ?? (outcome as { code?: string }).code,
    ).toBe("25006");
    await new Promise<void>((resolve, reject) =>
      recorder.bind(request, {} as never, () => {
        (async () => {
          await recorder.db.withContext(ctx, async () => {});
          await recorder.db.withContext(ctx, async () => {});
          await recorder.db.withContext({ tenantId: IDS.tenant, userId: admin.id }, async () => {});
        })().then(resolve, reject);
      }),
    );
    // The read-only attempt was rolled back with its row; the second request has two rows.
    const rows = await query<{ project_id: string | null }>(
      h.db.ownerUrl,
      `SELECT project_id FROM platform_access_log WHERE request_id = 'recorder-direct'
        ORDER BY project_id NULLS FIRST`,
    );
    expect(rows).toEqual([{ project_id: null }, { project_id: P }]);
  } finally {
    await appDb.close();
  }
});
