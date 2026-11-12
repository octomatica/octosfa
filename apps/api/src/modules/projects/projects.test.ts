// S0-P1…S0-P5 and S0-2: tenants and projects over the admin API against a migrated Postgres
// (Testcontainers): access rules in code, RLS under sfa_app, the platform part under sfa_platform.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import type { ProjectAccess } from "./index.ts";

const API = SURFACES.admin.prefix;

/** S0-P2: P1 = IDS.project and P2 = RETAIL with the Project admin, P3 = IDS.otherProject without. */
const RETAIL = "0a000000-0000-4000-8000-000000000022";
/** Tenant B with its project and a Project admin of its own. */
const B = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  admin: { id: "0c000000-0000-4000-8000-0000000000b1", email: "pa-b@example.test" },
};

async function seedMore(db: TestDatabase): Promise<void> {
  await query(
    db.ownerUrl,
    `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, 'Demo Retail', 'Europe/Kyiv')`,
    [RETAIL, IDS.tenant],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'project_admin')`,
    [IDS.tenant, RETAIL, USERS.projectAdmin.id],
  );
  await query(db.ownerUrl, "INSERT INTO tenant (id, name) VALUES ($1, 'Other Client')", [B.tenant]);
  await query(
    db.ownerUrl,
    `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, 'B Merch', 'Europe/Berlin')`,
    [B.project, B.tenant],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO "user" (id, email, name, password_hash)
     SELECT $1, $2, 'B admin', password_hash FROM "user" WHERE id = $3`,
    [B.admin.id, B.admin.email, USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'project_admin')`,
    [B.tenant, B.project, B.admin.id],
  );
}

async function token(h: Harness, email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

function call(
  h: Harness,
  accessToken: string,
  method: "GET" | "POST",
  url: string,
  payload?: object,
) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${accessToken}` },
    ...(payload ? { payload } : {}),
  });
}

let h: Harness;
const tokens: Record<
  "platformAdmin" | "projectAdmin" | "observer" | "supervisor" | "adminB",
  string
> = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "", adminB: "" };

beforeAll(async () => {
  h = await harness(undefined, { seed: seedMore });
  tokens.platformAdmin = await token(h, USERS.platformAdmin.email);
  tokens.projectAdmin = await token(h, USERS.projectAdmin.email);
  tokens.observer = await token(h, USERS.observer.email);
  tokens.supervisor = await token(h, USERS.supervisor.email);
  tokens.adminB = await token(h, B.admin.email);
});
afterAll(() => h.close());

const ids = (body: { id: string }[]) => body.map((p) => p.id);

describe("S0-P1: Platform admin creates a client and a project", () => {
  test("both appear in the lists, with the defaults of ADR-0003", async () => {
    const created = await call(h, tokens.platformAdmin, "POST", "/tenants", { name: "  Acme  " });
    expect(created.statusCode).toBe(201);
    const tenant = created.json();
    expect(tenant).toEqual({
      id: expect.any(String),
      name: "Acme",
      status: "active",
      created_at: expect.any(String),
    });

    const tenants = await call(h, tokens.platformAdmin, "GET", "/tenants");
    expect(tenants.statusCode).toBe(200);
    expect(tenants.json().map((t: { name: string }) => t.name)).toEqual([
      "Acme",
      "Demo",
      "Other Client",
    ]);

    const project = await call(h, tokens.platformAdmin, "POST", `/tenants/${tenant.id}/projects`, {
      name: "Acme Merch",
      timezone: "Europe/Warsaw",
    });
    expect(project.statusCode).toBe(201);
    expect(project.json()).toEqual({
      id: expect.any(String),
      tenant_id: tenant.id,
      name: "Acme Merch",
      status: "draft",
      timezone: "Europe/Warsaw",
      language: "en",
      photo_retention_months: 12,
      hide_staff_names: false,
      location_log_enabled: false,
      orders_enabled: false,
      created_at: expect.any(String),
    });

    const list = await call(h, tokens.platformAdmin, "GET", `/tenants/${tenant.id}/projects`);
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([project.json()]);
    const one = await call(h, tokens.platformAdmin, "GET", `/projects/${project.json().id}`);
    expect(one.json()).toEqual(project.json());
  });

  test("Platform admin sees every project of any client", async () => {
    const a = await call(h, tokens.platformAdmin, "GET", `/tenants/${IDS.tenant}/projects`);
    expect(a.json().map((p: { name: string }) => p.name)).toEqual([
      "Demo Audit",
      "Demo Merch",
      "Demo Retail",
    ]);
    const b = await call(h, tokens.platformAdmin, "GET", `/projects/${B.project}`);
    expect(b.statusCode).toBe(200);
    expect(b.json().tenant_id).toBe(B.tenant);
  });

  test("unknown client or project: 404 for Platform admin too", async () => {
    const missing = "0f000000-0000-4000-8000-000000000000";
    expect((await call(h, tokens.platformAdmin, "GET", `/projects/${missing}`)).statusCode).toBe(
      404,
    );
    expect(
      (await call(h, tokens.platformAdmin, "GET", `/tenants/${missing}/projects`)).statusCode,
    ).toBe(404);
    const create = await call(h, tokens.platformAdmin, "POST", `/tenants/${missing}/projects`, {
      name: "Nowhere",
      timezone: "Europe/Warsaw",
    });
    expect(create.statusCode).toBe(404);
  });
});

describe("0.10: only Platform admin manages clients (Project admin creating a client: 403)", () => {
  test.each(["projectAdmin", "observer", "supervisor"] as const)("%s gets 403", async (who) => {
    const create = await call(h, tokens[who], "POST", "/tenants", { name: `By ${who}` });
    expect(create.statusCode).toBe(403);
    expect((await call(h, tokens[who], "GET", "/tenants")).statusCode).toBe(403);
    const project = await call(h, tokens[who], "POST", `/tenants/${IDS.tenant}/projects`, {
      name: `By ${who}`,
      timezone: "Europe/Warsaw",
    });
    expect(project.statusCode).toBe(403);
    const names = await query(h.db.ownerUrl, "SELECT 1 FROM tenant WHERE name = $1", [`By ${who}`]);
    expect(names).toHaveLength(0);
  });

  test("no token: 401", async () => {
    for (const url of ["/tenants", `/tenants/${IDS.tenant}/projects`, `/projects/${IDS.project}`]) {
      expect((await h.app.inject({ method: "GET", url: `${API}${url}` })).statusCode).toBe(401);
    }
  });

  test("a mobile token is not accepted by the admin API", async () => {
    const login = await h.app.inject({
      method: "POST",
      url: `${SURFACES.mobile.prefix}/auth/login`,
      payload: { email: USERS.fieldWorker.email, password: PASSWORD, device: DEVICE },
    });
    const res = await call(h, login.json().access_token, "GET", `/projects/${IDS.project}`);
    expect(res.statusCode).toBe(401);
  });
});

describe("S0-P2: Project admin sees only own projects", () => {
  test("the list holds P1 and P2, not P3", async () => {
    const res = await call(h, tokens.projectAdmin, "GET", `/tenants/${IDS.tenant}/projects`);
    expect(res.statusCode).toBe(200);
    expect(ids(res.json()).sort()).toEqual([IDS.project, RETAIL].sort());
  });

  test("P3 by id: 404; own project by id: 200", async () => {
    expect(
      (await call(h, tokens.projectAdmin, "GET", `/projects/${IDS.otherProject}`)).statusCode,
    ).toBe(404);
    const own = await call(h, tokens.projectAdmin, "GET", `/projects/${RETAIL}`);
    expect(own.statusCode).toBe(200);
    expect(own.json().name).toBe("Demo Retail");
  });

  test.each(["observer", "supervisor"] as const)(
    "%s sees only the project of its membership",
    async (who) => {
      const res = await call(h, tokens[who], "GET", `/tenants/${IDS.tenant}/projects`);
      expect(ids(res.json())).toEqual([IDS.project]);
      expect((await call(h, tokens[who], "GET", `/projects/${RETAIL}`)).statusCode).toBe(404);
    },
  );
});

describe("S0-2 / S0-P3: a user of client A and client B's data", () => {
  test("project of B by id and the project list of B: 404", async () => {
    const res = await call(h, tokens.projectAdmin, "GET", `/projects/${B.project}`);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ statusCode: 404, error: "Not Found", message: "Not found" });
    const list = await call(h, tokens.projectAdmin, "GET", `/tenants/${B.tenant}/projects`);
    expect(list.statusCode).toBe(404);
    // And the other way round.
    expect((await call(h, tokens.adminB, "GET", `/projects/${IDS.project}`)).statusCode).toBe(404);
  });

  test("direct SQL under the user's session (sfa_app, context of A) returns no rows of B", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const rows = await appDb.withContext(
        { tenantId: IDS.tenant, userId: USERS.projectAdmin.id },
        async (tx) =>
          (
            await tx.execute<{ id: string; tenant_id: string }>(
              "SELECT id, tenant_id FROM project UNION ALL SELECT id, id FROM tenant",
            )
          ).rows,
      );
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.tenant_id === IDS.tenant)).toBe(true);
      const b = await appDb.withContext(
        { tenantId: IDS.tenant, userId: USERS.projectAdmin.id },
        async (tx) => (await tx.execute(`SELECT 1 FROM project WHERE id = '${B.project}'`)).rows,
      );
      expect(b).toEqual([]);
    } finally {
      await appDb.close();
    }
  });
});

describe("S0-P3: with the checks in code switched off, RLS alone hides client B", () => {
  /** Lets everything through, reading in the user's own tenant: what a bug in the checks would do. */
  const letEverythingThrough: ProjectAccess = {
    canManageTenants: () => false,
    projectsOf: (user) => {
      const tenantId = user.memberships[0]?.tenantId;
      return tenantId ? { tenantId } : undefined;
    },
    tenantOfProject: (user) => user.memberships[0]?.tenantId,
    roleInProject: (user) => {
      const [m] = user.memberships;
      return m ? { tenantId: m.tenantId, role: m.role } : undefined;
    },
  };
  let open: Harness;
  let paToken: string;
  beforeAll(async () => {
    open = await harness(undefined, { seed: seedMore, access: letEverythingThrough });
    paToken = await token(open, USERS.projectAdmin.email);
  });
  afterAll(() => open.close());

  test("project of B by id: 404, not B's data", async () => {
    const res = await call(open, paToken, "GET", `/projects/${B.project}`);
    expect(res.statusCode).toBe(404);
  });

  test("project list of B: nothing of B", async () => {
    const res = await call(open, paToken, "GET", `/tenants/${B.tenant}/projects`);
    expect(res.body).not.toContain(B.project);
    expect(res.body).not.toContain("B Merch");
  });

  test("the switched-off checks are really off: P3 of the own client is now visible", async () => {
    const res = await call(open, paToken, "GET", `/projects/${IDS.otherProject}`);
    expect(res.statusCode).toBe(200);
  });
});

describe("S0-P5: checks on create (ADR-0003)", () => {
  test("a client name that already exists, in any case: 409", async () => {
    const res = await call(h, tokens.platformAdmin, "POST", "/tenants", { name: "Demo" });
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe("A client with this name already exists");
    const otherCase = await call(h, tokens.platformAdmin, "POST", "/tenants", { name: "dEMO" });
    expect(otherCase.statusCode).toBe(409);
  });

  test("a project name taken in the same client, in any case: 409; in another client: created", async () => {
    const same = await call(h, tokens.platformAdmin, "POST", `/tenants/${IDS.tenant}/projects`, {
      name: "Demo Merch",
      timezone: "Europe/Warsaw",
    });
    expect(same.statusCode).toBe(409);
    expect(same.json().message).toBe("This client already has a project with this name");
    const otherCase = await call(
      h,
      tokens.platformAdmin,
      "POST",
      `/tenants/${IDS.tenant}/projects`,
      {
        name: "demo merch",
        timezone: "Europe/Warsaw",
      },
    );
    expect(otherCase.statusCode).toBe(409);
    const other = await call(h, tokens.platformAdmin, "POST", `/tenants/${B.tenant}/projects`, {
      name: "Demo Merch",
      timezone: "Europe/Berlin",
    });
    expect(other.statusCode).toBe(201);
  });

  test.each([
    [{ name: "TZ 1", timezone: "Mars/Olympus_Mons" }, /IANA time zone/],
    [{ name: "TZ 2", timezone: "+01:00" }, /IANA time zone/],
    // Links of IANA in the wrong case: ICU would accept them, tzdata does not.
    [{ name: "TZ 4", timezone: "Europe/KYIV" }, /IANA time zone/],
    [{ name: "TZ 5", timezone: "Asia/KOLKATA" }, /IANA time zone/],
    [{ name: "TZ 6", timezone: "US/EASTERN" }, /IANA time zone/],
    // Removed from tzdata in 2020b, still known to ICU.
    [{ name: "TZ 7", timezone: "US/Pacific-New" }, /IANA time zone/],
    [{ name: "TZ 8", timezone: "SystemV/AST4" }, /IANA time zone/],
    [{ name: "TZ 3" }, /Required: an IANA time zone/],
    [{ name: "   ", timezone: "Europe/Warsaw" }, /name/],
    [{ timezone: "Europe/Warsaw" }, /name/],
  ])("%j: 400 with a clear message", async (payload, message) => {
    const res = await call(
      h,
      tokens.platformAdmin,
      "POST",
      `/tenants/${IDS.tenant}/projects`,
      payload,
    );
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(message);
  });

  test.each(["Europe/Kyiv", "Europe/Kiev", "US/Eastern", "Etc/GMT+3", "UTC"])(
    "%s: created and stored as spelled",
    async (timezone) => {
      const res = await call(h, tokens.platformAdmin, "POST", `/tenants/${IDS.tenant}/projects`, {
        name: `Zone ${timezone}`,
        timezone,
      });
      expect(res.statusCode).toBe(201);
      expect(res.json().timezone).toBe(timezone);
    },
  );

  test.each([
    ["empty", ""],
    ["longer than 200 characters", "x".repeat(201)],
  ])("a client name %s: 400 in the ErrorResponse shape of admin.yaml", async (_, name) => {
    const res = await call(h, tokens.platformAdmin, "POST", "/tenants", { name });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      statusCode: 400,
      error: "Bad Request",
      message: expect.stringMatching(/name/),
    });
  });
});

describe("S0-P4: the project in the mobile sign-in", () => {
  test("id and name of the user's one project, nothing of other projects", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${SURFACES.mobile.prefix}/auth/login`,
      payload: { email: USERS.fieldWorker.email, password: PASSWORD, device: DEVICE },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().project).toEqual({ id: IDS.project, name: "Demo Merch" });
    for (const other of ["Demo Audit", "Demo Retail", IDS.otherProject, RETAIL]) {
      expect(res.body).not.toContain(other);
    }
  });
});
