// Users of a project over HTTP (task 4.2, ADR-0051): S4-2 without the import, the org structure
// and its subtree, role change and password reset ending sessions, an existing email (Г4), rights,
// isolation, and no password in the log. Against a migrated Postgres through sfa_app and
// sfa_platform.
import { type AppDatabase, createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, query } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import { orgStructure } from "./index.ts";

const ADMIN = SURFACES.admin.prefix;
const MOBILE = SURFACES.mobile.prefix;
const USERS_URL = `${ADMIN}/projects/${IDS.project}/users`;

/** Another client with its own project and Project admin: isolation (S4-8). */
const OTHER = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  admin: { id: "0d000000-0000-4000-8000-000000000001", email: "pa.other@example.test" },
};

let h: Harness;
let appDb: AppDatabase;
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
  appDb = createAppDatabase(h.db.appUrl);
  for (const [key, email] of [
    ["platform", USERS.platformAdmin.email],
    ["pa", USERS.projectAdmin.email],
    ["observer", USERS.observer.email],
    ["supervisor", USERS.supervisor.email],
    ["other", OTHER.admin.email],
  ] as const) {
    tokens[key] = (await adminLogin(email, PASSWORD)).access_token;
  }
});
afterAll(async () => {
  const log = h.sink.text;
  for (const password of passwords) expect(log).not.toContain(password);
  await appDb.close();
  await h.close();
});

async function adminLogin(email: string, password: string) {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password },
  });
  return { status: res.statusCode, ...res.json() };
}

async function mobileLogin(email: string, password: string, device = DEVICE) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/auth/login`,
    payload: { email, password, device },
  });
  return { status: res.statusCode, body: res.json() };
}

async function call(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  url: string,
  token: string | undefined = tokens.pa,
  payload?: object,
) {
  const res = await h.app.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload ? { payload } : {}),
  });
  const body = res.body ? res.json() : undefined;
  if (typeof body?.password === "string") passwords.add(body.password);
  return { status: res.statusCode, body, headers: res.headers };
}

let seq = 0;
/** Creates a user in the project through the API; returns the id and the shown password. */
async function createUser(
  role: string,
  extra: { supervisor_id?: string; email?: string; name?: string } = {},
) {
  seq += 1;
  const res = await call("POST", USERS_URL, tokens.pa, {
    email: extra.email ?? `user${seq}@example.test`,
    name: extra.name ?? `User ${seq}`,
    role,
    ...(extra.supervisor_id ? { supervisor_id: extra.supervisor_id } : {}),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { id: res.body.user.id as string, password: res.body.password as string, body: res.body };
}

const subtreeOf = (userId: string) =>
  appDb.withContext({ tenantId: IDS.tenant, projectId: IDS.project }, (tx) =>
    orgStructure.subtree(tx, IDS.project, userId),
  );

describe("S4-2 users and org structure", () => {
  test("a supervisor and a field worker under them; the shown password signs in to mobile", async () => {
    const supervisor = await createUser("supervisor", { email: "Boss@Example.test" });
    expect(supervisor.body).toMatchObject({
      existing: false,
      user: {
        email: "Boss@Example.test",
        role: "supervisor",
        supervisor_id: null,
        deactivated_at: null,
        upload_until: null,
      },
    });
    expect(supervisor.password).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{12}$/);

    const res = await call("POST", USERS_URL, tokens.pa, {
      email: "worker@example.test",
      name: "  Ewa Worker ",
      role: "field_worker",
      supervisor_id: supervisor.id,
    });
    expect(res.status).toBe(201);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.user).toMatchObject({ name: "Ewa Worker", supervisor_id: supervisor.id });

    const login = await mobileLogin("worker@example.test", res.body.password);
    expect(login.status).toBe(200);
    expect(login.body.project.id).toBe(IDS.project);
    // The password is stored only as a hash.
    const [row] = await query(h.db.ownerUrl, `SELECT password_hash FROM "user" WHERE id = $1`, [
      res.body.user.id,
    ]);
    expect(row?.password_hash).toMatch(/^\$argon2id\$/);
    expect(row?.password_hash).not.toContain(res.body.password);
    expect(h.sink.raw.some((l) => l.includes('"event":"auth.account_created"'))).toBe(true);
  });

  test("a supervisor from the user's own subtree is a cycle; three levels of subtree", async () => {
    const top = await createUser("supervisor");
    const mid = await createUser("supervisor", { supervisor_id: top.id });
    const worker = await createUser("field_worker", { supervisor_id: mid.id });

    expect((await subtreeOf(top.id)).sort()).toEqual([top.id, mid.id, worker.id].sort());
    expect((await subtreeOf(mid.id)).sort()).toEqual([mid.id, worker.id].sort());
    expect(await subtreeOf(worker.id)).toEqual([worker.id]);
    expect(await subtreeOf(USERS.observer.id)).toEqual([USERS.observer.id]);
    expect(await subtreeOf(OTHER.admin.id)).toEqual([]);

    for (const supervisor of [mid.id, top.id]) {
      const cycle = await call("PATCH", `${USERS_URL}/${top.id}`, tokens.pa, {
        supervisor_id: supervisor,
      });
      expect(cycle.status).toBe(409);
      expect(cycle.body.message).toMatch(/^body\/supervisor_id Cycle in the org structure/);
    }
    const [row] = await query(
      h.db.ownerUrl,
      "SELECT supervisor_id FROM project_membership WHERE user_id = $1",
      [top.id],
    );
    expect(row?.supervisor_id).toBeNull();
  });

  test("a supervisor must be a supervisor of this project and only mobile roles have one", async () => {
    const worker = await createUser("field_worker");
    const peer = await createUser("field_worker");
    for (const [payload, message] of [
      [{ supervisor_id: peer.id }, "Not a supervisor of this project"],
      [{ supervisor_id: OTHER.admin.id }, "Not a supervisor of this project"],
      [{ supervisor_id: USERS.supervisor.id, role: "observer" }, "Only a field worker"],
    ] as const) {
      const res = await call("PATCH", `${USERS_URL}/${worker.id}`, tokens.pa, payload);
      expect(res.status).toBe(400);
      expect(res.body.message).toContain(message);
    }
    const create = await call("POST", USERS_URL, tokens.pa, {
      email: "observer2@example.test",
      name: "Observer",
      role: "observer",
      supervisor_id: USERS.supervisor.id,
    });
    expect(create.status).toBe(400);
    // Nothing was created by a refused request.
    const rows = await query(h.db.ownerUrl, `SELECT 1 FROM "user" WHERE email = $1`, [
      "observer2@example.test",
    ]);
    expect(rows).toHaveLength(0);
  });

  test("S4-7: moving to another supervisor changes the subtrees; filters", async () => {
    const one = await createUser("supervisor");
    const two = await createUser("supervisor");
    const worker = await createUser("field_worker", { supervisor_id: one.id });
    const moved = await call("PATCH", `${USERS_URL}/${worker.id}`, tokens.pa, {
      supervisor_id: two.id,
    });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ user: { supervisor_id: two.id }, moved_reports: [] });
    expect(await subtreeOf(one.id)).toEqual([one.id]);
    expect((await subtreeOf(two.id)).sort()).toEqual([two.id, worker.id].sort());

    const team = await call("GET", `${USERS_URL}?supervisor_id=${two.id}`);
    expect(team.body.map((u: { id: string }) => u.id)).toEqual([worker.id]);
    const supervisors = await call("GET", `${USERS_URL}?role=supervisor`);
    expect(supervisors.body.every((u: { role: string }) => u.role === "supervisor")).toBe(true);
    expect(supervisors.body.map((u: { id: string }) => u.id)).toEqual(
      expect.arrayContaining([one.id, two.id, USERS.supervisor.id]),
    );
    const lonely = await call("GET", `${USERS_URL}?supervisor_id=none&role=field_worker`);
    expect(lonely.body.map((u: { id: string }) => u.id)).not.toContain(worker.id);
    expect(lonely.body.map((u: { id: string }) => u.id)).toContain(USERS.fieldWorker.id);
    const clear = await call("PATCH", `${USERS_URL}/${worker.id}`, tokens.pa, {
      supervisor_id: null,
    });
    expect(clear.body.user.supervisor_id).toBeNull();
    expect((await call("GET", `${USERS_URL}?supervisor_id=bad`)).status).toBe(400);
  });

  test("a demoted supervisor hands the direct reports to their own supervisor", async () => {
    const top = await createUser("supervisor");
    const mid = await createUser("supervisor", { supervisor_id: top.id });
    const a = await createUser("field_worker", { supervisor_id: mid.id });
    const b = await createUser("field_worker", { supervisor_id: mid.id });
    const res = await call("PATCH", `${USERS_URL}/${mid.id}`, tokens.pa, {
      role: "field_worker",
    });
    expect(res.status).toBe(200);
    expect(res.body.moved_reports).toEqual([a.id, b.id].sort());
    // ADR-0062 п. 8: the moved reports and the demoted supervisor, for `dim_user`.
    expect(await martEvents(h.db.ownerUrl, { mentions: b.id })).toContainEqual(
      expect.objectContaining({
        kind: "member_changed",
        payload: { user_ids: [a.id, b.id].sort() },
      }),
    );
    expect(await martEvents(h.db.ownerUrl, { mentions: mid.id })).toHaveLength(2);
    expect(res.body.user).toMatchObject({ role: "field_worker", supervisor_id: top.id });
    expect((await subtreeOf(top.id)).sort()).toEqual([top.id, mid.id, a.id, b.id].sort());

    // A top supervisor becoming an observer: the reports are left without a supervisor.
    const lead = await createUser("supervisor");
    const c = await createUser("field_worker", { supervisor_id: lead.id });
    const observer = await call("PATCH", `${USERS_URL}/${lead.id}`, tokens.pa, {
      role: "observer",
    });
    expect(observer.status).toBe(200);
    expect(observer.body).toMatchObject({
      user: { role: "observer", supervisor_id: null },
      moved_reports: [c.id],
    });
    const [row] = await query(
      h.db.ownerUrl,
      "SELECT supervisor_id FROM project_membership WHERE user_id = $1",
      [c.id],
    );
    expect(row?.supervisor_id).toBeNull();
  });

  test("a changed role ends the user's sessions; the name changes in place", async () => {
    const worker = await createUser("field_worker");
    const login = await mobileLogin(`user${seq}@example.test`, worker.password);
    expect(login.status).toBe(200);
    const res = await call("PATCH", `${USERS_URL}/${worker.id}`, tokens.pa, {
      role: "supervisor",
      name: "Renamed Worker",
    });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: "supervisor", name: "Renamed Worker" });
    const refresh = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/refresh`,
      payload: { refresh_token: login.body.refresh_token },
    });
    expect(refresh.statusCode).toBe(401);
    expect(
      h.sink.raw.some(
        (l) =>
          l.includes('"event":"auth.sessions_revoked"') && l.includes('"reason":"role_changed"'),
      ),
    ).toBe(true);
    // A new sign-in works and carries the new role: a supervisor also signs in to the admin app.
    expect((await mobileLogin(`user${seq}@example.test`, worker.password)).status).toBe(200);
    expect((await adminLogin(`user${seq}@example.test`, worker.password)).status).toBe(200);

    // Only the name: sessions stay.
    const signedIn = await mobileLogin(`user${seq}@example.test`, worker.password, {
      ...DEVICE,
      device_id: "rename-phone",
    });
    await call("PATCH", `${USERS_URL}/${worker.id}`, tokens.pa, { name: "Second Name" });
    const kept = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/refresh`,
      payload: { refresh_token: signedIn.body.refresh_token },
    });
    expect(kept.statusCode).toBe(200);
    // Added, role changed, renamed twice (the account change, ADR-0062 п. 9): one event each.
    const events = await martEvents(h.db.ownerUrl, { mentions: worker.id });
    expect(events).toHaveLength(4);
    expect(new Set(events.map((e) => JSON.stringify([e.kind, e.payload])))).toEqual(
      new Set([JSON.stringify(["member_changed", { user_ids: [worker.id] }])]),
    );
  });
});

describe("O.9 «can create orders»", () => {
  test("a field worker gets the flag on creation and by a change; other roles never", async () => {
    seq += 1;
    const created = await call("POST", USERS_URL, tokens.pa, {
      email: `orders${seq}@example.test`,
      name: "Order Taker",
      role: "field_worker",
      can_order: true,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.user.can_order).toBe(true);
    const id = created.body.user.id as string;
    const listed = await call("GET", USERS_URL);
    expect(listed.body.find((u: { id: string }) => u.id === id)?.can_order).toBe(true);

    const off = await call("PATCH", `${USERS_URL}/${id}`, tokens.pa, { can_order: false });
    expect(off.body.user.can_order).toBe(false);
    const on = await call("PATCH", `${USERS_URL}/${id}`, tokens.pa, { can_order: true });
    expect(on.body.user.can_order).toBe(true);

    // A supervisor does not create orders (ADR-0127 п. 3): the flag goes with the role.
    const promoted = await call("PATCH", `${USERS_URL}/${id}`, tokens.pa, { role: "supervisor" });
    expect(promoted.status).toBe(200);
    expect(promoted.body.user.can_order).toBe(false);
    const refused = await call("PATCH", `${USERS_URL}/${id}`, tokens.pa, { can_order: true });
    expect(refused.status).toBe(400);
    expect(refused.body.message).toMatch(/^body\/can_order /);

    const observer = await call("POST", USERS_URL, tokens.pa, {
      email: "orders-observer@example.test",
      name: "Observer",
      role: "observer",
      can_order: true,
    });
    expect(observer.status).toBe(400);
    expect(observer.body.message).toMatch(/^body\/can_order /);
    const rows = await query(h.db.ownerUrl, `SELECT 1 FROM "user" WHERE email = $1`, [
      "orders-observer@example.test",
    ]);
    expect(rows).toHaveLength(0);
  });

  test("a new user has no flag; a change of the flag alone is a membership change", async () => {
    const worker = await createUser("field_worker");
    expect(worker.body.user.can_order).toBe(false);
    const res = await call("PATCH", `${USERS_URL}/${worker.id}`, tokens.pa, { can_order: true });
    expect(res.status).toBe(200);
    const [row] = await query<{ can_order: boolean }>(
      h.db.ownerUrl,
      "SELECT can_order FROM project_membership WHERE project_id = $1 AND user_id = $2",
      [IDS.project, worker.id],
    );
    expect(row?.can_order).toBe(true);
  });
});

describe("S4-5 password reset, deactivation and devices", () => {
  test("reset: the old password and sessions stop working, the new password works", async () => {
    const worker = await createUser("field_worker");
    const email = `user${seq}@example.test`;
    const login = await mobileLogin(email, worker.password);
    const res = await call("POST", `${USERS_URL}/${worker.id}/reset-password`);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.password).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{12}$/);
    expect(res.body.password).not.toBe(worker.password);

    const refresh = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/refresh`,
      payload: { refresh_token: login.body.refresh_token },
    });
    expect(refresh.statusCode).toBe(401);
    expect((await mobileLogin(email, worker.password)).status).toBe(401);
    expect((await mobileLogin(email, res.body.password)).status).toBe(200);
    expect(h.sink.raw.some((l) => l.includes('"event":"auth.password_reset"'))).toBe(true);
  });

  test("S3-7 by API: devices, revoke, deactivate and reactivate", async () => {
    const worker = await createUser("field_worker");
    const email = `user${seq}@example.test`;
    const login = await mobileLogin(email, worker.password);
    const devices = await call("GET", `${USERS_URL}/${worker.id}/devices`);
    expect(devices.status).toBe(200);
    expect(devices.body).toEqual([
      expect.objectContaining({
        model: DEVICE.model,
        app_version: DEVICE.app_version,
        revoked_at: null,
      }),
    ]);
    const deviceId = devices.body[0].id;

    const revoke = await call("POST", `${USERS_URL}/${worker.id}/devices/${deviceId}/revoke`);
    expect(revoke.status).toBe(200);
    expect(revoke.body.revoked_at).not.toBeNull();
    const again = await call("POST", `${USERS_URL}/${worker.id}/devices/${deviceId}/revoke`);
    expect(again.body.revoked_at).toBe(revoke.body.revoked_at);
    const wiped = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/refresh`,
      payload: { refresh_token: login.body.refresh_token },
    });
    expect(wiped.statusCode).toBe(403);
    expect(wiped.json().code).toBe("device_revoked");
    const unknown = await call(
      "POST",
      `${USERS_URL}/${worker.id}/devices/0e000000-0000-4000-8000-000000000001/revoke`,
    );
    expect(unknown.status).toBe(404);

    const events = async () => (await martEvents(h.db.ownerUrl, { mentions: worker.id })).length;
    const before = await events();
    const off = await call("POST", `${USERS_URL}/${worker.id}/deactivate`);
    expect(off.status).toBe(200);
    expect(off.body.deactivated_at).not.toBeNull();
    expect(
      new Date(off.body.upload_until).getTime() - new Date(off.body.deactivated_at).getTime(),
    ).toBe(7 * 24 * 60 * 60 * 1000);
    expect((await mobileLogin(email, worker.password)).status).toBe(403);
    const listed = await call("GET", `${USERS_URL}?status=deactivated`);
    expect(listed.body.map((u: { id: string }) => u.id)).toContain(worker.id);

    const on = await call("POST", `${USERS_URL}/${worker.id}/reactivate`);
    expect(on.body).toMatchObject({ deactivated_at: null, upload_until: null });
    expect((await mobileLogin(email, worker.password)).status).toBe(200);
    const active = await call("GET", `${USERS_URL}?status=active`);
    expect(active.body.map((u: { id: string }) => u.id)).toContain(worker.id);
    expect(await events()).toBe(before + 2);
  });
});

describe("Г4 an existing email", () => {
  test("adds only the membership: name and password stay, no password in the answer", async () => {
    // An observer of the neighbouring project of the same client.
    const neighbour = await call(
      "POST",
      `${ADMIN}/projects/${IDS.otherProject}/users`,
      tokens.platform,
      {
        email: "auditor@example.test",
        name: "Audit Person",
        role: "observer",
      },
    );
    expect(neighbour.status).toBe(201);
    const res = await call("POST", USERS_URL, tokens.pa, {
      email: "AUDITOR@example.test",
      name: "Another Name",
      role: "observer",
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      existing: true,
      password: null,
      user: { id: neighbour.body.user.id, name: "Audit Person", email: "auditor@example.test" },
    });
    expect((await adminLogin("auditor@example.test", neighbour.body.password)).status).toBe(200);

    // The account is now in two projects: only Platform admin changes it (ADR-0051 п. 8).
    const userUrl = `${USERS_URL}/${neighbour.body.user.id}`;
    for (const [method, url, payload] of [
      ["PATCH", userUrl, { name: "X" }],
      ["POST", `${userUrl}/reset-password`, undefined],
      ["POST", `${userUrl}/deactivate`, undefined],
    ] as const) {
      const refused = await call(method, url, tokens.pa, payload);
      expect(refused.status).toBe(409);
      expect(refused.body.message).toMatch(/other projects: only Platform admin/);
    }
    const byPlatform = await call("PATCH", userUrl, tokens.platform, { name: "Audit Renamed" });
    expect(byPlatform.status).toBe(200);
    expect(byPlatform.body.user.name).toBe("Audit Renamed");
    // Devices are shown to the Project admin all the same.
    expect((await call("GET", `${userUrl}/devices`)).status).toBe(200);

    const twice = await call("POST", USERS_URL, tokens.pa, {
      email: "auditor@example.test",
      name: "Again",
      role: "observer",
    });
    expect(twice.status).toBe(409);
    expect(twice.body.message).toBe("This user is already a member of the project");
  });

  test("a field worker of another project, or into a mobile role, is refused without naming it", async () => {
    for (const [email, role] of [
      [USERS.fieldWorker.email, "observer"],
      [OTHER.admin.email, "field_worker"],
    ] as const) {
      const res = await call(
        "POST",
        `${ADMIN}/projects/${IDS.otherProject}/users`,
        tokens.platform,
        { email, name: "Someone", role },
      );
      expect(res.status).toBe(409);
      expect(res.body.message).toBe(
        "This user cannot get this role here: a field worker or supervisor is a member of exactly one project",
      );
      expect(JSON.stringify(res.body)).not.toMatch(/Merch|Other|Demo/);
    }
    // A Project admin elsewhere cannot become a field worker here either.
    const auditor = await call("GET", `${USERS_URL}?role=observer`);
    const id = auditor.body.find((u: { email: string }) => u.email === "auditor@example.test").id;
    const role = await call("PATCH", `${USERS_URL}/${id}`, tokens.platform, {
      role: "field_worker",
    });
    expect(role.status).toBe(409);
  });

  test("S4-8: a person of another client is added only by Platform admin; the name is not shown", async () => {
    const res = await call("POST", USERS_URL, tokens.pa, {
      email: OTHER.admin.email,
      name: "Guess",
      role: "observer",
    });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(
      "This email belongs to a user of another client: only Platform admin adds them",
    );
    expect(JSON.stringify(res.body)).not.toMatch(/Other Admin|Other Merch/);
    const members = await query(
      h.db.ownerUrl,
      "SELECT 1 FROM project_membership WHERE user_id = $1 AND project_id = $2",
      [OTHER.admin.id, IDS.project],
    );
    expect(members).toHaveLength(0);
    // A Platform admin account is not added by a Project admin either.
    const platform = await call("POST", USERS_URL, tokens.pa, {
      email: USERS.platformAdmin.email,
      name: "Guess",
      role: "observer",
    });
    expect(platform.status).toBe(409);

    const byPlatform = await call("POST", USERS_URL, tokens.platform, {
      email: OTHER.admin.email,
      name: "Guess",
      role: "observer",
    });
    expect(byPlatform.status).toBe(201);
    expect(byPlatform.body).toMatchObject({ existing: true, password: null });
    await call("DELETE", `${USERS_URL}/${OTHER.admin.id}`, tokens.platform);
  });

  test("an account without memberships gets a new password", async () => {
    await query(
      h.db.ownerUrl,
      `INSERT INTO "user" (email, name, password_hash) VALUES ('orphan@example.test', 'Orphan', NULL)`,
    );
    const res = await call("POST", USERS_URL, tokens.pa, {
      email: "orphan@example.test",
      name: "New Name",
      role: "field_worker",
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ existing: false, user: { name: "Orphan" } });
    expect((await mobileLogin("orphan@example.test", res.body.password)).status).toBe(200);
  });
});

describe("rights and isolation (S4-8)", () => {
  test("supervisor and observer — 403, another client — 404, no token — 401", async () => {
    const someone = `${USERS_URL}/${USERS.fieldWorker.id}`;
    for (const token of [tokens.supervisor, tokens.observer]) {
      for (const [method, url] of [
        ["GET", USERS_URL],
        ["POST", `${someone}/reset-password`],
        ["GET", `${someone}/devices`],
        ["DELETE", `${USERS_URL}/${USERS.observer.id}`],
      ] as const) {
        expect((await call(method, url, token)).status).toBe(403);
      }
    }
    expect((await call("GET", USERS_URL, tokens.other)).status).toBe(404);
    expect((await call("GET", USERS_URL, "")).status).toBe(401);
    expect((await call("GET", USERS_URL, tokens.platform)).status).toBe(200);
  });

  test("a user of another project or client is not found through this project", async () => {
    const otherAdmin = `${USERS_URL}/${OTHER.admin.id}`;
    for (const [method, url, payload] of [
      ["PATCH", otherAdmin, { name: "Hijack" }],
      ["POST", `${otherAdmin}/reset-password`, undefined],
      ["POST", `${otherAdmin}/deactivate`, undefined],
      ["GET", `${otherAdmin}/devices`, undefined],
      ["DELETE", otherAdmin, undefined],
    ] as const) {
      const res = await call(method, url, tokens.pa, payload);
      expect(res.status).toBe(404);
      expect(res.body.message).toBe("Not found");
    }
    const list = await call("GET", USERS_URL);
    const ids = list.body.map((u: { id: string }) => u.id);
    expect(ids).not.toContain(OTHER.admin.id);
    // The field worker of both projects of the client shows up in this one, the other client's admin
    // in none.
    expect(ids).toContain(USERS.twoProjects.id);
    const [name] = await query(h.db.ownerUrl, `SELECT name FROM "user" WHERE id = $1`, [
      OTHER.admin.id,
    ]);
    expect(name?.name).toBe("Other Admin");
    const otherList = await call("GET", `${ADMIN}/projects/${OTHER.project}/users`, tokens.other);
    expect(otherList.body.map((u: { id: string }) => u.id)).toEqual([OTHER.admin.id]);
  });

  test("own role, own deactivation and own removal — 409", async () => {
    const me = `${USERS_URL}/${USERS.projectAdmin.id}`;
    expect((await call("PATCH", me, tokens.pa, { role: "observer" })).status).toBe(409);
    expect((await call("POST", `${me}/deactivate`)).status).toBe(409);
    expect((await call("DELETE", me)).status).toBe(409);
    // The same role again is not a change.
    expect((await call("PATCH", me, tokens.pa, { role: "project_admin" })).status).toBe(200);
  });

  test("removal: an observer's membership goes, a field worker is deactivated instead", async () => {
    const observer = await createUser("observer");
    const login = await adminLogin(`user${seq}@example.test`, observer.password);
    expect(login.status).toBe(200);
    const removed = await call("DELETE", `${USERS_URL}/${observer.id}`);
    expect(removed.status).toBe(204);
    expect((await call("GET", `${USERS_URL}/${observer.id}/devices`)).status).toBe(404);
    // Added and removed: `dim_user` keeps the name with `is_member = false` (ADR-0062 п. 3).
    expect(await martEvents(h.db.ownerUrl, { mentions: observer.id })).toHaveLength(2);
    expect((await adminLogin(`user${seq}@example.test`, observer.password)).status).toBe(403);

    const worker = await createUser("field_worker");
    const refused = await call("DELETE", `${USERS_URL}/${worker.id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toBe("A field worker or supervisor is deactivated, not removed");
  });

  test("an unknown field and a bad email — 400", async () => {
    const extra = await call("POST", USERS_URL, tokens.pa, {
      email: "x@example.test",
      name: "X",
      role: "field_worker",
      password: "chosen-by-admin",
    });
    expect(extra.status).toBe(400);
    const email = await call("POST", USERS_URL, tokens.pa, {
      email: "not an email",
      name: "X",
      role: "field_worker",
    });
    expect(email.status).toBe(400);
    const platform = await call("POST", USERS_URL, tokens.pa, {
      email: "x@example.test",
      name: "X",
      role: "platform_admin",
    });
    expect(platform.status).toBe(400);
  });
});
