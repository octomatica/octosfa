// ADR-0031 п. 8 (task 2.6): settings of a project for devices over the admin API against a
// migrated Postgres — who reads and changes them, isolation between tenants, RLS as the second line.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { projectSettings } from "./index.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;
const ADMIN_B = { id: "0c000000-0000-4000-8000-0000000000b1", email: "pa-b@example.test" };

async function seed(db: TestDatabase): Promise<void> {
  await seedVisits(db);
  await query(
    db.ownerUrl,
    `INSERT INTO "user" (id, email, name, password_hash)
     SELECT $1, $2, 'B admin', password_hash FROM "user" WHERE id = $3`,
    [ADMIN_B.id, ADMIN_B.email, USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'project_admin')`,
    [B.tenant, B.project, ADMIN_B.id],
  );
}

let h: Harness;
const tokens = {
  platformAdmin: "",
  projectAdmin: "",
  observer: "",
  supervisor: "",
  adminB: "",
  mobile: "",
};

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

beforeAll(async () => {
  h = await harness(undefined, { seed });
  tokens.platformAdmin = await adminToken(USERS.platformAdmin.email);
  tokens.projectAdmin = await adminToken(USERS.projectAdmin.email);
  tokens.observer = await adminToken(USERS.observer.email);
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.adminB = await adminToken(ADMIN_B.email);
  tokens.mobile = await mobileToken(h, USERS.fieldWorker.email);
});

afterAll(async () => {
  await h?.close();
});

function settings(token: string, project = P, change?: object) {
  return h.app.inject({
    method: change ? "PATCH" : "GET",
    url: `${API}/projects/${project}/settings`,
    headers: { authorization: `Bearer ${token}` },
    ...(change ? { payload: change } : {}),
  });
}

const flagIn = async (project: string) =>
  (
    await query<{ flag: boolean }>(
      h.db.ownerUrl,
      "SELECT mark_rest_on_shelf AS flag FROM project WHERE id = $1",
      [project],
    )
  )[0]?.flag;

describe("GET and PATCH /projects/{projectId}/settings", () => {
  test("off by default; the Project admin turns it on and off", async () => {
    const res = await settings(tokens.projectAdmin);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ mark_rest_on_shelf: false });
    const on = await settings(tokens.projectAdmin, P, { mark_rest_on_shelf: true });
    expect(on.statusCode).toBe(200);
    expect(on.json()).toEqual({ mark_rest_on_shelf: true });
    expect(await flagIn(P)).toBe(true);
    expect((await settings(tokens.projectAdmin)).json()).toEqual({ mark_rest_on_shelf: true });
    const off = await settings(tokens.projectAdmin, P, { mark_rest_on_shelf: false });
    expect(off.json()).toEqual({ mark_rest_on_shelf: false });
    expect(await flagIn(P)).toBe(false);
  });

  test("an empty change keeps the values and answers with them", async () => {
    const res = await settings(tokens.projectAdmin, P, {});
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ mark_rest_on_shelf: false });
  });

  test("Platform admin reads and changes any project", async () => {
    const res = await settings(tokens.platformAdmin, B.project, { mark_rest_on_shelf: true });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ mark_rest_on_shelf: true });
    expect(await flagIn(B.project)).toBe(true);
    expect(await flagIn(P)).toBe(false);
    expect((await settings(tokens.platformAdmin, B.project)).json()).toEqual({
      mark_rest_on_shelf: true,
    });
  });

  test("observer and supervisor see the project but get 403, and nothing changes", async () => {
    for (const token of [tokens.observer, tokens.supervisor]) {
      expect((await settings(token)).statusCode).toBe(403);
      const res = await settings(token, P, { mark_rest_on_shelf: true });
      expect(res.statusCode).toBe(403);
      expect(res.json().message).toBe(
        "Only Platform admin and the Project admin manage project settings",
      );
    }
    expect(await flagIn(P)).toBe(false);
  });

  test("a project of another tenant or an unknown one is 404", async () => {
    expect((await settings(tokens.adminB)).statusCode).toBe(404);
    expect((await settings(tokens.adminB, P, { mark_rest_on_shelf: true })).statusCode).toBe(404);
    expect((await settings(tokens.projectAdmin, B.project)).statusCode).toBe(404);
    expect((await settings(tokens.projectAdmin, IDS.otherProject)).statusCode).toBe(404);
    const unknown = "0a000000-0000-4000-8000-0000000000ff";
    expect((await settings(tokens.platformAdmin, unknown)).statusCode).toBe(404);
    expect(await flagIn(P)).toBe(false);
  });

  test("a mobile token or none is 401; a body off the contract is 400", async () => {
    expect((await settings(tokens.mobile)).statusCode).toBe(401);
    const none = await h.app.inject({ method: "GET", url: `${API}/projects/${P}/settings` });
    expect(none.statusCode).toBe(401);
    for (const body of [{ mark_rest_on_shelf: "yes" }, { other: true }]) {
      const res = await settings(tokens.projectAdmin, P, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
  });

  test("RLS alone hides the settings of another tenant's project", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const asA = { tenantId: IDS.tenant, projectId: P, userId: USERS.projectAdmin.id };
      await appDb.withContext(asA, async (tx) => {
        expect(await projectSettings.deviceSettings(tx, B.project)).toBeUndefined();
        expect(await projectSettings.deviceSettings(tx, P)).toEqual({ markRestOnShelf: false });
      });
    } finally {
      await appDb.close();
    }
  });
});
