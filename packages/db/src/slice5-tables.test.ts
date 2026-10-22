// Tables of slice 5 (task 5.1, ADR-0062): the queue of mart events, reports, the marts of schema
// `rpt` and their monthly partitions, the enqueue function of sfa_platform; last prices with
// `change_seq` (task 5.12, ADR-0068). Isolation and grants are
// covered table by table in isolation.test.ts and platform.test.ts.
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import {
  A,
  A_ROWS,
  A2,
  B,
  migratedDatabase,
  ownerQuery,
  partitions,
  rejectionCode,
} from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";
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

describe("rpt_outbox", () => {
  test("an event takes the tenant and project of the context", async () => {
    const [row] = (
      await inA(sql`INSERT INTO rpt_outbox (tenant_id, project_id, kind, payload)
        VALUES (sfa_current_tenant_id(), sfa_current_project_id(), 'task_changed', '{"task_ids": []}')
        RETURNING tenant_id, project_id, attempts, id`)
    ).rows as { tenant_id: string; project_id: string; attempts: number; id: string }[];
    expect(row).toMatchObject({ tenant_id: A.tenant, project_id: A.project, attempts: 0 });
    expect(Number(row?.id)).toBeGreaterThan(0);
  });

  test("without a project in the context nothing is written", async () => {
    const insert = app.withContext({ tenantId: A.tenant }, (tx) =>
      tx.execute(sql`INSERT INTO rpt_outbox (tenant_id, project_id, kind)
        VALUES (sfa_current_tenant_id(), sfa_current_project_id(), 'product_changed')`),
    );
    // The policy refuses the row before NOT NULL is checked.
    expect(await rejectionCode(insert)).toBe("42501");
  });

  test("the payload is an object, attempts are not negative, ids are not set by hand", async () => {
    for (const [statement, code] of [
      [
        sql`INSERT INTO rpt_outbox (tenant_id, project_id, kind, payload)
          VALUES (${A.tenant}, ${A.project}, 'product_changed', '[]')`,
        "23514",
      ],
      [
        sql`INSERT INTO rpt_outbox (tenant_id, project_id, kind, attempts)
          VALUES (${A.tenant}, ${A.project}, 'product_changed', -1)`,
        "23514",
      ],
      [
        sql`INSERT INTO rpt_outbox (id, tenant_id, project_id, kind)
          VALUES (1, ${A.tenant}, ${A.project}, 'product_changed')`,
        "428C9",
      ],
      [
        sql`INSERT INTO rpt_outbox (tenant_id, project_id, kind)
          VALUES (${A.tenant}, ${A.project}, 'visit_deleted')`,
        "22P02",
      ],
    ] as const) {
      expect(await rejectionCode(inA(statement))).toBe(code);
    }
  });

  test("the worker locks events and puts off a failed one, but cannot rewrite it", async () => {
    await app.withContext(ctxA, async (tx) => {
      const locked = await tx.execute<{ id: string }>(
        sql`SELECT id FROM rpt_outbox ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      );
      const id = locked.rows[0]?.id;
      expect(id).toBeDefined();
      const retried = await tx.execute(sql`UPDATE rpt_outbox
        SET attempts = attempts + 1, last_error = 'boom', available_at = now() + interval '1 minute'
        WHERE id = ${id}`);
      expect(retried.rowCount).toBe(1);
    });
    const rewrite = inA(sql`UPDATE rpt_outbox SET payload = '{}'`);
    expect(await rejectionCode(rewrite)).toBe("42501");
  });
});

describe("rpt_enqueue_account_changed (ADR-0062 п. 9)", () => {
  test("sfa_platform writes member_changed into every project of the user, in its transaction", async () => {
    // Member A is in project A; make them a member of project A2 too.
    const membership = randomUUID();
    await q(
      `INSERT INTO project_membership (id, tenant_id, project_id, user_id, role)
       VALUES ($1, $2, $3, $4, 'project_admin')`,
      [membership, A.tenant, A2.project, A.user],
    );
    const before = await q<{ n: number }>(
      `SELECT count(*)::int AS n FROM rpt_outbox WHERE kind = 'member_changed'`,
    );
    const written = await platform.transaction(
      async (tx) =>
        (await tx.execute<{ n: number }>(sql`SELECT rpt_enqueue_account_changed(${A.user}) AS n`))
          .rows[0]?.n,
    );
    expect(written).toBe(2);
    const rows = await q<{ project_id: string; payload: unknown }>(
      `SELECT project_id, payload FROM rpt_outbox WHERE kind = 'member_changed'
        ORDER BY id DESC LIMIT 2`,
    );
    expect(rows.map((r) => r.project_id).sort()).toEqual([A.project, A2.project].sort());
    expect(rows.map((r) => r.payload)).toEqual([{ user_ids: [A.user] }, { user_ids: [A.user] }]);

    // Rolled back with the transaction that called it.
    await platform
      .transaction(async (tx) => {
        await tx.execute(sql`SELECT rpt_enqueue_account_changed(${A.user})`);
        throw new Error("rollback");
      })
      .catch(() => undefined);
    const after = await q<{ n: number }>(
      `SELECT count(*)::int AS n FROM rpt_outbox WHERE kind = 'member_changed'`,
    );
    expect(after[0]?.n).toBe((before[0]?.n ?? 0) + 2);
    await q(`DELETE FROM project_membership WHERE id = $1`, [membership]);
  });

  test("an account without memberships writes nothing; sfa_app may not call it", async () => {
    const written = await platform.transaction(
      async (tx) =>
        (
          await tx.execute<{ n: number }>(
            sql`SELECT rpt_enqueue_account_changed(${randomUUID()}) AS n`,
          )
        ).rows[0]?.n,
    );
    expect(written).toBe(0);
    const call = inA(sql`SELECT rpt_enqueue_account_changed(${A.user})`);
    expect(await rejectionCode(call)).toBe("42501");
  });
});

describe("report", () => {
  test("one report per template in a project; own reports have no key; 1–3 views", async () => {
    const insert = (key: string | null, views = '[{"schema_version": 1}]') =>
      inA(sql`INSERT INTO report (tenant_id, project_id, template_key, views)
        VALUES (${A.tenant}, ${A.project}, ${key}, ${views}::jsonb)`);
    expect(await rejectionCode(insert("plan_completion"))).toBe("23505");
    await insert(null);
    await insert(null, "[{}, {}, {}]");
    expect(await rejectionCode(insert("Plan-Completion"))).toBe("23514");
    for (const views of ['{"schema_version": 1}', "[]", "[{}, {}, {}, {}]"]) {
      expect(await rejectionCode(insert(null, views))).toBe("23514");
    }
  });
});

describe("project.report_params", () => {
  test("starts empty for every project; only an object is stored (task 5.5)", async () => {
    const [row] = await q<{ report_params: unknown }>(
      "SELECT report_params FROM project WHERE id = $1",
      [A.project],
    );
    expect(row?.report_params).toEqual({});
    await inA(sql`UPDATE project SET report_params = '{"availability": "on_shelf", "rrp": null}'
      WHERE id = ${A.project}`);
    const set = inA(sql`UPDATE project SET report_params = '[]' WHERE id = ${A.project}`);
    expect(await rejectionCode(set)).toBe("23514");
    await inA(sql`UPDATE project SET report_params = '{}' WHERE id = ${A.project}`);
  });
});

describe("marts", () => {
  const visit = (id: string, extra: ReturnType<typeof sql>) =>
    inA(sql`INSERT INTO rpt.fact_visit (visit_id, tenant_id, project_id, visit_date, user_id,
      outlet_id, config_version, template_key, started_at, revision, received_at, status,
      cancel_reason_key, visit_plan_id, corrected_at)
      SELECT ${id}, ${A.tenant}, ${A.project}, '2026-10-17', ${A.user}, ${A_ROWS.outlet}, 1, 'gate_visit',
        '2026-10-17 08:00+00', 1, '2026-10-17 08:30+00', v.*
      FROM (${extra}) v`);

  test("fact_visit: only completed and cancelled visits, a reason exactly when cancelled", async () => {
    const planned = randomUUID();
    await visit(planned, sql`SELECT 'completed'::visit_status, NULL, ${randomUUID()}::uuid, now()`);
    const [row] = await q<{ planned: boolean; corrected: boolean }>(
      `SELECT planned, corrected FROM rpt.fact_visit WHERE visit_id = $1`,
      [planned],
    );
    expect(row).toEqual({ planned: true, corrected: true });
    for (const values of [
      sql`SELECT 'in_progress'::visit_status, NULL, NULL::uuid, NULL::timestamptz`,
      sql`SELECT 'cancelled'::visit_status, NULL, NULL::uuid, NULL::timestamptz`,
      sql`SELECT 'completed'::visit_status, 'no_access', NULL::uuid, NULL::timestamptz`,
    ]) {
      expect(await rejectionCode(visit(randomUUID(), values))).toBe("23514");
    }
    await visit(
      randomUUID(),
      sql`SELECT 'cancelled'::visit_status, 'no_access', NULL::uuid, NULL::timestamptz`,
    );
  });

  test("fact_photo: a question or a task; fact_plan: a visit with its status", async () => {
    const photo = (questionKey: string | null, taskId: string | null) =>
      inA(sql`INSERT INTO rpt.fact_photo (photo_id, tenant_id, project_id, visit_id, visit_date,
        user_id, outlet_id, question_key, task_id, source, taken_at, storage_key)
        VALUES (${randomUUID()}, ${A.tenant}, ${A.project}, ${A_ROWS.visit}, '2026-10-16', ${A.user},
          ${A_ROWS.outlet}, ${questionKey}, ${taskId}, 'camera', now(), 'key')`);
    expect(await rejectionCode(photo(null, null))).toBe("23514");
    expect(await rejectionCode(photo("shelf", randomUUID()))).toBe("23514");
    await photo(null, randomUUID());

    const plan = (visitId: string | null, status: string | null) =>
      inA(sql`INSERT INTO rpt.fact_plan (plan_id, tenant_id, project_id, plan_date, user_id,
        outlet_id, visit_id, visit_status)
        VALUES (${randomUUID()}, ${A.tenant}, ${A.project}, '2026-10-17', ${A.user}, ${A_ROWS.outlet},
          ${visitId}, ${status}::visit_status)`);
    expect(await rejectionCode(plan(randomUUID(), null))).toBe("23514");
    expect(await rejectionCode(plan(null, "completed"))).toBe("23514");
    await plan(null, null);
    await plan(randomUUID(), "cancelled");
  });

  test("a mart row must belong to a project of its tenant", async () => {
    const [row] = await q<{ code: string }>(
      `DO $$ BEGIN
         INSERT INTO rpt.dim_user (user_id, tenant_id, project_id, name, role)
         VALUES (gen_random_uuid(), '${A.tenant}', '${B.project}', 'X', 'field_worker');
       EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'ok'; END $$;
       SELECT 'ok' AS code`,
    ).then(
      () => [{ code: "ok" }],
      (e: Error) => [{ code: e.message }],
    );
    expect(row?.code).toBe("ok");
    const count = await q<{ n: number }>(
      `SELECT count(*)::int AS n FROM rpt.dim_user WHERE project_id = $1 AND tenant_id = $2`,
      [B.project, A.tenant],
    );
    expect(count[0]?.n).toBe(0);
  });
});

describe("rpt.last_price (ADR-0068)", () => {
  const product = randomUUID();
  const seqOf = async () =>
    Number(
      (
        await q<{ s: string }>(
          `SELECT change_seq AS s FROM rpt.last_price WHERE project_id = $1 AND product_id = $2`,
          [A.project, product],
        )
      )[0]?.s,
    );

  test("change_seq: a changing write grows it, an unchanged one keeps it; no delete", async () => {
    await inA(sql`INSERT INTO rpt.last_price (tenant_id, project_id, outlet_id, product_id,
        question_key, value, visit_date)
      VALUES (${A.tenant}, ${A.project}, ${A_ROWS.outlet}, ${product}, 'price', 4.99, '2026-10-15')`);
    const first = await seqOf();
    expect(first).toBeGreaterThan(0);
    await inA(sql`UPDATE rpt.last_price SET value = 4.990 WHERE product_id = ${product}`);
    expect(await seqOf()).toBe(first);
    await inA(sql`UPDATE rpt.last_price SET active = false WHERE product_id = ${product}`);
    expect(await seqOf()).toBeGreaterThan(first);
    // Rows are never deleted: a removed price is `active = false`.
    expect(
      await rejectionCode(inA(sql`DELETE FROM rpt.last_price WHERE product_id = ${product}`)),
    ).toBe("42501");
  });
});

describe("monthly partitions of the facts", () => {
  test("migrations create October 2026 through December 2027 by visit_date", async () => {
    const names = (await partitions(db.ownerUrl))
      .filter((p) => p.parent === "rpt.fact_answer")
      .map((p) => p.name);
    expect(names).toHaveLength(16);
    expect(names).toEqual(
      expect.arrayContaining([
        "rpt.fact_answer_2026_10",
        "rpt.fact_answer_2027_12",
        "rpt.fact_answer_default",
      ]),
    );
    const placed = await q<{ part: string }>(
      `SELECT tableoid::regclass::text AS part FROM rpt.fact_answer WHERE visit_id = $1 LIMIT 1`,
      [A_ROWS.visit],
    );
    expect(placed[0]?.part).toBe("rpt.fact_answer_2026_10");
  });

  test("a month whose rows sit in the default partition is skipped, by the partition key", async () => {
    await q(
      `INSERT INTO rpt.fact_photo (photo_id, tenant_id, project_id, visit_id, visit_date, user_id,
         outlet_id, question_key, source, taken_at, storage_key)
       VALUES ($1, $2, $3, $4, '2033-03-05', $5, $6, 'shelf', 'camera', now(), 'key')`,
      [randomUUID(), A.tenant, A.project, A_ROWS.visit, A.user, A_ROWS.outlet],
    );
    await q(`SELECT sfa_create_month_partitions('rpt.fact_photo', '2033-02-01', 3)`);
    const names = (await partitions(db.ownerUrl))
      .map((p) => p.name)
      .filter((n) => n.startsWith("rpt.fact_photo_2033"));
    expect(names.sort()).toEqual(["rpt.fact_photo_2033_02", "rpt.fact_photo_2033_04"]);
  });

  test("a table that is not partitioned is refused", async () => {
    const call = q(`SELECT sfa_create_month_partitions('rpt.fact_visit', '2033-01-01', 1)`);
    await expect(call).rejects.toThrow(/not partitioned/);
  });
});
