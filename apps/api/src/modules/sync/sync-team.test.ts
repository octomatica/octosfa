// S4-S1, S4-4, S4-7, S4-8 (task 4.8, ADR-0056): the supervisor's scope in the mobile pull against
// Postgres in a container — the team's outlets, plan and tasks, stream `team`, `team_status` with
// the day change, `scope_changed` on a transfer, a role change and a deactivation, a field worker's
// pull untouched, the time of the last pull, isolation and RLS.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { syncPlans } from "../plans/index.ts";
import { teamVisits } from "../visits/index.ts";
import { lastPulls, notePull } from "./repository.ts";
import { teamOf, withTeam } from "./service.ts";

const MOBILE = SURFACES.mobile.prefix;
const P = IDS.project;

/**
 * Project A: `supervisor` over the field worker, `sub` and `gone` (deactivated); `sub` — a
 * supervisor over `w2`; `other` reports to nobody.
 */
const PEOPLE = {
  sub: { id: "0c000000-0000-4000-8000-0000000000c1", email: "sub@example.test" },
  w2: { id: "0c000000-0000-4000-8000-0000000000c2", email: "w2@example.test" },
  gone: { id: "0c000000-0000-4000-8000-0000000000c3", email: "gone@example.test" },
  other: { id: "0c000000-0000-4000-8000-0000000000c4", email: "other@example.test" },
};

const OUT = {
  w2: "0d000000-0000-4000-8000-0000000000c2",
  own: "0d000000-0000-4000-8000-0000000000c5",
  other: "0d000000-0000-4000-8000-0000000000c4",
  planned: "0d000000-0000-4000-8000-0000000000c6",
};

const RULE = "0f100000-0000-4000-8000-0000000000c1";
const PRODUCT = "1b000000-0000-4000-8000-0000000000c1";
const LIST = "1c000000-0000-4000-8000-0000000000c1";
const TASK = {
  w2: "1a000000-0000-4000-8000-0000000000c2",
  other: "1a000000-0000-4000-8000-0000000000c4",
};
/** Today's completed visits of the field worker beside VISIT.worker (fixture, 09:00 UTC). */
const V = {
  planned: "0e000000-0000-4000-8000-0000000000c1",
  outside: "0e000000-0000-4000-8000-0000000000c2",
  cancelled: "0e000000-0000-4000-8000-0000000000c3",
};

async function seed(db: TestDatabase) {
  await seedVisits(db);
  const owner = (text: string, values: unknown[]) => query(db.ownerUrl, text, values);
  for (const [key, u] of Object.entries(PEOPLE)) {
    await owner(
      `INSERT INTO "user" (id, email, name, password_hash, deactivated_at)
       SELECT $1, $2, $3, password_hash, $4::timestamptz FROM "user" WHERE id = $5`,
      [u.id, u.email, key, key === "gone" ? "2026-10-01T00:00:00Z" : null, USERS.fieldWorker.id],
    );
  }
  const members: [string, string, string | null][] = [
    [PEOPLE.sub.id, "supervisor", USERS.supervisor.id],
    [PEOPLE.w2.id, "field_worker", PEOPLE.sub.id],
    [PEOPLE.gone.id, "field_worker", USERS.supervisor.id],
    [PEOPLE.other.id, "field_worker", null],
  ];
  for (const [user, role, supervisor] of members) {
    await owner(
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role, supervisor_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [IDS.tenant, P, user, role, supervisor],
    );
  }
  await owner("UPDATE project_membership SET supervisor_id = $1 WHERE user_id = $2", [
    USERS.supervisor.id,
    USERS.fieldWorker.id,
  ]);
  await owner(
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
     VALUES ($1, $5, $6, 'O-W2', 'W2 shop', 'Europe/Warsaw'),
            ($2, $5, $6, 'O-OWN', 'Own shop', 'Europe/Warsaw'),
            ($3, $5, $6, 'O-OTHER', 'Other shop', 'Europe/Warsaw'),
            ($4, $5, $6, 'O-PLAN', 'Planned shop', 'Europe/Warsaw')`,
    [OUT.w2, OUT.own, OUT.other, OUT.planned, IDS.tenant, P],
  );
  const assignments: [string, string][] = [
    [USERS.fieldWorker.id, OUTLET.a],
    [PEOPLE.w2.id, OUT.w2],
    [USERS.supervisor.id, OUT.own],
    [PEOPLE.other.id, OUT.other],
  ];
  for (const [user, outlet] of assignments) {
    await owner(
      `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
      [IDS.tenant, P, user, outlet],
    );
  }
  // The field worker's plan today: OUTLET.a and an outlet only through the plan; tomorrow — OUTLET.a.
  await owner(
    `INSERT INTO visit_plan_rule (id, tenant_id, project_id, user_id, outlet_id, weekdays, valid_from, valid_to)
     VALUES ($1, $2, $3, $4, $5, '{4}', '2026-10-15', '2026-10-15')`,
    [RULE, IDS.tenant, P, USERS.fieldWorker.id, OUTLET.a],
  );
  const plans: [string, string, string][] = [
    ["0f200000-0000-4000-8000-0000000000c1", OUTLET.a, "2026-10-15"],
    ["0f200000-0000-4000-8000-0000000000c2", OUT.planned, "2026-10-15"],
    ["0f200000-0000-4000-8000-0000000000c3", OUTLET.a, "2026-10-16"],
  ];
  for (const [id, outlet, date] of plans) {
    await owner(
      `INSERT INTO visit_plan (id, tenant_id, project_id, user_id, outlet_id, plan_date, rule_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, IDS.tenant, P, USERS.fieldWorker.id, outlet, date, RULE],
    );
  }
  // Today: one more completed visit by the plan, one outside the geofence started last, one cancelled.
  const visits: [string, string, string, string | null, boolean, string][] = [
    [V.planned, OUT.planned, "07:30", "0f200000-0000-4000-8000-0000000000c2", false, "completed"],
    [V.outside, OUTLET.a, "09:40", null, true, "completed"],
  ];
  for (const [id, outlet, time, plan, outside, status] of visits) {
    await owner(
      `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                          status, started_at, finished_at, local_date, device_time, content_hash,
                          visit_plan_id, outside_geofence)
       VALUES ($1::uuid, $2, $3, $4, $5, 1, 'slice1_visit', $6, '2026-10-15'::date + $7::time AT TIME ZONE 'UTC',
               '2026-10-15'::date + $7::time AT TIME ZONE 'UTC' + interval '20 minutes', '2026-10-15',
               '2026-10-15T10:00:00Z', $1::text, $8, $9)`,
      [id, IDS.tenant, P, USERS.fieldWorker.id, outlet, status, time, plan, outside],
    );
  }
  await owner(
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                        status, started_at, local_date, device_time, content_hash, cancel_reason_key,
                        cancelled_at)
     SELECT $1::uuid, $2, $3, $4, $5, 1, 'slice1_visit', 'cancelled', '2026-10-15T11:00:00Z', '2026-10-15',
            '2026-10-15T11:00:00Z', $1::text, key, '2026-10-15T11:00:00Z'
       FROM cancel_reason WHERE project_id = $3 LIMIT 1`,
    [V.cancelled, IDS.tenant, P, USERS.fieldWorker.id, OUTLET.a],
  );
  // A matrix list in the current config version, with assortment rows at the worker's, w2's and the
  // supervisor's own outlets.
  await owner(
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 2, $3, $4)`,
    [
      IDS.tenant,
      P,
      JSON.stringify({
        templates: [{ blocks: [{ repeat: { mode: "per_product", product_list: "core" } }] }],
      }),
      USERS.projectAdmin.id,
    ],
  );
  await owner(
    `UPDATE project SET current_config_version_id =
       (SELECT id FROM config_version WHERE project_id = $1 AND version = 2) WHERE id = $1`,
    [P],
  );
  await owner(
    `INSERT INTO product (id, tenant_id, project_id, external_code, name) VALUES ($1, $2, $3, 'P-1', 'Juice')`,
    [PRODUCT, IDS.tenant, P],
  );
  await owner(
    `INSERT INTO product_list (id, tenant_id, project_id, key, name, kind)
     VALUES ($1, $2, $3, 'core', 'Core', 'matrix')`,
    [LIST, IDS.tenant, P],
  );
  for (const outlet of [OUTLET.a, OUT.w2, OUT.own]) {
    await owner(
      `INSERT INTO outlet_assortment (tenant_id, project_id, list_id, outlet_id, product_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [IDS.tenant, P, LIST, outlet, PRODUCT],
    );
  }
  // Tasks set by the Project admin: to w2 (the supervisor's team) and to `other` (not the team).
  for (const [id, assignee, outlet] of [
    [TASK.w2, PEOPLE.w2.id, OUT.w2],
    [TASK.other, PEOPLE.other.id, OUT.other],
  ]) {
    await owner(
      `INSERT INTO visit_task (id, tenant_id, project_id, author_id, assignee_id, outlet_id, due_date, description)
       VALUES ($1, $2, $3, $4, $5, $6, '2026-10-15', 'Check the shelf')`,
      [id, IDS.tenant, P, USERS.projectAdmin.id, assignee, outlet],
    );
  }
}

let h: Harness;
/** The API clock: `h.advance` moves it, this follows. */
let clock = new Date("2026-10-15T08:00:00Z");
const advance = (seconds: number) => {
  h.advance(seconds);
  clock = new Date(clock.getTime() + seconds * 1000);
};
const owner = (text: string, values: unknown[]) => query(h.db.ownerUrl, text, values);
const tokens = { supervisor: "", worker: "", sub: "", w2: "", workerB: "" };

// Thursday 2026-10-15, 10:00 in Warsaw (the project's zone).
beforeAll(async () => {
  h = await harness(undefined, { seed, start: clock });
  tokens.supervisor = await mobileToken(h, USERS.supervisor.email);
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  tokens.sub = await mobileToken(h, PEOPLE.sub.email);
  tokens.w2 = await mobileToken(h, PEOPLE.w2.email);
  tokens.workerB = await mobileToken(h, B.worker.email);
});

afterAll(async () => {
  await h?.close();
});

type Stream = "outlets" | "plans" | "tasks" | "team" | "outlet_assortment";

interface Page<R = Record<string, unknown>> {
  records: R[];
  next_cursor: string | null;
  has_more: boolean;
  scope_changed: boolean;
}

/** A pull of an app that shows the team (`team: true`, ADR-0056 п. 1) unless `team` says otherwise. */
async function pull(token: string, streams: object = {}, project = P, team: boolean | null = true) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${project}/sync/pull`,
    headers: { authorization: `Bearer ${token}` },
    payload: team === null ? { streams } : { streams, team },
  });
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function page<R = Record<string, unknown>>(
  token: string,
  stream: Stream,
  cursor: string | null = null,
): Promise<Page<R>> {
  return (await pull(token, { [stream]: { cursor } })).streams[stream];
}

const ids = (p: Page) => p.records.map((r) => r.id).sort();
const sorted = (...xs: string[]) => [...xs].sort();

async function cursors(token: string) {
  const streams: Stream[] = ["outlets", "plans", "tasks", "team", "outlet_assortment"];
  const out: Partial<Record<Stream, string>> = {};
  for (const s of streams) {
    const p = await page(token, s);
    expect(p.has_more).toBe(false);
    out[s] = p.next_cursor as string;
  }
  return out as Record<Stream, string>;
}

async function scopeChanged(token: string, cs: Record<Stream, string>) {
  const out: Partial<Record<Stream, boolean>> = {};
  for (const [s, c] of Object.entries(cs) as [Stream, string][]) {
    out[s] = (await page(token, s, c)).scope_changed;
  }
  return out;
}

describe("S4-S1: the supervisor's scope", () => {
  test("stream `team`: the active subtree but themself, at any depth, sorted by id", async () => {
    const team = await page<{ id: string; name: string; role: string; supervisor_id: string }>(
      tokens.supervisor,
      "team",
    );
    expect(team.records).toEqual(
      [
        { id: USERS.fieldWorker.id, role: "field_worker", supervisor_id: USERS.supervisor.id },
        { id: PEOPLE.sub.id, name: "sub", role: "supervisor", supervisor_id: USERS.supervisor.id },
        { id: PEOPLE.w2.id, name: "w2", role: "field_worker", supervisor_id: PEOPLE.sub.id },
      ].map((m) => expect.objectContaining(m)),
    );
    expect(team.records.map((r) => r.id)).toEqual(team.records.map((r) => r.id).sort());
    // Nothing more after the last page.
    expect(await page(tokens.supervisor, "team", team.next_cursor)).toMatchObject({
      records: [],
      scope_changed: false,
    });
    // `sub` sees only their own part of the tree; a field worker has no team.
    expect(ids(await page(tokens.sub, "team"))).toEqual([PEOPLE.w2.id]);
    expect((await page(tokens.worker, "team")).records).toEqual([]);
  });

  test("`outlets` hold the team's outlets; `own` marks only the supervisor's own", async () => {
    const outlets = await page<{ id: string; own: boolean }>(tokens.supervisor, "outlets");
    expect(ids(outlets)).toEqual(sorted(OUTLET.a, OUT.w2, OUT.own, OUT.planned));
    expect(outlets.records.filter((o) => o.own).map((o) => o.id)).toEqual([OUT.own]);
    // The field worker: as before, everything own.
    const worker = await page<{ id: string; own: boolean }>(tokens.worker, "outlets");
    expect(ids(worker)).toEqual(sorted(OUTLET.a, OUT.planned));
    expect(worker.records.every((o) => o.own)).toBe(true);
  });

  test("`plans` hold the team's planned visits with `user_id`", async () => {
    const plans = await page<{ user_id: string; outlet_id: string; date: string }>(
      tokens.supervisor,
      "plans",
    );
    expect(plans.records).toHaveLength(3);
    expect(plans.records.every((p) => p.user_id === USERS.fieldWorker.id)).toBe(true);
    const worker = await page<{ user_id: string }>(tokens.worker, "plans");
    expect(worker.records).toHaveLength(3);
    expect(await page(tokens.w2, "plans")).toMatchObject({ records: [] });
  });

  test("`tasks` hold the team's tasks set by anyone, not those of others", async () => {
    const tasks = await page(tokens.supervisor, "tasks");
    expect(ids(tasks)).toEqual([TASK.w2]);
    expect(ids(await page(tokens.sub, "tasks"))).toEqual([TASK.w2]);
    expect(ids(await page(tokens.w2, "tasks"))).toEqual([TASK.w2]);
    expect(ids(await page(tokens.worker, "tasks"))).toEqual([]);
  });

  test("`outlet_assortment` holds only the supervisor's own outlets", async () => {
    const rows = await page<{ outlet_id: string }>(tokens.supervisor, "outlet_assortment");
    expect(rows.records.map((r) => r.outlet_id)).toEqual([OUT.own]);
    const worker = await page<{ outlet_id: string }>(tokens.worker, "outlet_assortment");
    expect(worker.records.map((r) => r.outlet_id)).toEqual([OUTLET.a]);
  });

  test("an outlet of the team becoming the supervisor's own gives `scope_changed`", async () => {
    const before = await page(tokens.supervisor, "outlets");
    await owner(
      `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
      [IDS.tenant, P, USERS.supervisor.id, OUTLET.a],
    );
    expect((await page(tokens.supervisor, "outlets", before.next_cursor)).scope_changed).toBe(true);
    const after = await page<{ id: string; own: boolean }>(tokens.supervisor, "outlets");
    expect(after.records.find((o) => o.id === OUTLET.a)?.own).toBe(true);
    await owner("UPDATE assignment SET active = false WHERE user_id = $1 AND outlet_id = $2", [
      USERS.supervisor.id,
      OUTLET.a,
    ]);
    expect((await page(tokens.supervisor, "outlets", after.next_cursor)).scope_changed).toBe(true);
    const back = await page<{ id: string; own: boolean }>(tokens.supervisor, "outlets");
    expect(back.records.find((o) => o.id === OUTLET.a)?.own).toBe(false);
  });

  test("an app without `team: true` keeps the supervisor's own scope", async () => {
    const own = async (stream: Stream) =>
      (await pull(tokens.supervisor, { [stream]: { cursor: null } }, P, null)).streams[stream];
    expect(ids(await own("outlets"))).toEqual([OUT.own]);
    expect((await own("plans")).records).toEqual([]);
    expect((await own("tasks")).records).toEqual([]);
    expect((await own("team")).records).toEqual([]);
    expect(await pull(tokens.supervisor, {}, P, null)).not.toHaveProperty("team_status");
    expect(await pull(tokens.supervisor, {}, P, false)).not.toHaveProperty("team_status");
    // A cursor of the team scope does not fit the own scope.
    const teamCursor = (await page(tokens.supervisor, "outlets")).next_cursor;
    const res = await pull(tokens.supervisor, { outlets: { cursor: teamCursor } }, P, null);
    expect(res.streams.outlets.scope_changed).toBe(true);
  });

  test("a transfer, a role change and a deactivation change the scope; a field worker's pull does not change", async () => {
    const sup = await cursors(tokens.supervisor);
    const worker = await cursors(tokens.worker);
    const unchanged = {
      outlets: false,
      plans: false,
      tasks: false,
      team: false,
      outlet_assortment: false,
    };
    expect(await scopeChanged(tokens.supervisor, sup)).toEqual(unchanged);

    // S4-7: w2 moves from `sub` to nobody — out of the supervisor's team.
    await owner("UPDATE project_membership SET supervisor_id = NULL WHERE user_id = $1", [
      PEOPLE.w2.id,
    ]);
    // The SKU of `outlet_assortment` are only of the supervisor's own outlets: not this scope.
    expect(await scopeChanged(tokens.supervisor, sup)).toEqual({
      outlets: true,
      plans: true,
      tasks: true,
      team: true,
      outlet_assortment: false,
    });
    expect(await scopeChanged(tokens.worker, worker)).toEqual(unchanged);
    expect(ids(await page(tokens.supervisor, "team"))).toEqual(
      sorted(USERS.fieldWorker.id, PEOPLE.sub.id),
    );
    expect(ids(await page(tokens.supervisor, "outlets"))).not.toContain(OUT.w2);
    // Open tasks stay with w2.
    expect(ids(await page(tokens.supervisor, "tasks"))).toEqual([]);
    expect(ids(await page(tokens.w2, "tasks"))).toEqual([TASK.w2]);

    // A role change of a team member changes the stream `team` only.
    const moved = await cursors(tokens.supervisor);
    await owner("UPDATE project_membership SET role = 'field_worker' WHERE user_id = $1", [
      PEOPLE.sub.id,
    ]);
    expect(await scopeChanged(tokens.supervisor, moved)).toEqual({ ...unchanged, team: true });

    // A deactivation takes the member out of the team.
    const roled = await cursors(tokens.supervisor);
    await owner('UPDATE "user" SET deactivated_at = now() WHERE id = $1', [PEOPLE.sub.id]);
    expect(await scopeChanged(tokens.supervisor, roled)).toEqual({
      outlets: true,
      plans: true,
      tasks: true,
      team: true,
      outlet_assortment: false,
    });
    expect(ids(await page(tokens.supervisor, "team"))).toEqual([USERS.fieldWorker.id]);
    expect(await scopeChanged(tokens.worker, worker)).toEqual(unchanged);

    // Back as it was, for the tests below.
    await owner('UPDATE "user" SET deactivated_at = NULL WHERE id = $1', [PEOPLE.sub.id]);
    await owner("UPDATE project_membership SET role = 'supervisor' WHERE user_id = $1", [
      PEOPLE.sub.id,
    ]);
    await owner("UPDATE project_membership SET supervisor_id = $1 WHERE user_id = $2", [
      PEOPLE.sub.id,
      PEOPLE.w2.id,
    ]);
  });

  test("a field worker gets no `team_status`; a supervisor gets it on every pull", async () => {
    expect(await pull(tokens.worker)).not.toHaveProperty("team_status");
    const sup = await pull(tokens.supervisor);
    expect(sup.team_status.members.map((m: { user_id: string }) => m.user_id)).toEqual(
      ids(await page(tokens.supervisor, "team")),
    );
  });
});

describe("S4-4: team_status", () => {
  test("planned, done, outside the geofence, the last visit and the last sync of today", async () => {
    await pull(tokens.worker);
    const workerSync = clock;
    advance(60);
    const status = (await pull(tokens.supervisor)).team_status;
    expect(status.computed_at).toBe(clock.toISOString());
    expect(status.date).toBe("2026-10-15");
    const worker = status.members.find(
      (m: { user_id: string }) => m.user_id === USERS.fieldWorker.id,
    );
    expect(worker).toEqual({
      user_id: USERS.fieldWorker.id,
      // OUTLET.a and the outlet only through the plan; tomorrow's not counted.
      planned: 2,
      // VISIT.worker (fixture), V.planned and V.outside; the cancelled one is not counted.
      planned_done: 1,
      completed: 3,
      outside_geofence: 1,
      last_visit: {
        outlet_id: OUTLET.a,
        outlet_name: "Outlet",
        started_at: "2026-10-15T09:40:00.000Z",
        finished_at: "2026-10-15T10:00:00.000Z",
      },
      last_sync_at: workerSync.toISOString(),
    });
    const w2 = status.members.find((m: { user_id: string }) => m.user_id === PEOPLE.w2.id);
    expect(w2).toMatchObject({ planned: 0, completed: 0, last_visit: null });
  });

  test("the time of the last pull only moves forward", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const ctx = { tenantId: IDS.tenant, projectId: P, userId: PEOPLE.w2.id };
      await appDb.withContext(ctx, (tx) => notePull(tx, ctx, new Date("2026-10-15T12:00:00Z")));
      await appDb.withContext(ctx, (tx) => notePull(tx, ctx, new Date("2026-10-15T11:00:00Z")));
      const pulls = await appDb.withContext(ctx, (tx) => lastPulls(tx, [PEOPLE.w2.id]));
      expect(pulls.get(PEOPLE.w2.id)?.toISOString()).toBe("2026-10-15T12:00:00.000Z");
    } finally {
      await appDb.close();
    }
  });
});

describe("S4-8: isolation", () => {
  test("another project's people never come; RLS alone hides their visits, plans and pulls", async () => {
    await pull(tokens.workerB, {}, B.project);
    const status = (await pull(tokens.supervisor, { team: { cursor: null } })).team_status;
    expect(status.members.map((m: { user_id: string }) => m.user_id)).not.toContain(B.worker.id);
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      // The context of project A with B's worker id: as if the check in code had a bug.
      const asA = { tenantId: IDS.tenant, projectId: P, userId: B.worker.id };
      await appDb.withContext(asA, async (tx) => {
        expect((await teamVisits.day(tx, [B.worker.id], "2026-10-16")).size).toBe(0);
        expect((await syncPlans.plannedOn(tx, [B.worker.id], "2026-10-15", [])).size).toBe(0);
        expect((await lastPulls(tx, [B.worker.id])).size).toBe(0);
      });
      // In B's own context the same reads see B's rows.
      const asB = { tenantId: B.tenant, projectId: B.project, userId: B.worker.id };
      await appDb.withContext(asB, async (tx) => {
        expect(
          (await teamVisits.day(tx, [B.worker.id], "2026-10-16")).get(B.worker.id),
        ).toMatchObject({ completed: 1, lastVisit: { outletId: OUTLET.b } });
        expect((await lastPulls(tx, [B.worker.id])).size).toBe(1);
      });
    } finally {
      await appDb.close();
    }
  });
});

describe("fingerprints", () => {
  test("without a team the scope stays as it was; any team gives another", () => {
    expect(withTeam(42, [])).toBe(42);
    expect(withTeam(42, ["b", "a"])).toBe(withTeam(42, ["a", "b"]));
    expect(withTeam(42, ["a"])).not.toBe(42);
    expect(withTeam(42, ["a"])).not.toBe(withTeam(42, ["a", "b"]));
    expect(withTeam("1:2", [])).not.toBe(withTeam("1:2", ["a"]));
  });

  test("the team leaves out the user, the deactivated and members outside the subtree", () => {
    const m = (id: string, over = {}) => ({
      id,
      name: id,
      role: "field_worker" as const,
      supervisorId: null,
      deactivated: false,
      ...over,
    });
    const team = teamOf(
      "s",
      ["s", "b", "a", "d"],
      [m("s", { role: "supervisor" }), m("b"), m("a"), m("c"), m("d", { deactivated: true })],
    );
    expect(team.map((t) => [t.id, t.changeSeq])).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });
});

// Last: the clock does not go back.
describe("S4-4: the day change", () => {
  test("the next day counts the next day", async () => {
    advance(24 * 3600);
    tokens.supervisor = await mobileToken(h, USERS.supervisor.email);
    const status = (await pull(tokens.supervisor)).team_status;
    expect(status.date).toBe("2026-10-16");
    const worker = status.members.find(
      (m: { user_id: string }) => m.user_id === USERS.fieldWorker.id,
    );
    // One planned visit on the 16th; VISIT.workerNextDay of the fixture is not linked to it.
    expect(worker).toMatchObject({
      planned: 1,
      planned_done: 0,
      completed: 1,
      outside_geofence: 0,
    });
    expect(worker.last_visit).toMatchObject({ started_at: "2026-10-16T09:00:00.000Z" });
  });
});
