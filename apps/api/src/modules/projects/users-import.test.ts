// Import of users from a file over HTTP (task 4.3, ADR-0052): S4-2 with the import, S4-U1 repeated
// import, row errors, a cycle inside the file and with the project, the supervisor below the
// reports, rights, isolation, and no password in the log. Against a migrated Postgres.
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const ADMIN = SURFACES.admin.prefix;
const MOBILE = SURFACES.mobile.prefix;
const USERS_URL = `${ADMIN}/projects/${IDS.project}/users`;
const IMPORT_URL = `${USERS_URL}/import`;

/** Another client with its own project and Project admin: isolation (S4-8). */
const OTHER = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  admin: { id: "0d000000-0000-4000-8000-000000000001", email: "pa.other@example.test" },
};

const HEADER = "email,name,role,supervisor_email";

let h: Harness;
const tokens: Record<string, string> = {};
/** Every password that went over the wire: none may reach the log. */
const passwords = new Set<string>([PASSWORD]);

beforeAll(async () => {
  h = await harness(undefined, {
    seed: async (db) => {
      await query(db.ownerUrl, "INSERT INTO tenant (id, name) VALUES ($1, 'Other')", [
        OTHER.tenant,
      ]);
      await query(
        db.ownerUrl,
        `INSERT INTO project (id, tenant_id, name, timezone)
         VALUES ($1, $2, 'Other Merch', 'Europe/Warsaw')`,
        [OTHER.project, OTHER.tenant],
      );
      await query(
        db.ownerUrl,
        `INSERT INTO "user" (id, email, name, password_hash)
         SELECT $1, $2, 'Other Admin', password_hash FROM "user" WHERE id = $3`,
        [OTHER.admin.id, OTHER.admin.email, USERS.projectAdmin.id],
      );
      await query(
        db.ownerUrl,
        `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
         VALUES ($1, $2, $3, 'project_admin')`,
        [OTHER.tenant, OTHER.project, OTHER.admin.id],
      );
    },
  });
  for (const [key, email] of [
    ["platform", USERS.platformAdmin.email],
    ["pa", USERS.projectAdmin.email],
    ["observer", USERS.observer.email],
    ["supervisor", USERS.supervisor.email],
    ["other", OTHER.admin.email],
  ] as const) {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/auth/login`,
      payload: { email, password: PASSWORD },
    });
    tokens[key] = res.json().access_token;
  }
});
afterAll(async () => {
  const log = h.sink.text;
  for (const password of passwords) expect(log).not.toContain(password);
  await h.close();
});

interface Imported {
  created: number;
  joined: number;
  updated: number;
  unchanged: number;
  errors: { row: number; column?: string; code: string; message: string }[];
  credentials: { row: number; email: string; name: string; password: string }[];
}

async function importFile(
  content: Buffer,
  format: "csv" | "xlsx" = "csv",
  token: string | undefined = tokens.pa,
  url = IMPORT_URL,
) {
  const res = await h.app.inject({
    method: "POST",
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload: { format, content_base64: content.toString("base64") },
  });
  const body = res.json();
  for (const c of body.credentials ?? []) passwords.add(c.password);
  return { status: res.statusCode, body: body as Imported, headers: res.headers };
}

const csv = (lines: string[]) => Buffer.from(`${lines.join("\n")}\n`);
const importCsv = (lines: string[], token?: string) => importFile(csv(lines), "csv", token);

async function members(): Promise<
  Map<string, { id: string; name: string; role: string; supervisor_id: string | null }>
> {
  const res = await h.app.inject({
    method: "GET",
    url: USERS_URL,
    headers: { authorization: `Bearer ${tokens.pa}` },
  });
  return new Map(res.json().map((u: { email: string; id: string }) => [u.email.toLowerCase(), u]));
}

const idOf = async (email: string) => (await members()).get(email.toLowerCase())?.id;

async function mobileLogin(email: string, password: string) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/auth/login`,
    payload: { email, password, device: DEVICE },
  });
  return res.statusCode;
}

/** S4-2: ten staff, two in error; the supervisors are below their reports in the file. */
const TEAM = [
  HEADER,
  "f1@example.test,Field One,field_worker,lead@example.test",
  "f2@example.test,Field Two,field_worker,lead@example.test",
  "f3@example.test,Field Three,Полевой сотрудник,sub@example.test",
  "f4@example.test,Field Four,field_worker,nobody@example.test",
  "sub@example.test,Sub Lead,supervisor,lead@example.test",
  "f5@example.test,Field Five,field_worker,",
  "boss@example.test,Platform Boss,platform_admin,",
  "Lead@Example.test,Team Lead,Supervisor,",
  "obs@example.test,Observer Two,observer,",
  "f6@example.test,Field Six,field_worker,sub@example.test",
];

describe("S4-2 import of users", () => {
  test("8 created, 2 errors with the row number, passwords once, supervisors below reports", async () => {
    const res = await importCsv(TEAM);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toMatchObject({ created: 8, joined: 0, updated: 0, unchanged: 0 });
    expect(res.body.errors).toEqual([
      {
        row: 5,
        column: "supervisor_email",
        code: "unknown_supervisor",
        message: "Not a supervisor of this project or of this file",
      },
      expect.objectContaining({ row: 8, column: "role", code: "invalid_role" }),
    ]);
    // By row, only the created ones; the email as written in the file.
    expect(res.body.credentials.map((c) => [c.row, c.email])).toEqual([
      [2, "f1@example.test"],
      [3, "f2@example.test"],
      [4, "f3@example.test"],
      [6, "sub@example.test"],
      [7, "f5@example.test"],
      [9, "Lead@Example.test"],
      [10, "obs@example.test"],
      [11, "f6@example.test"],
    ]);
    for (const c of res.body.credentials) expect(c.password).toMatch(/^[A-Za-z0-9]{12}$/);

    const all = await members();
    const lead = all.get("lead@example.test");
    const sub = all.get("sub@example.test");
    expect(lead).toMatchObject({ name: "Team Lead", role: "supervisor", supervisor_id: null });
    expect(sub).toMatchObject({ role: "supervisor", supervisor_id: lead?.id });
    expect(all.get("f1@example.test")?.supervisor_id).toBe(lead?.id);
    expect(all.get("f3@example.test")).toMatchObject({
      role: "field_worker",
      supervisor_id: sub?.id,
    });
    expect(all.get("f5@example.test")?.supervisor_id).toBeNull();
    expect(all.has("f4@example.test")).toBe(false);
    expect(all.has("boss@example.test")).toBe(false);

    // The shown password signs in to the mobile app.
    const f1 = res.body.credentials.find((c) => c.email === "f1@example.test");
    expect(await mobileLogin("f1@example.test", f1?.password ?? "")).toBe(200);
    expect(h.sink.text).toContain("projects.users_imported");
  });

  test("S4-U1: the same file again creates nothing and keeps passwords", async () => {
    const res = await importCsv(TEAM);
    expect(res.body).toMatchObject({ created: 0, joined: 0, updated: 0, unchanged: 8 });
    expect(res.body.credentials).toEqual([]);
    expect(res.body.errors.map((e) => e.row)).toEqual([5, 8]);
  });

  test("S4-U1: a changed file updates the name, role and supervisor, not the password", async () => {
    const first = await importCsv([HEADER, "u1@example.test,U One,field_worker,lead@example.test"]);
    const password = first.body.credentials[0]?.password ?? "";
    const res = await importCsv([
      HEADER,
      "U1@example.test,U One Renamed,supervisor,sub@example.test",
      "f2@example.test,Field Two,field_worker,sub@example.test",
      "f6@example.test,Field Six,field_worker,u1@example.test",
    ]);
    expect(res.body).toMatchObject({ created: 0, updated: 3, unchanged: 0, errors: [] });
    expect(res.body.credentials).toEqual([]);
    const all = await members();
    const u1 = all.get("u1@example.test");
    expect(u1).toMatchObject({
      name: "U One Renamed",
      role: "supervisor",
      supervisor_id: all.get("sub@example.test")?.id,
    });
    expect(all.get("f2@example.test")?.supervisor_id).toBe(all.get("sub@example.test")?.id);
    expect(all.get("f6@example.test")?.supervisor_id).toBe(u1?.id);
    expect(await mobileLogin("u1@example.test", password)).toBe(200);
  });

  test("an empty supervisor cell clears it; without the column supervisors stay", async () => {
    const kept = await importCsv(["email,name,role", "f1@example.test,Field One,field_worker"]);
    expect(kept.body).toMatchObject({ unchanged: 1, updated: 0 });
    expect((await members()).get("f1@example.test")?.supervisor_id).toBe(
      await idOf("lead@example.test"),
    );
    const cleared = await importCsv([HEADER, "f1@example.test,Field One,field_worker,"]);
    expect(cleared.body).toMatchObject({ updated: 1 });
    expect((await members()).get("f1@example.test")?.supervisor_id).toBeNull();
  });

  test("an XLSX file is read like CSV", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Staff");
    sheet.addRow(["Email", "Name", "Role", "Supervisor email"]);
    sheet.addRow(["x1@example.test", "Xlsx One", "field_worker", "lead@example.test"]);
    const content = Buffer.from(await workbook.xlsx.writeBuffer());
    const res = await importFile(content, "xlsx");
    expect(res.body).toMatchObject({ created: 1, errors: [] });
    expect((await members()).get("x1@example.test")?.supervisor_id).toBe(
      await idOf("lead@example.test"),
    );
  });
});

describe("org structure in the file", () => {
  test("a cycle inside the file refuses its rows and creates nothing of them", async () => {
    const res = await importCsv([
      HEADER,
      "c1@example.test,C One,supervisor,c2@example.test",
      "c2@example.test,C Two,supervisor,c1@example.test",
      "c3@example.test,C Three,field_worker,c1@example.test",
    ]);
    expect(res.body.created).toBe(0);
    expect(res.body.errors.map((e) => [e.row, e.code])).toEqual([
      [2, "cycle"],
      [3, "cycle"],
      [4, "unknown_supervisor"],
    ]);
    expect(res.body.errors[2]?.message).toBe("The row of this supervisor has an error");
    const all = await members();
    for (const e of ["c1", "c2", "c3"]) expect(all.has(`${e}@example.test`)).toBe(false);
  });

  test("a cycle through members not in the file is refused", async () => {
    // sub reports to lead; the file puts lead under sub.
    const res = await importCsv([
      HEADER,
      "lead@example.test,Team Lead,supervisor,sub@example.test",
    ]);
    expect(res.body.errors).toEqual([
      expect.objectContaining({ row: 2, column: "supervisor_email", code: "cycle" }),
    ]);
    expect((await members()).get("lead@example.test")?.supervisor_id).toBeNull();
  });

  test("swapping two supervisors in one file works in any row order", async () => {
    const lead = await idOf("lead@example.test");
    const sub = await idOf("sub@example.test");
    const res = await importCsv([
      HEADER,
      "lead@example.test,Team Lead,supervisor,sub@example.test",
      "sub@example.test,Sub Lead,supervisor,",
    ]);
    expect(res.body).toMatchObject({ updated: 2, errors: [] });
    const all = await members();
    expect(all.get("sub@example.test")?.supervisor_id).toBeNull();
    expect(all.get("lead@example.test")?.supervisor_id).toBe(sub);
    // And back.
    const back = await importCsv([
      HEADER,
      "sub@example.test,Sub Lead,supervisor,lead@example.test",
      "lead@example.test,Team Lead,supervisor,",
    ]);
    expect(back.body).toMatchObject({ updated: 2, errors: [] });
    expect((await members()).get("sub@example.test")?.supervisor_id).toBe(lead);
  });

  test("a supervisor the file demotes is not a supervisor for other rows", async () => {
    const res = await importCsv([
      HEADER,
      "d1@example.test,D One,supervisor,",
      "d2@example.test,D Two,field_worker,d1@example.test",
    ]);
    expect(res.body.created).toBe(2);
    const demoted = await importCsv([
      HEADER,
      "d1@example.test,D One,field_worker,",
      "d3@example.test,D Three,field_worker,d1@example.test",
    ]);
    expect(demoted.body).toMatchObject({ created: 0, updated: 1 });
    expect(demoted.body.errors).toEqual([
      expect.objectContaining({ row: 3, code: "unknown_supervisor" }),
    ]);
    // ADR-0051 п. 6: the demoted supervisor's report went to their supervisor (none).
    expect((await members()).get("d2@example.test")?.supervisor_id).toBeNull();
  });
});

describe("accounts that exist", () => {
  test("an account of another client is refused for a Project admin, and its reports too", async () => {
    const res = await importCsv([
      HEADER,
      "r1@example.test,R One,field_worker,pa.other@example.test",
      "PA.Other@example.test,Someone,supervisor,",
    ]);
    expect(res.body.created).toBe(0);
    expect(res.body.errors).toEqual([
      expect.objectContaining({
        row: 2,
        code: "unknown_supervisor",
        message: "The row of this supervisor has an error",
      }),
      expect.objectContaining({ row: 3, column: "email", code: "other_client" }),
    ]);
    expect(JSON.stringify(res.body)).not.toContain("Other Admin");
  });

  test("a field worker of another project and the user's own role are refused", async () => {
    const res = await importCsv([
      HEADER,
      `${USERS.twoProjects.email},twoProjects,supervisor,`,
      `${USERS.projectAdmin.email},projectAdmin,observer,`,
    ]);
    expect(res.body.errors.map((e) => [e.row, e.code])).toEqual([
      [2, "other_project"],
      [3, "self"],
    ]);
  });

  test("an account of the client without a membership here joins and keeps its password", async () => {
    // An observer of the other project of the same client.
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${IDS.otherProject}/users`,
      headers: { authorization: `Bearer ${tokens.platform}` },
      payload: { email: "shared@example.test", name: "Shared", role: "observer" },
    });
    expect(res.statusCode).toBe(201);
    passwords.add(res.json().password);
    const imported = await importCsv([HEADER, "shared@example.test,Other Name,observer,"]);
    expect(imported.body).toMatchObject({ created: 0, joined: 1, credentials: [] });
    expect((await members()).get("shared@example.test")?.name).toBe("Shared");
    // Its name is shared with another project: a Project admin does not rename it.
    const renamed = await importCsv([HEADER, "shared@example.test,Other Name,observer,"]);
    expect(renamed.body.errors).toEqual([
      expect.objectContaining({ row: 2, column: "name", code: "shared_account" }),
    ]);
  });
});

describe("rights, file and isolation", () => {
  test("supervisor and observer — 403, another client — 404, no token — 401", async () => {
    const file = [HEADER, "z1@example.test,Z,field_worker,"];
    expect((await importCsv(file, tokens.supervisor)).status).toBe(403);
    expect((await importCsv(file, tokens.observer)).status).toBe(403);
    expect((await importCsv(file, tokens.other)).status).toBe(404);
    expect((await importFile(csv(file), "csv", "")).status).toBe(401);
    expect((await members()).has("z1@example.test")).toBe(false);
  });

  test("Platform admin imports; the other client's admin imports into their own project", async () => {
    const own = await importCsv([HEADER, "p1@example.test,P One,field_worker,"], tokens.platform);
    expect(own.body.created).toBe(1);
    const other = await importFile(
      csv([HEADER, "o1@example.test,O One,field_worker,lead@example.test"]),
      "csv",
      tokens.other,
      `${ADMIN}/projects/${OTHER.project}/users/import`,
    );
    // lead@ is a supervisor of another client's project: unknown there.
    expect(other.body.errors).toEqual([
      expect.objectContaining({ row: 2, code: "unknown_supervisor" }),
    ]);
  });

  test("a file that cannot be read — 400 and nothing changes", async () => {
    const missing = await importCsv(["email,name", "y1@example.test,Y"]);
    expect(missing.status).toBe(400);
    expect(JSON.stringify(missing.body)).toContain("Required columns are missing: role");
    const notBase64 = await h.app.inject({
      method: "POST",
      url: IMPORT_URL,
      headers: { authorization: `Bearer ${tokens.pa}` },
      payload: { format: "csv", content_base64: "%%%" },
    });
    expect(notBase64.statusCode).toBe(400);
    const notXlsx = await importFile(csv([HEADER]), "xlsx");
    expect(notXlsx.status).toBe(400);
  });
});

describe("deactivation, demotion order and Platform admin", () => {
  test("a deactivated member in the file stays deactivated; the rest is updated", async () => {
    await importCsv([HEADER, "gone@example.test,Gone,field_worker,"]);
    const id = await idOf("gone@example.test");
    const off = await h.app.inject({
      method: "POST",
      url: `${USERS_URL}/${id}/deactivate`,
      headers: { authorization: `Bearer ${tokens.pa}` },
    });
    expect(off.statusCode).toBe(200);
    const same = await importCsv([HEADER, "gone@example.test,Gone,field_worker,"]);
    expect(same.body).toMatchObject({ unchanged: 1, credentials: [] });
    const renamed = await importCsv([HEADER, "gone@example.test,Gone Again,field_worker,"]);
    expect(renamed.body).toMatchObject({ updated: 1 });
    const res = await h.app.inject({
      method: "GET",
      url: `${USERS_URL}?status=deactivated`,
      headers: { authorization: `Bearer ${tokens.pa}` },
    });
    expect(res.json().map((u: { email: string }) => u.email)).toContain("gone@example.test");
  });

  test("a report after the row that demotes its supervisor sees where it was moved", async () => {
    await importCsv([
      HEADER,
      "m1@example.test,M One,supervisor,",
      "m2@example.test,M Two,field_worker,m1@example.test",
    ]);
    // m1 stops being a supervisor: m2 goes to m1's supervisor (none) — the row says just that.
    const res = await importCsv([
      HEADER,
      "m1@example.test,M One,field_worker,",
      "m2@example.test,M Two,field_worker,",
    ]);
    expect(res.body).toMatchObject({ updated: 1, unchanged: 1, errors: [] });
    expect((await members()).get("m2@example.test")?.supervisor_id).toBeNull();
  });

  // Last: the other client's admin becomes a member here, which changes their 404 above.
  test("Platform admin adds an account of another client: it joins, the password stays", async () => {
    const res = await importCsv(
      [HEADER, `${OTHER.admin.email},Someone,observer,`],
      tokens.platform,
    );
    expect(res.body).toMatchObject({ created: 0, joined: 1, credentials: [], errors: [] });
    expect((await members()).get(OTHER.admin.email)?.name).toBe("Other Admin");
  });
});

describe("O.9 the column can_order", () => {
  const flags = async () =>
    new Map(
      [...(await members())].map(([email, m]) => [
        email,
        (m as unknown as { can_order: boolean }).can_order,
      ]),
    );

  test("sets and clears the flag; without the column it stays; a non-field role — row error", async () => {
    const first = await importCsv([
      "email,name,role,can_order",
      "co1@example.test,Order One,field_worker,yes",
      "co2@example.test,Order Two,field_worker,",
      "co3@example.test,Order Lead,supervisor,да",
      "co4@example.test,Order Four,field_worker,perhaps",
    ]);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ created: 2 });
    expect(first.body.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [4, "can_order", "can_order_not_allowed"],
      [5, "can_order", "invalid_value"],
    ]);
    let all = await flags();
    expect(all.get("co1@example.test")).toBe(true);
    expect(all.get("co2@example.test")).toBe(false);

    const kept = await importCsv(["email,name,role", "co1@example.test,Order One,field_worker"]);
    expect(kept.body).toMatchObject({ unchanged: 1, updated: 0 });
    expect((await flags()).get("co1@example.test")).toBe(true);

    const changed = await importCsv([
      "email,name,role,can_order",
      "co1@example.test,Order One,field_worker,no",
      "co2@example.test,Order Two,field_worker,1",
    ]);
    expect(changed.body).toMatchObject({ updated: 2, errors: [] });
    all = await flags();
    expect(all.get("co1@example.test")).toBe(false);
    expect(all.get("co2@example.test")).toBe(true);

    // A new role other than field worker turns the flag off, as on the screen.
    const promoted = await importCsv(["email,name,role", "co2@example.test,Order Two,supervisor"]);
    expect(promoted.body).toMatchObject({ updated: 1, errors: [] });
    expect((await flags()).get("co2@example.test")).toBe(false);
  });
});
