// S1-3, S1-4 (API part), S1-I1, S1-I2: outlets, their import and assignments over the admin API
// against a migrated Postgres: access rules in code, RLS under sfa_app.
import { createAppDatabase } from "@sfa/db";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import type { CatalogAccess } from "./index.ts";
import { CatalogRepository } from "./repository.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;

/** Tenant B with its project, a Project admin and an outlet of its own. */
const B = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  admin: { id: "0c000000-0000-4000-8000-0000000000b1", email: "pa-b@example.test" },
  worker: "0c000000-0000-4000-8000-0000000000b2",
  outlet: "0e000000-0000-4000-8000-0000000000b1",
};
/** Outlet of the other project of tenant A (IDS.otherProject). */
const OTHER_PROJECT_OUTLET = "0e000000-0000-4000-8000-0000000000a9";

async function seedMore(db: TestDatabase): Promise<void> {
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
    `INSERT INTO "user" (id, email, name) VALUES ($1, 'w-b@example.test', 'B worker')`,
    [B.worker],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'project_admin'), ($1, $2, $4, 'field_worker')`,
    [B.tenant, B.project, B.admin.id, B.worker],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
     VALUES ($1, $2, $3, 'B-1', 'B outlet', 'Europe/Berlin'),
            ($4, $5, $6, 'O-1', 'Other project outlet', 'Europe/Warsaw')`,
    [B.outlet, B.tenant, B.project, OTHER_PROJECT_OUTLET, IDS.tenant, IDS.otherProject],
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

const csv = (lines: string[]) => Buffer.from(`${lines.join("\n")}\n`, "utf8");

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "", adminB: "" };

function call(accessToken: string, method: "GET" | "POST", url: string, payload?: object) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${accessToken}` },
    ...(payload ? { payload } : {}),
  });
}

const importFile = (
  content: Buffer,
  format: "csv" | "xlsx" = "csv",
  as = tokens.projectAdmin,
  project = P,
) =>
  call(as, "POST", `/projects/${project}/outlets/import`, {
    format,
    content_base64: content.toString("base64"),
  });

interface OutletBody {
  id: string;
  external_code: string;
  name: string;
  public_name: string | null;
  address: string | null;
  timezone: string;
  attributes: Record<string, string>;
  active: boolean;
  latitude: number | null;
  assignees: { id: string; name: string }[];
}

async function list(query = ""): Promise<{ total: number; outlets: OutletBody[] }> {
  const res = await call(tokens.projectAdmin, "GET", `/projects/${P}/outlets${query}`);
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function byCode(code: string): Promise<OutletBody> {
  const { outlets } = await list(`?search=${encodeURIComponent(code)}&limit=200`);
  const found = outlets.find((o) => o.external_code === code);
  if (!found) throw new Error(`no outlet ${code}`);
  return found;
}

const changeSeqs = async () =>
  Object.fromEntries(
    (
      await query<{ external_code: string; change_seq: string }>(
        h.db.ownerUrl,
        "SELECT external_code, change_seq FROM outlet WHERE project_id = $1",
        [P],
      )
    ).map((r) => [r.external_code, r.change_seq]),
  );

beforeAll(async () => {
  h = await harness(undefined, { seed: seedMore });
  tokens.platformAdmin = await token(h, USERS.platformAdmin.email);
  tokens.projectAdmin = await token(h, USERS.projectAdmin.email);
  tokens.observer = await token(h, USERS.observer.email);
  tokens.supervisor = await token(h, USERS.supervisor.email);
  tokens.adminB = await token(h, B.admin.email);
});
afterAll(() => h.close());

const DEMO = [
  "external_code;name;address;city;latitude;longitude;timezone;Format;Category",
  "W-1;Shop Warsaw;Main st 1;Warsaw;52,2297;21,0122;;Hyper;A",
  "K-1;Shop Kyiv;Khreshchatyk 1;Kyiv;50.4501;30.5234;;Super;B",
  "N-1;Shop without coordinates;Somewhere;;;;;Kiosk;C",
  "T-1;Shop with a zone;Far st;;52.2297;21.0122;Asia/Tokyo;Hyper;",
];

describe("S1-3: import of outlets", () => {
  test("the file is imported: outlets with attributes and time zone (S1-I1)", async () => {
    const res = await importFile(csv(DEMO));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ created: 4, updated: 0, unchanged: 0, errors: [] });

    const warsaw = await byCode("W-1");
    expect(warsaw).toMatchObject({
      name: "Shop Warsaw",
      address: "Main st 1",
      latitude: 52.2297,
      attributes: { Format: "Hyper", Category: "A" },
      active: true,
      assignees: [],
    });
    // ADR-0003: by coordinates; without coordinates — the project's; from the file — as written.
    expect(warsaw.timezone).toBe("Europe/Warsaw");
    expect((await byCode("K-1")).timezone).toBe("Europe/Kyiv");
    expect((await byCode("N-1")).timezone).toBe("Europe/Warsaw");
    expect((await byCode("T-1")).timezone).toBe("Asia/Tokyo");
    expect((await byCode("T-1")).attributes).toEqual({ Format: "Hyper" });

    const attributes = await query(
      h.db.ownerUrl,
      "SELECT key, name, active FROM outlet_attribute WHERE project_id = $1 ORDER BY key",
      [P],
    );
    expect(attributes).toEqual([
      { key: "Category", name: "Category", active: true },
      { key: "Format", name: "Format", active: true },
    ]);
    // ADR-0062 п. 8: an import — every outlet of the project, one event.
    expect(await martEvents(h.db.ownerUrl, { kind: "outlet_changed", project: P })).toEqual([
      { kind: "outlet_changed", project_id: P, payload: {} },
    ]);
  });

  test("the same file again with a changed address: no duplicates, one update, the rest untouched", async () => {
    const before = await changeSeqs();
    const changed = DEMO.map((l) => l.replace("Khreshchatyk 1", "Khreshchatyk 2"));
    const res = await importFile(csv(changed));
    expect(res.json()).toEqual({ created: 0, updated: 1, unchanged: 3, errors: [] });
    expect((await list()).total).toBe(4);
    expect((await byCode("K-1")).address).toBe("Khreshchatyk 2");
    // RFC-1: an untouched outlet is not sent to devices again.
    const after = await changeSeqs();
    expect(after["W-1"]).toBe(before["W-1"]);
    expect(Number(after["K-1"])).toBeGreaterThan(Number(before["K-1"]));
  });

  test("rows with errors are listed by row number, the other rows are imported", async () => {
    const res = await importFile(
      csv([
        "external_code,name,latitude,longitude,timezone",
        "E-1,Good,,,",
        ",No code,,,",
        "E-2,Bad latitude,north,21,",
        "E-3,Bad zone,,,Mars/Olympus",
        "E-1,Duplicate,,,",
        "E-4,Also good,,,",
      ]),
    );
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ created: 2, updated: 0, unchanged: 0 });
    expect(body.errors.map((e: { row: number; code: string }) => [e.row, e.code])).toEqual([
      [3, "required"],
      [4, "invalid_number"],
      [5, "invalid_timezone"],
      [6, "duplicate_code"],
    ]);
    expect((await byCode("E-4")).name).toBe("Also good");
  });

  test("deactivation by the `active` column: kept, not deleted; back by the next import", async () => {
    let res = await importFile(csv(["external_code,name,active", "E-4,Also good,false"]));
    expect(res.json()).toMatchObject({ updated: 1 });
    expect((await byCode("E-4")).active).toBe(false);
    // A file without the column keeps the stored activity.
    res = await importFile(csv(["external_code,name", "E-4,Also good"]));
    expect(res.json()).toMatchObject({ unchanged: 1 });
    expect((await byCode("E-4")).active).toBe(false);
    res = await importFile(csv(["external_code,name,active", "E-4,Also good,yes"]));
    expect((await byCode("E-4")).active).toBe(true);
  });

  test("public name: written, kept by a file without the column, cleared by an empty cell", async () => {
    let res = await importFile(csv(["external_code,name,public_name", "E-4,Also good,Shop No. 4"]));
    expect(res.json()).toMatchObject({ updated: 1 });
    expect((await byCode("E-4")).public_name).toBe("Shop No. 4");
    // The same value again: nothing is written, the devices get nothing new.
    const before = (await changeSeqs())["E-4"];
    res = await importFile(csv(["external_code,name,public_name", "E-4,Also good,Shop No. 4"]));
    expect(res.json()).toMatchObject({ unchanged: 1 });
    expect((await changeSeqs())["E-4"]).toBe(before);
    res = await importFile(csv(["external_code,name", "E-4,Also good"]));
    expect(res.json()).toMatchObject({ unchanged: 1 });
    expect((await byCode("E-4")).public_name).toBe("Shop No. 4");
    res = await importFile(csv(["external_code,name,public_name", "E-4,Also good,"]));
    expect(res.json()).toMatchObject({ updated: 1 });
    expect((await byCode("E-4")).public_name).toBeNull();
  });

  test("a file without the `timezone` column keeps the stored zone (ADR-0003: the file wins)", async () => {
    const before = await changeSeqs();
    const res = await importFile(
      csv(["external_code,name,address", "T-1,Shop with a zone,Far st"]),
    );
    expect(res.json()).toEqual({ created: 0, updated: 0, unchanged: 1, errors: [] });
    expect((await byCode("T-1")).timezone).toBe("Asia/Tokyo");
    expect((await changeSeqs())["T-1"]).toBe(before["T-1"]);
  });

  test.each(["Factory", "posixrules", "+03:00", "europe/warsaw"])(
    "time zone %j: not an IANA zone, the row is refused",
    async (zone) => {
      const res = await importFile(csv(["external_code,name,timezone", `Z-1,Zone shop,${zone}`]));
      expect(res.json().errors.map((e: { code: string }) => e.code)).toEqual(["invalid_timezone"]);
    },
  );

  test("XLSX: the first worksheet; numeric codes stay codes", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Outlets");
    sheet.addRow(["external_code", "name", "latitude", "longitude", "Format"]);
    sheet.addRow([10042, "Excel shop", 50.0647, 19.945, "Hyper"]);
    const res = await importFile(Buffer.from(await workbook.xlsx.writeBuffer()), "xlsx");
    expect(res.json()).toEqual({ created: 1, updated: 0, unchanged: 0, errors: [] });
    expect(await byCode("10042")).toMatchObject({
      name: "Excel shop",
      timezone: "Europe/Warsaw",
      attributes: { Format: "Hyper" },
    });
  });

  test("a file that cannot be read: 400 with the reason, nothing imported", async () => {
    const total = (await list()).total;
    let res = await importFile(csv(["code,title", "A,B"]));
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe("Required columns are missing: external_code, name");
    res = await importFile(csv(["external_code,name"]), "xlsx");
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe("The file is not a valid XLSX workbook");
    res = await call(tokens.projectAdmin, "POST", `/projects/${P}/outlets/import`, {
      format: "csv",
      content_base64: "not base64!",
    });
    expect(res.statusCode).toBe(400);
    expect((await list()).total).toBe(total);
  });
});

describe("outlet list", () => {
  test("search by code, name, address or city ignoring case; paging", async () => {
    expect((await list("?search=kyiv")).outlets.map((o) => o.external_code)).toEqual(["K-1"]);
    expect((await list("?search=KHRESH")).outlets.map((o) => o.external_code)).toEqual(["K-1"]);
    expect((await list("?search=%25")).total).toBe(0);
    const page = await list("?limit=2&offset=1");
    expect(page.outlets).toHaveLength(2);
    expect(page.total).toBe((await list()).total);
  });
});

describe("S1-I2: assignments", () => {
  let outlets: Record<string, string>;
  beforeAll(async () => {
    outlets = Object.fromEntries(
      (await list("?limit=200")).outlets.map((o) => [o.external_code, o.id]),
    );
  });

  test("only field workers of the project are offered", async () => {
    const res = await call(tokens.projectAdmin, "GET", `/projects/${P}/field-workers`);
    expect(res.statusCode).toBe(200);
    expect(
      res
        .json()
        .map((w: { id: string }) => w.id)
        .sort(),
    ).toEqual([USERS.fieldWorker.id, USERS.twoProjects.id, USERS.noPassword.id].sort());
    expect(res.json()[0]).toEqual({ id: expect.any(String), name: expect.any(String) });
  });

  test("assign: listed with the outlet; repeating changes nothing", async () => {
    const payload = { user_id: USERS.fieldWorker.id, outlet_ids: [outlets["W-1"], outlets["K-1"]] };
    let res = await call(tokens.projectAdmin, "POST", `/projects/${P}/assignments`, payload);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ changed: 2 });
    expect((await byCode("W-1")).assignees).toEqual([
      { id: USERS.fieldWorker.id, name: "fieldWorker" },
    ]);
    res = await call(tokens.projectAdmin, "POST", `/projects/${P}/assignments`, payload);
    expect(res.json()).toEqual({ changed: 0 });
    const unassigned = (await list("?unassigned=true&limit=200")).outlets.map(
      (o) => o.external_code,
    );
    expect(unassigned).not.toContain("W-1");
    expect(unassigned).toContain("N-1");
  });

  test("refused for a user who is not a field worker of the project, or for an outlet of another project: nothing changes", async () => {
    const count = async () =>
      (await query(h.db.ownerUrl, "SELECT 1 FROM assignment WHERE active")).length;
    const before = await count();
    for (const payload of [
      { user_id: USERS.projectAdmin.id, outlet_ids: [outlets["N-1"]] },
      { user_id: USERS.supervisor.id, outlet_ids: [outlets["N-1"]] },
      { user_id: B.worker, outlet_ids: [outlets["N-1"]] },
      { user_id: USERS.fieldWorker.id, outlet_ids: [outlets["N-1"], OTHER_PROJECT_OUTLET] },
      { user_id: USERS.fieldWorker.id, outlet_ids: [outlets["N-1"], B.outlet] },
    ]) {
      const res = await call(tokens.projectAdmin, "POST", `/projects/${P}/assignments`, payload);
      expect(res.statusCode).toBe(400);
    }
    expect(await count()).toBe(before);
  });

  test("unassign: the assignment is deactivated (moves its change_seq for devices), the outlet is unassigned", async () => {
    const [before] = await query<{ change_seq: string }>(
      h.db.ownerUrl,
      "SELECT change_seq FROM assignment WHERE outlet_id = $1",
      [outlets["W-1"]],
    );
    const res = await call(tokens.projectAdmin, "POST", `/projects/${P}/assignments/remove`, {
      outlet_ids: [outlets["W-1"], outlets["N-1"]],
    });
    expect(res.json()).toEqual({ changed: 1 });
    expect((await byCode("W-1")).assignees).toEqual([]);
    const [after] = await query<{ active: boolean; change_seq: string }>(
      h.db.ownerUrl,
      "SELECT active, change_seq FROM assignment WHERE outlet_id = $1",
      [outlets["W-1"]],
    );
    expect(after?.active).toBe(false);
    expect(Number(after?.change_seq)).toBeGreaterThan(Number(before?.change_seq));
    // Assigning again reactivates the same row.
    await call(tokens.projectAdmin, "POST", `/projects/${P}/assignments`, {
      user_id: USERS.fieldWorker.id,
      outlet_ids: [outlets["W-1"], outlets["W-1"]],
    });
    expect((await byCode("W-1")).assignees).toHaveLength(1);
    const rows = await query(h.db.ownerUrl, "SELECT 1 FROM assignment WHERE outlet_id = $1", [
      outlets["W-1"],
    ]);
    expect(rows).toHaveLength(1);
  });

  test("an inactive outlet cannot be assigned and is not listed as without field worker", async () => {
    await importFile(csv(["external_code,name,active", "E-1,Good,false"]));
    const res = await call(tokens.projectAdmin, "POST", `/projects/${P}/assignments`, {
      user_id: USERS.fieldWorker.id,
      outlet_ids: [outlets["N-1"], outlets["E-1"]],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe("body/outlet_ids Inactive outlets cannot be assigned");
    expect((await byCode("N-1")).assignees).toEqual([]);
    const unassigned = (await list("?unassigned=true&limit=200")).outlets.map(
      (o) => o.external_code,
    );
    expect(unassigned).not.toContain("E-1");
    expect(unassigned).toContain("N-1");
    // Removing assignments of an inactive outlet is allowed.
    const remove = await call(tokens.projectAdmin, "POST", `/projects/${P}/assignments/remove`, {
      outlet_ids: [outlets["E-1"]],
    });
    expect(remove.json()).toEqual({ changed: 0 });
  });

  test("unassign an outlet of another project: refused", async () => {
    const res = await call(tokens.projectAdmin, "POST", `/projects/${P}/assignments/remove`, {
      outlet_ids: [B.outlet],
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("access", () => {
  const routes = (project: string): [method: "GET" | "POST", url: string, payload?: object][] => [
    ["GET", `/projects/${project}/outlets`],
    ["GET", `/projects/${project}/field-workers`],
    [
      "POST",
      `/projects/${project}/outlets/import`,
      { format: "csv", content_base64: csv(["external_code,name", "X-1,X"]).toString("base64") },
    ],
    [
      "POST",
      `/projects/${project}/assignments`,
      { user_id: USERS.fieldWorker.id, outlet_ids: [OTHER_PROJECT_OUTLET] },
    ],
    ["POST", `/projects/${project}/assignments/remove`, { outlet_ids: [OTHER_PROJECT_OUTLET] }],
  ];

  test("observer and supervisor see the project but may not manage outlets: 403", async () => {
    for (const who of [tokens.observer, tokens.supervisor]) {
      for (const [method, url, payload] of routes(P)) {
        expect((await call(who, method, url, payload)).statusCode).toBe(403);
      }
    }
  });

  test("Project admin of another tenant or another project: 404", async () => {
    for (const [method, url, payload] of routes(P)) {
      expect((await call(tokens.adminB, method, url, payload)).statusCode).toBe(404);
    }
    for (const [method, url, payload] of routes(IDS.otherProject)) {
      expect((await call(tokens.projectAdmin, method, url, payload)).statusCode).toBe(404);
    }
  });

  test("no token: 401", async () => {
    const res = await h.app.inject({ method: "GET", url: `${API}/projects/${P}/outlets` });
    expect(res.statusCode).toBe(401);
  });

  test("Platform admin manages the outlets of any project", async () => {
    const res = await call(tokens.platformAdmin, "GET", `/projects/${B.project}/outlets`);
    expect(res.statusCode).toBe(200);
    expect(res.json().outlets.map((o: OutletBody) => o.external_code)).toEqual(["B-1"]);
    const missing = await call(
      tokens.platformAdmin,
      "GET",
      "/projects/0a000000-0000-4000-8000-0000000000ff/outlets",
    );
    expect(missing.statusCode).toBe(404);
  });
});

describe("isolation: RLS alone hides other projects and tenants", () => {
  test("a bug in the access rules still reads nothing of tenant A from tenant B", async () => {
    // Lets everything through, reading in the user's own tenant: what a bug in the checks would do.
    const letEverythingThrough: CatalogAccess = {
      configure: (user) => {
        const tenantId = user.memberships[0]?.tenantId;
        return tenantId ? { tenantId } : undefined;
      },
    };
    const open = await harness(undefined, { seed: seedMore, catalogAccess: letEverythingThrough });
    try {
      const login = await open.app.inject({
        method: "POST",
        url: `${API}/auth/login`,
        payload: { email: B.admin.email, password: PASSWORD },
      });
      const res = await open.app.inject({
        method: "GET",
        url: `${API}/projects/${P}/outlets`,
        headers: { authorization: `Bearer ${login.json().access_token}` },
      });
      expect(res.statusCode).toBe(404);
    } finally {
      await open.close();
    }
  });

  test("under the context of another tenant or project the outlets are invisible and cannot be assigned", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const repository = new CatalogRepository(appDb);
      const asB = { tenantId: B.tenant, projectId: P, userId: B.admin.id };
      expect(await repository.list(asB, { offset: 0, limit: 10 })).toEqual({ total: 0, rows: [] });
      const [outletA] = (await list()).outlets;
      expect(await repository.assign(asB, B.worker, [outletA?.id ?? ""])).toBeUndefined();
      const otherProject = {
        tenantId: IDS.tenant,
        projectId: IDS.otherProject,
        userId: USERS.projectAdmin.id,
      };
      const { rows } = await repository.list(otherProject, { offset: 0, limit: 100 });
      expect(rows.map((r) => r.externalCode)).toEqual(["O-1"]);
    } finally {
      await appDb.close();
    }
  });
});
