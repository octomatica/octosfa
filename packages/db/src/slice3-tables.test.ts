// Tables of slice 3 (task 3.1, ADR-0036): `change_seq` of planned visits; the standard
// cancellation reasons of new and existing projects; checks of plan rules, planned visits, the new
// visit fields and project settings; keys that keep plan links and reasons inside their project.
// Isolation and grants are covered table by table in isolation.test.ts and platform.test.ts.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import {
  A,
  A_ROWS,
  A2,
  A2_OUTLET,
  B,
  createDatabase,
  MIGRATIONS_TIMEOUT,
  migratedDatabase,
  ownerQuery,
  rejectionCode,
  seedFile,
} from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";
import { migrationsFolder, runMigrations, runSqlFile } from "./migrate.ts";
import { createPlatformDatabase } from "./platform.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
const platform = createPlatformDatabase(db.platformUrl);
afterAll(async () => {
  await app.close();
  await platform.close();
});

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: A.user };
const inA = (statement: ReturnType<typeof sql>) =>
  app.withContext(ctxA, (tx) => tx.execute(statement));

/** Rows of gate/seed.sql. */
const ROWS = {
  rule: "0a000000-0000-4000-8000-000000000061",
  plan: "0a000000-0000-4000-8000-000000000062",
  cancelledVisit: "0a000000-0000-4000-8000-000000000063",
  a2Plan: "0a000000-0000-4000-8000-000000000072",
};
const STANDARD_REASONS = ["no_access", "outlet_closed", "started_by_mistake"];
const reasonsOf = async (projectId: string) =>
  (
    await q<{ key: string }>(
      "SELECT key FROM cancel_reason WHERE project_id = $1 AND active ORDER BY key",
      [projectId],
    )
  ).map((r) => r.key);

let day = 0;
/** A new rule of project A; every call plans a later day so plans never collide. */
async function newRule() {
  day += 1;
  const rows = await inA(sql`INSERT INTO visit_plan_rule
      (tenant_id, project_id, user_id, outlet_id, weekdays, valid_from)
    VALUES (${A.tenant}, ${A.project}, ${A.user}, ${A_ROWS.outlet}, '{1,3}', '2027-01-01')
    RETURNING id`);
  return String(rows.rows[0]?.id);
}
async function newPlan(ruleId: string) {
  day += 1;
  const date = `2027-02-${String(day).padStart(2, "0")}`;
  const rows = await inA(sql`INSERT INTO visit_plan
      (tenant_id, project_id, user_id, outlet_id, plan_date, rule_id)
    VALUES (${A.tenant}, ${A.project}, ${A.user}, ${A_ROWS.outlet}, ${date}, ${ruleId})
    RETURNING id, change_seq`);
  const row = rows.rows[0];
  return { id: String(row?.id), seq: Number(row?.change_seq), date };
}
const seqOf = async (id: string) =>
  Number(
    (await q<{ s: string }>("SELECT change_seq AS s FROM visit_plan WHERE id = $1", [id]))[0]?.s,
  );

describe("change_seq of planned visits (RFC-1, stream `plans`)", () => {
  test("every insert takes the next value of the shared sequence", async () => {
    const rule = await newRule();
    const first = await newPlan(rule);
    const second = await newPlan(rule);
    expect(second.seq).toBeGreaterThan(first.seq);
  });

  test("a deactivation grows it, an unchanged update keeps it", async () => {
    const plan = await newPlan(await newRule());
    await inA(sql`UPDATE visit_plan SET active = false, updated_at = now() WHERE id = ${plan.id}`);
    const after = await seqOf(plan.id);
    expect(after).toBeGreaterThan(plan.seq);
    await inA(sql`UPDATE visit_plan SET active = false WHERE id = ${plan.id}`);
    expect(await seqOf(plan.id)).toBe(after);
  });

  test("rules and reasons are not synchronised: no change_seq column", async () => {
    const rows = await q<{ table: string }>(
      `SELECT table_name AS table FROM information_schema.columns
        WHERE column_name = 'change_seq' AND table_name IN ('visit_plan_rule', 'cancel_reason')`,
    );
    expect(rows).toEqual([]);
  });
});

describe("standard cancellation reasons (ADR-0034 п. 4)", () => {
  test("every seeded project has them", async () => {
    for (const project of [A.project, A2.project, B.project])
      expect(await reasonsOf(project)).toEqual(STANDARD_REASONS);
  });

  test("a project created by sfa_platform gets them, with names", async () => {
    const id = await platform.transaction(async (tx) => {
      const rows = await tx.execute<{ id: string }>(
        sql`INSERT INTO project (tenant_id, name, timezone)
            VALUES (${B.tenant}, 'With reasons', 'Europe/Berlin') RETURNING id`,
      );
      return rows.rows[0]?.id;
    });
    const rows = await q<{ key: string; name: string; tenant_id: string }>(
      "SELECT key, name, tenant_id FROM cancel_reason WHERE project_id = $1 ORDER BY key",
      [id],
    );
    expect(rows).toEqual([
      { key: "no_access", name: "No access", tenant_id: B.tenant },
      { key: "outlet_closed", name: "Outlet closed", tenant_id: B.tenant },
      { key: "started_by_mistake", name: "Started by mistake", tenant_id: B.tenant },
    ]);
  });

  test(
    "migration 0018 gives them to projects that existed before it",
    async () => {
      const tmp = mkdtempSync(join(tmpdir(), "sfa-slice3-"));
      try {
        const before = join(tmp, "before");
        cpSync(migrationsFolder, before, { recursive: true });
        const journalFile = join(before, "meta", "_journal.json");
        const journal = JSON.parse(readFileSync(journalFile, "utf8"));
        const at = journal.entries.findIndex((e: { tag: string }) => e.tag === "0018_slice3_rls");
        expect(at).toBeGreaterThan(0);
        journal.entries = journal.entries.slice(0, at);
        writeFileSync(journalFile, JSON.stringify(journal));
        const seed = readFileSync(seedFile, "utf8");
        const cut = seed.indexOf("\n-- Slice 3");
        expect(cut).toBeGreaterThan(0);
        const seedBefore = join(tmp, "seed-before.sql");
        writeFileSync(seedBefore, seed.slice(0, cut));

        const ownerUrl = await createDatabase();
        await runMigrations(ownerUrl, before);
        await runSqlFile(ownerUrl, seedBefore);
        expect(await ownerQuery(ownerUrl, "SELECT 1 FROM cancel_reason")).toEqual([]);
        await runMigrations(ownerUrl);
        const rows = await ownerQuery<{ project_id: string; n: number }>(
          ownerUrl,
          "SELECT project_id, count(*)::int AS n FROM cancel_reason GROUP BY 1 ORDER BY 1",
        );
        expect(rows).toEqual(
          [A.project, A2.project, B.project].sort().map((project_id) => ({ project_id, n: 3 })),
        );
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    },
    MIGRATIONS_TIMEOUT,
  );

  test("keys are snake_case and unique in the project; names are not blank", async () => {
    const add = (key: string, name = "Reason") =>
      rejectionCode(
        inA(sql`INSERT INTO cancel_reason (tenant_id, project_id, key, name)
          VALUES (${A.tenant}, ${A.project}, ${key}, ${name})`),
      );
    expect(await add("Outlet closed")).toBe("23514");
    expect(await add("1st")).toBe("23514");
    expect(await add("rain", "  ")).toBe("23514");
    expect(await add("outlet_closed")).toBe("23505");
  });
});

describe("plan rules (ADR-0036 п. 3)", () => {
  const rule = (weekdays: string | null, extra = sql``) =>
    inA(sql`INSERT INTO visit_plan_rule
        (tenant_id, project_id, user_id, outlet_id, weekdays, valid_from, valid_to, cycle_weeks ${extra})
      VALUES (${A.tenant}, ${A.project}, ${A.user}, ${A_ROWS.outlet}, ${weekdays}::smallint[],
        '2027-01-04', ${weekdays === null ? "2027-01-04" : null}::date, 1)`);

  test.each([["{1}"], ["{1,2,3,4,5,6,7}"], ["{2,4}"], [null]])(
    "weekdays %s are accepted",
    async (weekdays) => {
      await rule(weekdays);
    },
  );

  test.each([
    ["{}"],
    ["{0}"],
    ["{8}"],
    ["{1,1}"],
    ["{3,1}"],
    ["{1,NULL}"],
    ["{{1},{2}}"],
    ["{1,2,3,4,5,6,7,7}"],
  ])("weekdays %s are rejected", async (weekdays) => {
    expect(await rejectionCode(rule(weekdays))).toBe("23514");
  });

  test("a one-off rule is a single day; dates, cycle and position are checked", async () => {
    const insert = (cols: ReturnType<typeof sql>, values: ReturnType<typeof sql>) =>
      rejectionCode(
        inA(sql`INSERT INTO visit_plan_rule (tenant_id, project_id, user_id, outlet_id, ${cols})
          VALUES (${A.tenant}, ${A.project}, ${A.user}, ${A_ROWS.outlet}, ${values})`),
      );
    expect(await insert(sql`valid_from`, sql`'2027-01-04'`)).toBe("23514");
    expect(await insert(sql`valid_from, valid_to`, sql`'2027-01-04', '2027-01-05'`)).toBe("23514");
    expect(
      await insert(sql`weekdays, valid_from, valid_to`, sql`'{1}', '2027-01-04', '2027-01-03'`),
    ).toBe("23514");
    for (const cycle of [0, 53])
      expect(
        await insert(sql`weekdays, valid_from, cycle_weeks`, sql`'{1}', '2027-01-04', ${cycle}`),
      ).toBe("23514");
    expect(await insert(sql`weekdays, valid_from, position`, sql`'{1}', '2027-01-04', -1`)).toBe(
      "23514",
    );
  });

  test("a rule cannot point to an outlet of another project", async () => {
    const insert = inA(sql`INSERT INTO visit_plan_rule
        (tenant_id, project_id, user_id, outlet_id, weekdays, valid_from)
      VALUES (${A.tenant}, ${A.project}, ${A.user}, ${A2_OUTLET}, '{1}', '2027-01-04')`);
    expect(await rejectionCode(insert)).toBe("23503");
  });
});

describe("planned visits (ADR-0036 п. 1, 4)", () => {
  test("one row per user × outlet × date", async () => {
    const rule = await newRule();
    const plan = await newPlan(rule);
    const again = inA(sql`INSERT INTO visit_plan
        (tenant_id, project_id, user_id, outlet_id, plan_date, rule_id)
      VALUES (${A.tenant}, ${A.project}, ${A.user}, ${A_ROWS.outlet}, ${plan.date}, ${rule})`);
    expect(await rejectionCode(again)).toBe("23505");
  });

  test("a planned visit cannot refer to a rule of another project", async () => {
    const insert = inA(sql`INSERT INTO visit_plan
        (tenant_id, project_id, user_id, outlet_id, plan_date, rule_id)
      VALUES (${A.tenant}, ${A.project}, ${A.user}, ${A_ROWS.outlet}, '2027-03-01',
        '0a000000-0000-4000-8000-000000000071')`);
    expect(await rejectionCode(insert)).toBe("23503");
  });
});

describe("visit fields (ADR-0036 п. 6)", () => {
  let n = 0;
  /** Inserts a visit of project A (as the owner: sfa_app's visit grants are unchanged here). */
  const visit = (fields: Record<string, unknown>) => {
    n += 1;
    const row = {
      id: `0a000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`,
      tenant_id: A.tenant,
      project_id: A.project,
      user_id: A.user,
      outlet_id: A_ROWS.outlet,
      config_version: 1,
      template_key: "gate_visit",
      status: "completed",
      started_at: "2026-10-17 08:00+00",
      finished_at: "2026-10-17 08:20+00",
      local_date: "2026-10-17",
      device_time: "2026-10-17 08:21+00",
      content_hash: `test-${n}`,
      ...fields,
    };
    const columns = Object.keys(row).join(", ");
    return q(
      `INSERT INTO visit (${columns}) SELECT ${columns} FROM json_populate_record(null::visit, $1::json)`,
      [JSON.stringify(row)],
    );
  };

  test("existing visits got empty fields and a seeded visit is linked to its plan", async () => {
    const [row] = await q(
      `SELECT visit_plan_id, cancel_reason_key, cancelled_at, corrected_at FROM visit WHERE id = $1`,
      [A_ROWS.visit],
    );
    expect(row).toEqual({
      visit_plan_id: ROWS.plan,
      cancel_reason_key: null,
      cancelled_at: null,
      corrected_at: null,
    });
  });

  test("a cancelled visit has a reason and a time; others have neither nor a comment", async () => {
    const cancelled = { status: "cancelled", finished_at: null };
    await visit({
      ...cancelled,
      cancel_reason_key: "no_access",
      cancelled_at: "2026-10-17 08:05+00",
    });
    expect(await rejectionCode(visit({ ...cancelled, cancelled_at: "2026-10-17 08:05+00" }))).toBe(
      "23514",
    );
    expect(await rejectionCode(visit({ ...cancelled, cancel_reason_key: "no_access" }))).toBe(
      "23514",
    );
    for (const extra of [
      { cancel_reason_key: "no_access" },
      { cancelled_at: "2026-10-17 08:05+00" },
      { cancel_comment: "x" },
    ])
      expect(await rejectionCode(visit(extra))).toBe("23514");
  });

  test("the reason must exist in the visit's own project", async () => {
    await q(
      `INSERT INTO cancel_reason (tenant_id, project_id, key, name) VALUES ($1, $2, 'only_b', 'B')`,
      [B.tenant, B.project],
    );
    const insert = visit({
      status: "cancelled",
      finished_at: null,
      cancel_reason_key: "only_b",
      cancelled_at: "2026-10-17 08:05+00",
    });
    expect(await rejectionCode(insert)).toBe("23503");
  });

  test("a deactivated reason still holds for visits sent offline", async () => {
    await q("UPDATE cancel_reason SET active = false WHERE project_id = $1 AND key = 'no_access'", [
      A.project,
    ]);
    try {
      await visit({
        status: "cancelled",
        finished_at: null,
        cancel_reason_key: "no_access",
        cancelled_at: "2026-10-17 08:05+00",
      });
    } finally {
      await q(
        "UPDATE cancel_reason SET active = true WHERE project_id = $1 AND key = 'no_access'",
        [A.project],
      );
    }
  });

  test("the plan link must be a planned visit of the same project, user, outlet and date", async () => {
    const sameDay = { local_date: "2026-10-16", started_at: "2026-10-16 08:00+00" };
    expect(await rejectionCode(visit({ ...sameDay, visit_plan_id: ROWS.a2Plan }))).toBe("23503");
    expect(await rejectionCode(visit({ visit_plan_id: ROWS.plan }))).toBe("23503");
    expect(
      await rejectionCode(visit({ ...sameDay, user_id: A2.user, visit_plan_id: ROWS.plan })),
    ).toBe("23503");
    await visit({ ...sameDay, visit_plan_id: ROWS.plan });
  });

  test("duration and distance are not negative", async () => {
    expect(await rejectionCode(visit({ duration_seconds: -1 }))).toBe("23514");
    expect(await rejectionCode(visit({ distance_m: -1 }))).toBe("23514");
    await visit({ duration_seconds: 0, distance_m: 0, outside_geofence: false });
  });

  test("sfa_app changes only the plan link of a received visit", async () => {
    await inA(sql`UPDATE visit SET visit_plan_id = NULL WHERE id = ${A_ROWS.visit}`);
    await inA(sql`UPDATE visit SET visit_plan_id = ${ROWS.plan} WHERE id = ${A_ROWS.visit}`);
    for (const statement of [
      sql`UPDATE visit SET status = 'cancelled' WHERE id = ${A_ROWS.visit}`,
      sql`UPDATE visit SET distance_m = 5 WHERE id = ${A_ROWS.visit}`,
    ])
      expect(await rejectionCode(inA(statement))).toBe("42501");
    const linked = inA(
      sql`UPDATE visit SET visit_plan_id = ${ROWS.a2Plan} WHERE id = ${A_ROWS.visit}`,
    );
    expect(await rejectionCode(linked)).toBe("23503");
  });

  test("the seeded cancelled visit keeps its reason and comment", async () => {
    const [row] = await q("SELECT cancel_reason_key, cancel_comment FROM visit WHERE id = $1", [
      ROWS.cancelledVisit,
    ]);
    expect(row).toEqual({
      cancel_reason_key: "outlet_closed",
      cancel_comment: "Closed for inventory",
    });
  });
});

describe("project settings (ADR-0036 п. 7)", () => {
  test("defaults: no extra correction hours, reminder at 19:00", async () => {
    const [row] = await q(
      "SELECT edit_window_hours, sync_reminder_time FROM project WHERE id = $1",
      [A.project],
    );
    expect(row).toEqual({ edit_window_hours: 0, sync_reminder_time: "19:00:00" });
  });

  test("the correction window is 0–23 hours", async () => {
    await inA(
      sql`UPDATE project SET edit_window_hours = 23, sync_reminder_time = '18:30' WHERE id = ${A.project}`,
    );
    for (const hours of [-1, 24])
      expect(
        await rejectionCode(
          inA(sql`UPDATE project SET edit_window_hours = ${hours} WHERE id = ${A.project}`),
        ),
      ).toBe("23514");
    await inA(
      sql`UPDATE project SET edit_window_hours = 0, sync_reminder_time = '19:00' WHERE id = ${A.project}`,
    );
  });
});
