// ADR-0031 п. 8 (task 2.6), task 3.6: settings of a project for devices and its cancellation
// reasons over the admin API against a migrated Postgres — who reads and changes them, isolation
// between tenants, RLS as the second line.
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

/** Defaults of a new project (ADR-0036 п. 7). */
const DEFAULTS = {
  mark_rest_on_shelf: false,
  edit_window_hours: 0,
  sync_reminder_time: "19:00",
  price_hint: false,
  // ADR-0100 п. 8, В3: off in a project; turned on in chat.test.ts.
  messenger_enabled: false,
};
const withFlag = (on: boolean) => ({ ...DEFAULTS, mark_rest_on_shelf: on });

describe("GET and PATCH /projects/{projectId}/settings", () => {
  test("off by default; the Project admin turns it on and off", async () => {
    const res = await settings(tokens.projectAdmin);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(withFlag(false));
    const on = await settings(tokens.projectAdmin, P, { mark_rest_on_shelf: true });
    expect(on.statusCode).toBe(200);
    expect(on.json()).toEqual(withFlag(true));
    expect(await flagIn(P)).toBe(true);
    expect((await settings(tokens.projectAdmin)).json()).toEqual(withFlag(true));
    const off = await settings(tokens.projectAdmin, P, { mark_rest_on_shelf: false });
    expect(off.json()).toEqual(withFlag(false));
    expect(await flagIn(P)).toBe(false);
  });

  test("an empty change keeps the values and answers with them", async () => {
    const res = await settings(tokens.projectAdmin, P, {});
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(withFlag(false));
  });

  test("the last price hint changes alone, the rest stays (ADR-0068 п. 4)", async () => {
    const on = await settings(tokens.projectAdmin, P, { price_hint: true });
    expect(on.statusCode).toBe(200);
    expect(on.json()).toEqual({ ...DEFAULTS, price_hint: true });
    const [row] = await query<{ hint: boolean }>(
      h.db.ownerUrl,
      "SELECT price_hint AS hint FROM project WHERE id = $1",
      [P],
    );
    expect(row).toEqual({ hint: true });
    const off = await settings(tokens.projectAdmin, P, { price_hint: false });
    expect(off.json()).toEqual(DEFAULTS);
  });

  test("the edit window and the reminder time change alone, the rest stays", async () => {
    const res = await settings(tokens.projectAdmin, P, {
      edit_window_hours: 3,
      sync_reminder_time: "18:30",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ...DEFAULTS, edit_window_hours: 3, sync_reminder_time: "18:30" });
    const [row] = await query<{ hours: number; time: string }>(
      h.db.ownerUrl,
      "SELECT edit_window_hours AS hours, sync_reminder_time::text AS time FROM project WHERE id = $1",
      [P],
    );
    expect(row).toEqual({ hours: 3, time: "18:30:00" });
    const edge = await settings(tokens.projectAdmin, P, {
      edit_window_hours: 23,
      sync_reminder_time: "00:00",
    });
    expect(edge.json()).toEqual({
      ...DEFAULTS,
      edit_window_hours: 23,
      sync_reminder_time: "00:00",
    });
    expect((await settings(tokens.projectAdmin, P, DEFAULTS)).json()).toEqual(DEFAULTS);
  });

  test("Platform admin reads and changes any project", async () => {
    const res = await settings(tokens.platformAdmin, B.project, { mark_rest_on_shelf: true });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(withFlag(true));
    expect(await flagIn(B.project)).toBe(true);
    expect(await flagIn(P)).toBe(false);
    expect((await settings(tokens.platformAdmin, B.project)).json()).toEqual(withFlag(true));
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
    for (const body of [
      { mark_rest_on_shelf: "yes" },
      { other: true },
      { edit_window_hours: 24 },
      { edit_window_hours: -1 },
      { edit_window_hours: 1.5 },
      { sync_reminder_time: "7:00" },
      { sync_reminder_time: "24:00" },
      { sync_reminder_time: "19:00:00" },
    ]) {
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
        expect(await projectSettings.deviceSettings(tx, P)).toEqual({
          markRestOnShelf: false,
          editWindowHours: 0,
          syncReminderTime: "19:00",
          priceHint: false,
          messengerEnabled: false,
        });
        expect(await projectSettings.cancelReasons(tx, B.project)).toEqual([]);
      });
    } finally {
      await appDb.close();
    }
  });
});

function reasons(token: string, project = P, method = "GET", payload?: object, id?: string) {
  return h.app.inject({
    method: method as "GET",
    url: `${API}/projects/${project}/cancel-reasons${id ? `/${id}` : ""}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload } : {}),
  });
}

type Reason = { id: string; key: string; name: string; active: boolean };

const reasonsOf = async (project = P): Promise<Reason[]> =>
  (await reasons(tokens.platformAdmin, project)).json();

describe("cancellation reasons of a project", () => {
  test("a new project has the standard three, active first and by name", async () => {
    const res = await reasons(tokens.projectAdmin);
    expect(res.statusCode).toBe(200);
    expect(res.json().map((r: Reason) => [r.key, r.name, r.active])).toEqual([
      ["no_access", "No access", true],
      ["outlet_closed", "Outlet closed", true],
      ["started_by_mistake", "Started by mistake", true],
    ]);
  });

  test("the Project admin adds, renames, deactivates and returns a reason", async () => {
    const created = await reasons(tokens.projectAdmin, P, "POST", {
      key: "no_stock",
      name: "  No stock  ",
    });
    expect(created.statusCode).toBe(201);
    const reason: Reason = created.json();
    expect(reason).toMatchObject({ key: "no_stock", name: "No stock", active: true });

    const renamed = await reasons(
      tokens.projectAdmin,
      P,
      "PATCH",
      { name: "Out of stock" },
      reason.id,
    );
    expect(renamed.json()).toEqual({ ...reason, name: "Out of stock" });
    const off = await reasons(tokens.projectAdmin, P, "PATCH", { active: false }, reason.id);
    expect(off.json()).toEqual({ ...reason, name: "Out of stock", active: false });
    expect((await reasonsOf()).at(-1)).toEqual({ ...reason, name: "Out of stock", active: false });
    const same = await reasons(tokens.projectAdmin, P, "PATCH", {}, reason.id);
    expect(same.json().active).toBe(false);
    const on = await reasons(tokens.projectAdmin, P, "PATCH", { active: true }, reason.id);
    expect(on.json().active).toBe(true);
  });

  test("a taken key is 409, deactivated reasons included; another project may use it", async () => {
    const taken = await reasons(tokens.projectAdmin, P, "POST", { key: "no_access", name: "X" });
    expect(taken.statusCode).toBe(409);
    expect(taken.json().message).toMatch(/^body\/key /);
    const inB = await reasons(tokens.platformAdmin, B.project, "POST", {
      key: "no_stock",
      name: "B",
    });
    expect(inB.statusCode).toBe(201);
  });

  test("the last active reason cannot be deactivated", async () => {
    const project = B.project;
    const active = (await reasonsOf(project)).filter((r) => r.active);
    const [last, ...rest] = active;
    for (const r of rest) {
      const res = await reasons(tokens.platformAdmin, project, "PATCH", { active: false }, r.id);
      expect(res.statusCode).toBe(200);
    }
    const refused = await reasons(
      tokens.platformAdmin,
      project,
      "PATCH",
      { active: false },
      last?.id,
    );
    expect(refused.statusCode).toBe(409);
    expect(refused.json().message).toMatch(/^body\/active /);
    expect((await reasonsOf(project)).filter((r) => r.active).map((r) => r.id)).toEqual([last?.id]);
    // Renaming it is fine.
    const renamed = await reasons(
      tokens.platformAdmin,
      project,
      "PATCH",
      { name: "Only" },
      last?.id,
    );
    expect(renamed.statusCode).toBe(200);
  });

  test("a body off the contract is 400", async () => {
    for (const body of [
      { key: "Bad key", name: "X" },
      { key: "1st", name: "X" },
      { key: "ok", name: "   " },
      { key: "ok", name: "x".repeat(101) },
      { key: "ok" },
      { key: "ok", name: "X", active: false },
    ]) {
      const res = await reasons(tokens.projectAdmin, P, "POST", body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
    const [any] = await reasonsOf();
    for (const body of [{ key: "other" }, { name: "" }, { active: "no" }]) {
      const res = await reasons(tokens.projectAdmin, P, "PATCH", body, any?.id);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
  });

  test("observer and supervisor get 403; another tenant or an unknown reason — 404", async () => {
    const [any] = await reasonsOf();
    for (const token of [tokens.observer, tokens.supervisor]) {
      expect((await reasons(token)).statusCode).toBe(403);
      expect((await reasons(token, P, "POST", { key: "x", name: "X" })).statusCode).toBe(403);
      expect((await reasons(token, P, "PATCH", { name: "X" }, any?.id)).statusCode).toBe(403);
    }
    expect((await reasons(tokens.adminB)).statusCode).toBe(404);
    expect((await reasons(tokens.adminB, P, "POST", { key: "x", name: "X" })).statusCode).toBe(404);
    // A reason of project A through project B: not found there, nothing changes.
    const cross = await reasons(tokens.adminB, B.project, "PATCH", { name: "Hijacked" }, any?.id);
    expect(cross.statusCode).toBe(404);
    const unknown = "0a000000-0000-4000-8000-0000000000ff";
    expect(
      (await reasons(tokens.projectAdmin, P, "PATCH", { name: "X" }, unknown)).statusCode,
    ).toBe(404);
    expect((await reasonsOf()).find((r) => r.id === any?.id)?.name).toBe(any?.name);
    expect((await reasons(tokens.mobile)).statusCode).toBe(401);
  });
});
