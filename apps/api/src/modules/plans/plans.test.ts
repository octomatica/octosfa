// Task 3.2 against a migrated Postgres: rules of the visit plan from the form and the file
// (S3-2, S3-P1), the expansion into planned visits of the window (ADR-0039), the assignment a rule
// makes, links of visits to the plan, the daily expansion, the plan of a day, access rules in code
// and RLS under sfa_app.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, pushEvents, query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;

const B = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  admin: { id: "0c000000-0000-4000-8000-0000000000b1", email: "pa-b@example.test" },
  outlet: "0e000000-0000-4000-8000-0000000000b1",
};

const O = {
  /** Warsaw, like the project. */
  one: "0e000000-0000-4000-8000-000000000001",
  two: "0e000000-0000-4000-8000-000000000002",
  inactive: "0e000000-0000-4000-8000-000000000003",
  /** New York: its «today» is behind the project's. */
  newYork: "0e000000-0000-4000-8000-000000000004",
  three: "0e000000-0000-4000-8000-000000000005",
};

async function seed(db: TestDatabase): Promise<void> {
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
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone, active) VALUES
       ($1, $6, $7, 'W-1', 'Warsaw one', 'Europe/Warsaw', true),
       ($2, $6, $7, 'W-2', 'Warsaw two', 'Europe/Warsaw', true),
       ($3, $6, $7, 'W-OFF', 'Closed', 'Europe/Warsaw', false),
       ($4, $6, $7, 'NY-1', 'New York', 'America/New_York', true),
       ($5, $6, $7, 'W-3', 'Warsaw three', 'Europe/Warsaw', true)`,
    [O.one, O.two, O.inactive, O.newYork, O.three, IDS.tenant, P],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
     VALUES ($1, $2, $3, 'W-1', 'B outlet', 'Europe/Berlin')`,
    [B.outlet, B.tenant, B.project],
  );
}

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "", adminB: "" };

async function token(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

// Thursday 2026-10-15, 10:00 in Warsaw.
async function signIn() {
  tokens.platformAdmin = await token(USERS.platformAdmin.email);
  tokens.projectAdmin = await token(USERS.projectAdmin.email);
  tokens.observer = await token(USERS.observer.email);
  tokens.supervisor = await token(USERS.supervisor.email);
  tokens.adminB = await token(B.admin.email);
}

/** Moves the API clock; access tokens expire, so everyone signs in again. */
async function advance(seconds: number) {
  h.advance(seconds);
  await signIn();
}

beforeAll(async () => {
  h = await harness(undefined, { seed, start: new Date("2026-10-15T08:00:00Z") });
  await signIn();
});
afterAll(() => h.close());

function call(
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  payload?: object,
  as = tokens.projectAdmin,
) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${as}` },
    ...(payload ? { payload } : {}),
  });
}

const csv = (lines: string[]) => Buffer.from(`${lines.join("\n")}\n`).toString("base64");
const importRules = (lines: string[], as?: string) =>
  call(
    "POST",
    `/projects/${P}/plan-rules/import`,
    { format: "csv", content_base64: csv(lines) },
    as,
  );

/** Planned visits of a pair: `date` and whether active, by date. */
async function planOf(userId: string, outletId: string) {
  return query<{ date: string; active: boolean; change_seq: string; rule_id: string }>(
    h.db.ownerUrl,
    `SELECT plan_date::text AS date, active, change_seq, rule_id FROM visit_plan
     WHERE user_id = $1 AND outlet_id = $2 ORDER BY plan_date`,
    [userId, outletId],
  );
}
const activeDates = async (userId: string, outletId: string) =>
  (await planOf(userId, outletId)).filter((r) => r.active).map((r) => r.date);

const maxSeq = async () =>
  Number(
    (
      await query<{ s: string }>(
        h.db.ownerUrl,
        "SELECT coalesce(max(change_seq), 0) AS s FROM visit_plan",
      )
    )[0]?.s,
  );

async function publish(templates: string[]) {
  const document = {
    schema_version: 1,
    currency: "EUR",
    templates: templates.map((key) => ({
      key,
      title: key,
      blocks: [
        {
          key: "b",
          title: "B",
          repeat: { mode: "single" },
          questions: [{ key: "q1", type: "boolean", label: "Q" }],
        },
      ],
    })),
  };
  const draft = await call("GET", `/projects/${P}/config-draft`);
  const saved = await call("PUT", `/projects/${P}/config-draft`, {
    revision: draft.json().revision,
    document,
  });
  expect(saved.statusCode).toBe(200);
  const res = await call("POST", `/projects/${P}/config-draft/publish`, {
    revision: saved.json().revision,
  });
  expect(res.statusCode).toBe(201);
  return res.json();
}

const W = USERS.fieldWorker.id;

describe("S3-2: a rule from the form", () => {
  let ruleId = "";

  test("plans its weekdays in the window and assigns the outlet", async () => {
    const res = await call("POST", `/projects/${P}/plan-rules`, {
      user_id: W,
      outlet_id: O.one,
      weekdays: [4, 1, 1],
      position: 2,
    });
    expect(res.statusCode).toBe(201);
    ruleId = res.json().id;
    expect(res.json()).toEqual({
      id: expect.any(String),
      user: { id: W, name: "fieldWorker" },
      outlet: { id: O.one, external_code: "W-1", name: "Warsaw one" },
      weekdays: [1, 4],
      cycle_weeks: 1,
      // Left out: today of the project.
      valid_from: "2026-10-15",
      valid_to: null,
      template_key: null,
      template_missing: false,
      position: 2,
      active: true,
      created_at: expect.any(String),
    });
    // Window: today (Thu 15th) … today + 7 (Thu 22nd).
    expect(await activeDates(W, O.one)).toEqual(["2026-10-15", "2026-10-19", "2026-10-22"]);
    // ADR-0062 п. 8: the days whose plan changed, in the transaction of the expansion.
    expect(await martEvents(h.db.ownerUrl, { kind: "plan_changed" })).toEqual([
      {
        kind: "plan_changed",
        project_id: P,
        payload: { dates: ["2026-10-15", "2026-10-19", "2026-10-22"] },
      },
    ]);
    // P-7: the plan of today changed — the worker's phones sync (ADR-0118).
    expect(await pushEvents(h.db.ownerUrl, { kind: "sync" })).toEqual([
      { kind: "sync", project_id: P, entity_id: null, recipients: [W] },
    ]);
    const assigned = await query(
      h.db.ownerUrl,
      "SELECT active FROM assignment WHERE user_id = $1 AND outlet_id = $2",
      [W, O.one],
    );
    expect(assigned).toEqual([{ active: true }]);
  });

  test("is listed with filters", async () => {
    const all = await call("GET", `/projects/${P}/plan-rules`);
    expect(all.statusCode).toBe(200);
    expect(all.json().total).toBe(1);
    const byUser = await call("GET", `/projects/${P}/plan-rules?user_id=${USERS.noPassword.id}`);
    expect(byUser.json()).toEqual({ total: 0, rules: [] });
    const byOutlet = await call("GET", `/projects/${P}/plan-rules?outlet_id=${O.one}&active=true`);
    expect(byOutlet.json().rules.map((r: { id: string }) => r.id)).toEqual([ruleId]);
  });

  test("a change moves the future plan; past days stay as they were", async () => {
    await advance(24 * 3600); // Friday 16th
    const before = await planOf(W, O.one);
    const syncs = (await pushEvents(h.db.ownerUrl, { kind: "sync" })).length;
    const res = await call("PATCH", `/projects/${P}/plan-rules/${ruleId}`, { weekdays: [2, 5] });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ weekdays: [2, 5], valid_from: "2026-10-15", position: 2 });
    const after = await planOf(W, O.one);
    // Thursday 15th is past: untouched, same change_seq.
    expect(after.find((r) => r.date === "2026-10-15")).toEqual(
      before.find((r) => r.date === "2026-10-15"),
    );
    expect(after.filter((r) => r.active).map((r) => r.date)).toEqual([
      "2026-10-15",
      "2026-10-16",
      "2026-10-20",
      "2026-10-23",
    ]);
    // Removed days are deactivated, not deleted: devices learn it by change_seq.
    expect(after.filter((r) => !r.active).map((r) => r.date)).toEqual(["2026-10-19", "2026-10-22"]);
    // Today (16th) is new in the plan.
    expect((await pushEvents(h.db.ownerUrl, { kind: "sync" })).length).toBe(syncs + 1);
  });

  test("a change without effect writes nothing", async () => {
    const seq = await maxSeq();
    const events = await martEvents(h.db.ownerUrl, { kind: "plan_changed" });
    const syncs = await pushEvents(h.db.ownerUrl, { kind: "sync" });
    const res = await call("PATCH", `/projects/${P}/plan-rules/${ruleId}`, { position: 2 });
    expect(res.statusCode).toBe(200);
    expect(await maxSeq()).toBe(seq);
    expect(await martEvents(h.db.ownerUrl, { kind: "plan_changed" })).toEqual(events);
    expect(await pushEvents(h.db.ownerUrl, { kind: "sync" })).toEqual(syncs);
  });

  test("a new position of today's visit wakes the worker's phones (ADR-0118)", async () => {
    const syncs = (await pushEvents(h.db.ownerUrl, { kind: "sync", recipient: W })).length;
    const res = await call("PATCH", `/projects/${P}/plan-rules/${ruleId}`, { position: 3 });
    expect(res.statusCode).toBe(200);
    expect((await pushEvents(h.db.ownerUrl, { kind: "sync", recipient: W })).length).toBe(
      syncs + 1,
    );
    expect(
      (await call("PATCH", `/projects/${P}/plan-rules/${ruleId}`, { position: 2 })).statusCode,
    ).toBe(200);
  });

  test("deactivation removes the future plan and keeps the assignment", async () => {
    const syncs = (await pushEvents(h.db.ownerUrl, { kind: "sync", recipient: W })).length;
    const res = await call("PATCH", `/projects/${P}/plan-rules/${ruleId}`, { active: false });
    expect(res.statusCode).toBe(200);
    expect(res.json().active).toBe(false);
    // Friday 16th is today: removed too; Thursday 15th is past.
    expect(await activeDates(W, O.one)).toEqual(["2026-10-15"]);
    expect((await pushEvents(h.db.ownerUrl, { kind: "sync", recipient: W })).length).toBe(
      syncs + 1,
    );
    const assigned = await query(
      h.db.ownerUrl,
      "SELECT active FROM assignment WHERE user_id = $1 AND outlet_id = $2",
      [W, O.one],
    );
    expect(assigned).toEqual([{ active: true }]);
  });

  test("a returned rule plans again; a cycle and an end date bound it", async () => {
    const back = await call("PATCH", `/projects/${P}/plan-rules/${ruleId}`, {
      active: true,
      weekdays: [1, 2, 3, 4, 5],
      cycle_weeks: 2,
      valid_from: "2026-10-12",
      valid_to: "2026-10-21",
    });
    expect(back.statusCode).toBe(200);
    // Week of the 12th is week 0, the week of the 19th is skipped.
    expect(await activeDates(W, O.one)).toEqual(["2026-10-15", "2026-10-16"]);
  });

  test("refuses fields with their path", async () => {
    const cases: [object, string][] = [
      [{ user_id: USERS.observer.id, outlet_id: O.two, weekdays: [1] }, "body/user_id"],
      [{ user_id: W, outlet_id: O.inactive, weekdays: [1] }, "body/outlet_id"],
      [{ user_id: W, outlet_id: B.outlet, weekdays: [1] }, "body/outlet_id"],
      [{ user_id: W, outlet_id: O.two, weekdays: [] }, "body/weekdays"],
      [{ user_id: W, outlet_id: O.two, weekdays: null }, "body/valid_from"],
      [
        {
          user_id: W,
          outlet_id: O.two,
          weekdays: [1],
          valid_from: "2026-10-20",
          valid_to: "2026-10-19",
        },
        "body/valid_to",
      ],
      [{ user_id: W, outlet_id: O.two, weekdays: [1], template_key: "nope" }, "body/template_key"],
    ];
    for (const [payload, path] of cases) {
      const res = await call("POST", `/projects/${P}/plan-rules`, payload);
      expect(res.statusCode, path).toBe(400);
      expect(res.json().message.startsWith(path), res.json().message).toBe(true);
    }
    const extra = await call("POST", `/projects/${P}/plan-rules`, {
      user_id: W,
      outlet_id: O.two,
      weekdays: [1],
      x: 1,
    });
    expect(extra.statusCode).toBe(400);
    const unknown = await call("PATCH", `/projects/${P}/plan-rules/${B.outlet}`, { position: 1 });
    expect(unknown.statusCode).toBe(404);
  });

  test("a one-off visit is planned on its date only", async () => {
    const res = await call("POST", `/projects/${P}/plan-rules`, {
      user_id: W,
      outlet_id: O.two,
      weekdays: null,
      valid_from: "2026-10-21",
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      weekdays: null,
      valid_from: "2026-10-21",
      valid_to: "2026-10-21",
    });
    expect(await activeDates(W, O.two)).toEqual(["2026-10-21"]);
  });

  test("a one-off visit turned into a repeating one does not end on its date", async () => {
    const created = await call("POST", `/projects/${P}/plan-rules`, {
      user_id: W,
      outlet_id: O.two,
      weekdays: null,
      valid_from: "2026-10-19",
    });
    const res = await call("PATCH", `/projects/${P}/plan-rules/${created.json().id}`, {
      weekdays: [1, 4],
    });
    expect(res.json()).toMatchObject({
      weekdays: [1, 4],
      valid_from: "2026-10-19",
      valid_to: null,
    });
    expect(await activeDates(W, O.two)).toEqual(["2026-10-19", "2026-10-21", "2026-10-22"]);
    await call("PATCH", `/projects/${P}/plan-rules/${created.json().id}`, { active: false });
    expect(await activeDates(W, O.two)).toEqual(["2026-10-21"]);
  });
});

describe("S3-P1: the rule file", () => {
  const header = "user_email,outlet_code,weekdays,cycle_weeks,date,template_key,position,note";

  test("rows with errors are listed, the others are imported and planned", async () => {
    await publish(["merch", "audit"]);
    const res = await importRules([
      header,
      "anna.field@EXAMPLE.test,W-3,Mon Wed,,,merch,1,ok",
      "anna.field@example.test,NOPE,1,,,,,unknown outlet",
      "observer@example.test,W-3,1,,,,,not a field worker",
      "anna.field@example.test,W-3,,,,,,no days",
      "anna.field@example.test,W-3,1,,,ghost,,unknown template",
      "anna.field@example.test,W-OFF,1,,,,,inactive outlet",
      "anna.field@example.test,W-3,1,,2026-10-20,,,both",
      "nopw@example.test,W-3,Fri,,,,,ok",
    ]);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      created: 2,
      deactivated: 0,
      unchanged: 0,
      errors: [
        { row: 3, column: "outlet_code", code: "unknown_outlet", message: expect.any(String) },
        { row: 4, column: "user_email", code: "not_field_worker", message: expect.any(String) },
        { row: 5, column: "weekdays", code: "required", message: expect.any(String) },
        { row: 6, column: "template_key", code: "unknown_template", message: expect.any(String) },
        { row: 7, column: "outlet_code", code: "inactive_outlet", message: expect.any(String) },
        { row: 8, column: "date", code: "weekdays_and_date", message: expect.any(String) },
      ],
    });
    // Friday 16th: Mon 19th and Wed 21st; Friday 16th and 23rd for the other worker.
    expect(await activeDates(W, O.three)).toEqual(["2026-10-19", "2026-10-21"]);
    expect(await activeDates(USERS.noPassword.id, O.three)).toEqual(["2026-10-16", "2026-10-23"]);
    const [row] = await query<{ template_key: string; position: number }>(
      h.db.ownerUrl,
      "SELECT template_key, position FROM visit_plan WHERE user_id = $1 AND outlet_id = $2 LIMIT 1",
      [W, O.three],
    );
    expect(row).toEqual({ template_key: "merch", position: 1 });
    const assigned = await query(
      h.db.ownerUrl,
      "SELECT user_id FROM assignment WHERE outlet_id = $1 AND active ORDER BY user_id",
      [O.three],
    );
    expect(assigned).toEqual([{ user_id: W }, { user_id: USERS.noPassword.id }]);
  });

  test("the same file again changes nothing", async () => {
    const seq = await maxSeq();
    const res = await importRules([
      header,
      "anna.field@example.test,W-3,1;3,1,,merch,1,",
      "nopw@example.test,W-3,friday,,,,,",
    ]);
    expect(res.json()).toEqual({ created: 0, deactivated: 0, unchanged: 2, errors: [] });
    expect(await maxSeq()).toBe(seq);
    const rules = await call("GET", `/projects/${P}/plan-rules?outlet_id=${O.three}&active=true`);
    expect(rules.json().total).toBe(2);
  });

  test("rows of a pair replace its rules; a pair with only inactive rows loses them", async () => {
    const res = await importRules([
      header,
      "anna.field@example.test,W-3,Tue,,,,,",
      "nopw@example.test,W-3,Fri,,,,,",
    ]);
    expect(res.json()).toMatchObject({ created: 1, deactivated: 1, unchanged: 1 });
    expect(await activeDates(W, O.three)).toEqual(["2026-10-20"]);

    const removed = await call("POST", `/projects/${P}/plan-rules/import`, {
      format: "csv",
      content_base64: csv([
        "user_email,outlet_code,weekdays,active",
        "nopw@example.test,W-3,Fri,false",
      ]),
    });
    expect(removed.json()).toMatchObject({ created: 0, deactivated: 1, unchanged: 0 });
    expect(await activeDates(USERS.noPassword.id, O.three)).toEqual([]);
  });

  test("a pair with a row in error keeps its rules; its good rows are added", async () => {
    const res = await importRules([
      header,
      "anna.field@example.test,W-3,Wed,,,,,would replace Tue",
      "anna.field@example.test,W-3,Thu,,,ghost,,unknown template",
      "anna.field@example.test,W-3,Funday,,,,,cannot be read",
    ]);
    expect(res.json()).toEqual({
      created: 1,
      deactivated: 0,
      unchanged: 0,
      errors: [
        expect.objectContaining({ row: 3, code: "unknown_template" }),
        expect.objectContaining({ row: 4, code: "invalid_weekdays" }),
      ],
    });
    expect(await activeDates(W, O.three)).toEqual(["2026-10-20", "2026-10-21"]);
    // Without errors the rows are the whole set again: Wed goes.
    const fixed = await importRules([header, "anna.field@example.test,W-3,Tue,,,,,"]);
    expect(fixed.json()).toMatchObject({ created: 0, deactivated: 1, unchanged: 1 });
    expect(await activeDates(W, O.three)).toEqual(["2026-10-20"]);
  });

  test("a file that cannot be read is refused as a whole", async () => {
    const res = await importRules(["user_email,weekdays", "anna.field@example.test,1"]);
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/outlet_code/);
  });
});

describe("planned visits", () => {
  test("an outlet behind the project's time zone starts its window on its own today", async () => {
    // 2026-10-16 23:30 UTC: Saturday 17th in Warsaw, still Friday 16th in New York.
    await advance(15.5 * 3600);
    const res = await call("POST", `/projects/${P}/plan-rules`, {
      user_id: W,
      outlet_id: O.newYork,
      weekdays: [1, 2, 3, 4, 5, 6, 7],
    });
    expect(res.statusCode).toBe(201);
    // valid_from is today of the project; New York gets its today (16th) only if valid; the window
    // runs to the project's today + 7 (24th).
    expect(res.json().valid_from).toBe("2026-10-17");
    const dates = await activeDates(W, O.newYork);
    expect(dates[0]).toBe("2026-10-17");
    expect(dates.at(-1)).toBe("2026-10-24");
  });

  test("the daily expansion adds the new last day and keeps the rest", async () => {
    await advance(24 * 3600); // Sunday 18th in Warsaw
    const seq = await maxSeq();
    const syncs = await pushEvents(h.db.ownerUrl, { kind: "sync" });
    expect(await h.plans.expandAll()).toBe(0);
    // Only a day a week ahead is new: no phone is woken.
    expect(await pushEvents(h.db.ownerUrl, { kind: "sync" })).toEqual(syncs);
    expect((await activeDates(W, O.newYork)).at(-1)).toBe("2026-10-25");
    expect(await maxSeq()).toBeGreaterThan(seq);
    const again = await maxSeq();
    expect(await h.plans.expandAll()).toBe(0);
    expect(await maxSeq()).toBe(again);
  });

  test("visits of a planned day are linked, and unlinked when the plan goes", async () => {
    const visit = "0f000000-0000-4000-8000-000000000001";
    await query(
      h.db.ownerUrl,
      `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key, status,
                          started_at, finished_at, local_date, device_time, received_at, content_hash)
       VALUES ($1, $2, $3, $4, $5, 1, 'merch', 'completed', now(), now(), '2026-10-18', now(), now(), 'h')`,
      [visit, IDS.tenant, P, W, O.two],
    );
    const linkOf = async () =>
      (
        await query<{ id: string | null }>(
          h.db.ownerUrl,
          "SELECT visit_plan_id AS id FROM visit WHERE id = $1",
          [visit],
        )
      )[0]?.id;
    const rule = await call("POST", `/projects/${P}/plan-rules`, {
      user_id: W,
      outlet_id: O.two,
      weekdays: [7],
    });
    expect(rule.statusCode).toBe(201);
    const [plan] = (await planOf(W, O.two)).filter((r) => r.date === "2026-10-18");
    const [planId] = await query<{ id: string }>(
      h.db.ownerUrl,
      "SELECT id FROM visit_plan WHERE user_id = $1 AND outlet_id = $2 AND plan_date = '2026-10-18'",
      [W, O.two],
    );
    expect(plan?.active).toBe(true);
    expect(await linkOf()).toBe(planId?.id);
    await call("PATCH", `/projects/${P}/plan-rules/${rule.json().id}`, { active: false });
    expect(await linkOf()).toBeNull();
  });

  test("the plan of a day: stored up to today + 7, a preview after that", async () => {
    const day = await call("GET", `/projects/${P}/plan?date=2026-10-20`);
    expect(day.statusCode).toBe(200);
    expect(day.json()).toMatchObject({ date: "2026-10-20", preview: false });
    expect(
      day.json().visits.map((v: { outlet: { external_code: string } }) => v.outlet.external_code),
      // Neither has a position: by outlet code.
    ).toEqual(["NY-1", "W-3"]);
    const mine = await call(
      "GET",
      `/projects/${P}/plan?date=2026-10-20&user_id=${USERS.noPassword.id}`,
    );
    expect(mine.json().visits).toEqual([]);
    // Sunday 18th + 7 = 25th; Tuesday 27th is a preview from the rules.
    const later = await call("GET", `/projects/${P}/plan?date=2026-10-27`);
    expect(later.json().preview).toBe(true);
    expect(later.json().visits).toEqual([
      expect.objectContaining({
        id: null,
        outlet: expect.objectContaining({ external_code: "NY-1" }),
        template_missing: false,
      }),
      expect.objectContaining({
        id: null,
        outlet: expect.objectContaining({ external_code: "W-3" }),
      }),
    ]);
  });

  test("a publication without a template the rules name warns and marks them", async () => {
    await importRules([
      "user_email,outlet_code,weekdays,template_key",
      "anna.field@example.test,W-1,Mon,audit",
    ]);
    const published = await publish(["merch"]);
    expect(published.plan_rules_without_template).toEqual([{ template_key: "audit", rules: 1 }]);
    const rules = await call("GET", `/projects/${P}/plan-rules?outlet_id=${O.one}&active=true`);
    expect(rules.json().rules).toEqual([
      expect.objectContaining({ template_key: "audit", template_missing: true }),
    ]);
    const day = await call("GET", `/projects/${P}/plan?date=2026-10-19`);
    expect(day.json().visits).toContainEqual(
      expect.objectContaining({ template_key: "audit", template_missing: true }),
    );
  });

  test("the daily expansion removes the plan of a deactivated outlet", async () => {
    // Sunday 18th: past days stay as they were, today and later go.
    const before = await activeDates(W, O.one);
    expect(before).toContain("2026-10-19");
    await query(h.db.ownerUrl, "UPDATE outlet SET active = false WHERE id = $1", [O.one]);
    try {
      expect(await h.plans.expandAll()).toBe(0);
      expect(await activeDates(W, O.one)).toEqual(before.filter((d) => d < "2026-10-18"));
    } finally {
      await query(h.db.ownerUrl, "UPDATE outlet SET active = true WHERE id = $1", [O.one]);
    }
  });
});

describe("access", () => {
  test("observer and supervisor — 403, another tenant's admin — 404, Platform admin works", async () => {
    for (const as of [tokens.observer, tokens.supervisor]) {
      expect((await call("GET", `/projects/${P}/plan-rules`, undefined, as)).statusCode).toBe(403);
      expect(
        (await call("GET", `/projects/${P}/plan?date=2026-10-20`, undefined, as)).statusCode,
      ).toBe(403);
      expect((await importRules(["user_email,outlet_code,weekdays"], as)).statusCode).toBe(403);
    }
    expect(
      (await call("GET", `/projects/${P}/plan-rules`, undefined, tokens.adminB)).statusCode,
    ).toBe(404);
    const platform = await call(
      "GET",
      `/projects/${P}/plan-rules`,
      undefined,
      tokens.platformAdmin,
    );
    expect(platform.statusCode).toBe(200);
    expect(platform.json().total).toBeGreaterThan(0);
  });

  test("RLS: another project sees none of the rules, and cannot change them", async () => {
    const own = await call("GET", `/projects/${B.project}/plan-rules`, undefined, tokens.adminB);
    expect(own.json()).toEqual({ total: 0, rules: [] });
    const [rule] = await query<{ id: string }>(
      h.db.ownerUrl,
      "SELECT id FROM visit_plan_rule LIMIT 1",
    );
    const res = await call(
      "PATCH",
      `/projects/${B.project}/plan-rules/${rule?.id}`,
      { position: 1 },
      tokens.adminB,
    );
    expect(res.statusCode).toBe(404);
    const day = await call(
      "GET",
      `/projects/${B.project}/plan?date=2026-10-20`,
      undefined,
      tokens.adminB,
    );
    expect(day.json().visits).toEqual([]);
  });
});

describe("visitPlans for visit acceptance", () => {
  test("finds the active planned visit of a day, and nothing for a day without one", async () => {
    const { visitPlans } = await import("./index.ts");
    const { createAppDatabase } = await import("@sfa/db");
    const db = createAppDatabase(h.db.appUrl);
    try {
      const [row] = await query<{ id: string; date: string }>(
        h.db.ownerUrl,
        "SELECT id, plan_date::text AS date FROM visit_plan WHERE outlet_id = $1 AND active LIMIT 1",
        [O.three],
      );
      const found = await db.withContext({ tenantId: IDS.tenant, projectId: P }, (tx) =>
        visitPlans.activePlanId(tx, { userId: W, outletId: O.three, date: row?.date ?? "" }),
      );
      expect(found).toBe(row?.id);
      const none = await db.withContext({ tenantId: IDS.tenant, projectId: P }, (tx) =>
        visitPlans.activePlanId(tx, { userId: W, outletId: O.three, date: "2027-01-01" }),
      );
      expect(none).toBeUndefined();
    } finally {
      await db.close();
    }
  });
});
