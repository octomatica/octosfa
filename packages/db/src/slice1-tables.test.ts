// Tables of slice 1 (task 1.3): S1-D2 `change_seq`, immutable config versions, monthly partitions
// of answers and photos, keys that keep rows inside their project.
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import {
  A,
  A_ROWS,
  A2,
  A2_OUTLET,
  B,
  migratedDatabase,
  ownerQuery,
  partitions,
  rejectionCode,
} from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import { lockChangeSeq, lockChangeSeqShared } from "./change-seq.ts";
import type { SessionContext } from "./context.ts";
import { ensureMonthPartitions } from "./migrate.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
afterAll(() => app.close());

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: A.user };

let code = 0;
/** Inserts an outlet of project A under sfa_app and returns its change_seq. */
const newOutlet = (extra = sql``) =>
  app.withContext(ctxA, async (tx) => {
    code += 1;
    const rows = await tx.execute<{ id: string; change_seq: string }>(
      sql`INSERT INTO outlet (tenant_id, project_id, external_code, name, timezone)
          VALUES (${A.tenant}, ${A.project}, ${`T-${code}`}, 'Test outlet', 'Europe/Warsaw')
          ${extra} RETURNING id, change_seq`,
    );
    const row = rows.rows[0];
    if (!row) throw new Error("no row");
    return { id: row.id, seq: Number(row.change_seq) };
  });
const seqOf = async (table: "outlet" | "assignment", id: string) =>
  Number(
    (await q<{ s: string }>(`SELECT change_seq AS s FROM ${table} WHERE id = $1`, [id]))[0]?.s,
  );

describe("S1-D2: change_seq", () => {
  test("every insert of outlets and assignments takes the next value of one sequence", async () => {
    const first = await newOutlet();
    const assignment = await app.withContext(ctxA, async (tx) => {
      const rows = await tx.execute<{ id: string; change_seq: string }>(
        sql`INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id)
            VALUES (${A.tenant}, ${A.project}, ${A.user}, ${first.id}) RETURNING id, change_seq`,
      );
      return rows.rows[0];
    });
    const second = await newOutlet();
    expect(Number(assignment?.change_seq)).toBeGreaterThan(first.seq);
    expect(second.seq).toBeGreaterThan(Number(assignment?.change_seq));
  });

  test("an update that changes the row takes a new, greater value", async () => {
    const { id, seq } = await newOutlet();
    await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE outlet SET name = 'Renamed', updated_at = now() WHERE id = ${id}`),
    );
    const afterRename = await seqOf("outlet", id);
    expect(afterRename).toBeGreaterThan(seq);
    await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE outlet SET active = false WHERE id = ${id}`),
    );
    expect(await seqOf("outlet", id)).toBeGreaterThan(afterRename);
  });

  test("an update that leaves the row as it was keeps the value (repeated import)", async () => {
    const { id, seq } = await newOutlet();
    await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE outlet SET name = 'Test outlet', updated_at = now() WHERE id = ${id}`),
    );
    expect(await seqOf("outlet", id)).toBe(seq);
  });

  test("a value passed by the caller is ignored", async () => {
    const { id, seq } = await newOutlet();
    expect(seq).toBeLessThan(1_000_000);
    await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE outlet SET change_seq = 1 WHERE id = ${id}`),
    );
    expect(await seqOf("outlet", id)).toBe(seq);
    const deactivate = await app.withContext(ctxA, async (tx) =>
      tx.execute(
        sql`UPDATE assignment SET active = false, change_seq = 1
             WHERE id = '0a000000-0000-4000-8000-000000000023' RETURNING change_seq`,
      ),
    );
    expect(Number(deactivate.rows[0]?.change_seq)).toBeGreaterThan(seq);
  });
});

describe("ADR-0019 п. 1: change_seq of a project in commit order", () => {
  const pool = createAppDatabase({ connectionString: db.appUrl, max: 4 });
  afterAll(() => pool.close());

  const insertOutlet = (ctx: SessionContext & { tenantId: string; projectId: string }) => {
    code += 1;
    return sql`INSERT INTO outlet (tenant_id, project_id, external_code, name, timezone)
      VALUES (${ctx.tenantId}, ${ctx.projectId}, ${`L-${code}`}, 'Lock outlet', 'Europe/Warsaw')
      RETURNING change_seq`;
  };
  const seqOfRows = (r: { rows: { change_seq: string }[] }) => Number(r.rows[0]?.change_seq);
  const settled = async (p: Promise<unknown>, ms = 300) =>
    Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);

  test("a writer of the same project waits for the commit and takes a greater number", async () => {
    const ctx = { tenantId: A.tenant, projectId: A.project, userId: A.user };
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    let firstSeq = 0;
    let inserted = () => {};
    const firstInserted = new Promise<void>((r) => {
      inserted = r;
    });
    const first = pool.withContext(ctx, async (tx) => {
      firstSeq = seqOfRows(await tx.execute<{ change_seq: string }>(insertOutlet(ctx)));
      inserted();
      await held;
    });
    await firstInserted;
    const second = pool.withContext(ctx, async (tx) =>
      seqOfRows(await tx.execute<{ change_seq: string }>(insertOutlet(ctx))),
    );
    expect(await settled(second)).toBe(false);

    // Another project does not wait.
    const other = { tenantId: A2.tenant, projectId: A2.project, userId: A2.user };
    expect(
      await settled(
        pool.withContext(other, (tx) => tx.execute(insertOutlet(other))),
        2_000,
      ),
    ).toBe(true);

    release();
    await first;
    expect(await second).toBeGreaterThan(firstSeq);
  });

  test("lockChangeSeq takes the lock of the trigger", async () => {
    const ctx = { tenantId: A.tenant, projectId: A.project, userId: A.user };
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    let locked = () => {};
    const isLocked = new Promise<void>((r) => {
      locked = r;
    });
    const writer = pool.withContext(ctx, async (tx) => {
      await lockChangeSeq(tx, A.project);
      locked();
      await held;
    });
    await isLocked;
    const insert = pool.withContext(ctx, (tx) => tx.execute(insertOutlet(ctx)));
    expect(await settled(insert)).toBe(false);
    release();
    await writer;
    await insert;
  });

  test("lockChangeSeqShared waits for a writer and blocks it, but not another reader", async () => {
    const ctx = { tenantId: A.tenant, projectId: A.project, userId: A.user };
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    let locked = () => {};
    const isLocked = new Promise<void>((r) => {
      locked = r;
    });
    const reader = pool.withContext(ctx, async (tx) => {
      await lockChangeSeqShared(tx, A.project);
      locked();
      await held;
    });
    await isLocked;
    const otherReader = pool.withContext(ctx, (tx) => lockChangeSeqShared(tx, A.project));
    expect(await settled(otherReader, 2_000)).toBe(true);
    const insert = pool.withContext(ctx, (tx) => tx.execute(insertOutlet(ctx)));
    expect(await settled(insert)).toBe(false);
    release();
    await reader;
    await insert;
  });

  test("an update that changes nothing takes no lock", async () => {
    const ctx = { tenantId: A.tenant, projectId: A.project, userId: A.user };
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    let locked = () => {};
    const isLocked = new Promise<void>((r) => {
      locked = r;
    });
    const writer = pool.withContext(ctx, async (tx) => {
      await lockChangeSeq(tx, A.project);
      locked();
      await held;
    });
    await isLocked;
    const same = pool.withContext(ctx, (tx) =>
      tx.execute(sql`UPDATE outlet SET updated_at = now() WHERE id = ${A_ROWS.outlet}`),
    );
    expect(await settled(same, 2_000)).toBe(true);
    release();
    await writer;
  });
});

describe("config_version is immutable", () => {
  test("sfa_app cannot update, delete or truncate a version", async () => {
    for (const statement of [
      sql`UPDATE config_version SET document = '{}' WHERE id = ${A_ROWS.configVersion}`,
      sql`DELETE FROM config_version WHERE id = ${A_ROWS.configVersion}`,
      sql`TRUNCATE config_version`,
    ]) {
      expect(await rejectionCode(app.withContext(ctxA, (tx) => tx.execute(statement)))).toBe(
        "42501",
      );
    }
  });

  test("not even the schema owner can change a published version", async () => {
    for (const statement of [
      `UPDATE config_version SET document = '{}' WHERE id = '${A_ROWS.configVersion}'`,
      `DELETE FROM config_version WHERE id = '${A_ROWS.configVersion}'`,
      "TRUNCATE config_version CASCADE",
    ]) {
      expect(await rejectionCode(q(statement))).toBe("55000");
    }
    const [row] = await q(`SELECT document FROM config_version WHERE id = $1`, [
      A_ROWS.configVersion,
    ]);
    expect(row?.document).toEqual({ schema_version: 1, templates: [] });
  });

  test("sfa_app publishes the next version; a number is used once per project", async () => {
    const publish = (version: number) =>
      app.withContext(ctxA, (tx) =>
        tx.execute(
          sql`INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
              VALUES (${A.tenant}, ${A.project}, ${version}, '{}', ${A.user})`,
        ),
      );
    await publish(2);
    expect(await rejectionCode(publish(2))).toBe("23505");
    expect(await rejectionCode(publish(0))).toBe("23514");
  });

  test("the current version of a project must be one of its own versions", async () => {
    const versionOfA2 = "0a000000-0000-4000-8000-000000000034";
    const update = app.withContext({ tenantId: A.tenant }, (tx) =>
      tx.execute(
        sql`UPDATE project SET current_config_version_id = ${versionOfA2} WHERE id = ${A.project}`,
      ),
    );
    expect(await rejectionCode(update)).toBe("23503");
  });
});

describe("keys keep rows inside their project", () => {
  test("external_code is unique within a project, not across projects", async () => {
    const insert = (projectId: string) =>
      q(
        `INSERT INTO outlet (tenant_id, project_id, external_code, name, timezone)
         VALUES ($1, $2, 'OUT-1', 'Dup', 'UTC')`,
        [A.tenant, projectId],
      );
    expect(await rejectionCode(insert(A.project))).toBe("23505");
    const [{ n } = { n: 0 }] = await q<{ n: number }>(
      `SELECT count(*)::int AS n FROM outlet WHERE external_code = 'OUT-1'`,
    );
    expect(n).toBe(3);
  });

  test("an assignment or a visit cannot point to an outlet of another project", async () => {
    const assignment = q(
      `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
      [A.tenant, A.project, A.user, A2_OUTLET],
    );
    expect(await rejectionCode(assignment)).toBe("23503");
    const visit = q(
      `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key, status,
                          started_at, finished_at, local_date, device_time, content_hash)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 1, 't', 'completed', now(), now(), '2026-10-17',
               now(), 'h')`,
      [A.tenant, A.project, A.user, A2_OUTLET],
    );
    expect(await rejectionCode(visit)).toBe("23503");
  });

  test("a visit refers to a published version of its own project", async () => {
    const visit = q(
      `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key, status,
                          started_at, finished_at, local_date, device_time, content_hash)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 9, 't', 'completed', now(), now(), '2026-10-17',
               now(), 'h')`,
      [A.tenant, A.project, A.user, A_ROWS.outlet],
    );
    expect(await rejectionCode(visit)).toBe("23503");
  });

  test("answers and photos belong to a visit of the same project and date", async () => {
    for (const [project, date] of [
      [A2.project, "2026-10-16"],
      [A.project, "2026-10-17"],
    ]) {
      const answer = q(
        `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, value)
         VALUES ($1, $2, $3, $4, 'q', 'true')`,
        [A.tenant, project, A_ROWS.visit, date],
      );
      expect(await rejectionCode(answer)).toBe("23503");
    }
  });

  test("one answer per question of a visit", async () => {
    const answer = q(
      `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, value)
       VALUES ($1, $2, $3, '2026-10-16', 'planogram_ok', 'false')`,
      [A.tenant, A.project, A_ROWS.visit],
    );
    expect(await rejectionCode(answer)).toBe("23505");
  });
});

describe("checks", () => {
  test.each([
    [
      "outlet with latitude only",
      `INSERT INTO outlet (tenant_id, project_id, external_code, name, timezone, latitude)
       VALUES ('${A.tenant}', '${A.project}', 'C-1', 'X', 'UTC', 52)`,
    ],
    [
      "outlet outside the globe",
      `INSERT INTO outlet (tenant_id, project_id, external_code, name, timezone, latitude, longitude)
       VALUES ('${A.tenant}', '${A.project}', 'C-2', 'X', 'UTC', 91, 0)`,
    ],
    [
      "outlet with attributes that are not an object",
      `INSERT INTO outlet (tenant_id, project_id, external_code, name, timezone, attributes)
       VALUES ('${A.tenant}', '${A.project}', 'C-3', 'X', 'UTC', '[]')`,
    ],
    [
      "outlet with a zero geofence",
      `INSERT INTO outlet (tenant_id, project_id, external_code, name, timezone, geofence_radius_m)
       VALUES ('${A.tenant}', '${A.project}', 'C-4', 'X', 'UTC', 0)`,
    ],
    [
      "completed visit without an end",
      `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key, status,
                          started_at, local_date, device_time, content_hash)
       VALUES (gen_random_uuid(), '${A.tenant}', '${A.project}', '${A.user}', '${A_ROWS.outlet}',
               1, 't', 'completed', now(), '2026-10-17', now(), 'h')`,
    ],
    [
      "visit with revision 0",
      `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key, status,
                          started_at, finished_at, local_date, device_time, content_hash, revision)
       VALUES (gen_random_uuid(), '${A.tenant}', '${A.project}', '${A.user}', '${A_ROWS.outlet}',
               1, 't', 'completed', now(), now(), '2026-10-17', now(), 'h', 0)`,
    ],
    [
      "photo marked uploaded without size and hash",
      `UPDATE photo SET upload_status = 'uploaded' WHERE id = '${A_ROWS.photo}'`,
    ],
    [
      "photo with a malformed SHA-256",
      `UPDATE photo SET sha256 = 'ABC' WHERE id = '${A_ROWS.photo}'`,
    ],
  ])("%s is rejected", async (_, statement) => {
    expect(await rejectionCode(q(statement))).toBe("23514");
  });

  test("sfa_app marks a photo uploaded, but cannot move it to another visit", async () => {
    const complete = await app.withContext(ctxA, (tx) =>
      tx.execute(
        sql`UPDATE photo SET upload_status = 'uploaded', size_bytes = 300000,
                   sha256 = ${"0".repeat(64)}, uploaded_at = now(),
                   expires_at = now() + interval '12 months'
             WHERE id = ${A_ROWS.photo}`,
      ),
    );
    expect(complete.rowCount).toBe(1);
    const move = app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE photo SET visit_id = gen_random_uuid() WHERE id = ${A_ROWS.photo}`),
    );
    expect(await rejectionCode(move)).toBe("42501");
  });
});

describe("monthly partitions of answer and photo", () => {
  test("rows land in the partition of their month, unknown months in the default one", async () => {
    await q(
      `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key, status,
                          started_at, finished_at, local_date, device_time, content_hash)
       VALUES ('0a000000-0000-4000-8000-0000000000e1', $1, $2, $3, $4, 1, 't', 'completed',
               '2031-01-05 08:00+00', '2031-01-05 08:10+00', '2031-01-05', now(), 'h')`,
      [A.tenant, A.project, A.user, A_ROWS.outlet],
    );
    await q(
      `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, value)
       VALUES ($1, $2, '0a000000-0000-4000-8000-0000000000e1', '2031-01-05', 'q', 'true')`,
      [A.tenant, A.project],
    );
    const placed = await q<{ part: string; d: string }>(
      `SELECT tableoid::regclass::text AS part, local_date::text AS d FROM answer ORDER BY 2, 1`,
    );
    expect(placed).toContainEqual({ part: "answer_2026_10", d: "2026-10-16" });
    expect(placed).toContainEqual({ part: "answer_default", d: "2031-01-05" });
    // Readable through the parent under RLS like any other row.
    const seen = await app.withContext(
      ctxA,
      async (tx) =>
        (await tx.execute(sql`SELECT 1 FROM answer WHERE local_date = '2031-01-05'`)).rows.length,
    );
    expect(seen).toBe(1);
  });

  test("migrations create October 2026 through December 2027", async () => {
    const names = (await partitions(db.ownerUrl))
      .filter((p) => p.parent === "photo")
      .map((p) => p.name);
    expect(names).toHaveLength(16);
    expect(names).toEqual(
      expect.arrayContaining(["photo_2026_10", "photo_2027_12", "photo_default"]),
    );
  });

  test("ensureMonthPartitions adds the coming months once, with RLS, skipping occupied ones", async () => {
    await ensureMonthPartitions(db.ownerUrl, new Date("2030-11-20T12:00:00Z"), 3);
    await ensureMonthPartitions(db.ownerUrl, new Date("2030-11-20T12:00:00Z"), 3);
    const parts = await partitions(db.ownerUrl);
    const created = parts.filter((p) => /_(2030_1[12]|2031_01)$/.test(p.name));
    expect(created.map((p) => p.name).sort()).toEqual([
      "answer_2030_11",
      "answer_2030_12",
      "photo_2030_11",
      "photo_2030_12",
      "photo_2031_01",
      "rpt.fact_answer_2030_11",
      "rpt.fact_answer_2030_12",
      "rpt.fact_answer_2031_01",
      "rpt.fact_photo_2030_11",
      "rpt.fact_photo_2030_12",
      "rpt.fact_photo_2031_01",
    ]);
    expect(created.every((p) => p.rls && p.force)).toBe(true);
  });

  test("only the owner may create partitions", async () => {
    const call = app.withContext(ctxA, (tx) =>
      tx.execute(sql`SELECT sfa_create_month_partitions('answer', '2032-01-01', 1)`),
    );
    expect(await rejectionCode(call)).toBe("42501");
  });
});

test("tenant B rows stay untouched by the tests above", async () => {
  const [row] = await q<{ n: number }>(
    `SELECT (SELECT count(*) FROM outlet WHERE tenant_id = $1)
          + (SELECT count(*) FROM visit WHERE tenant_id = $1)
          + (SELECT count(*) FROM photo WHERE tenant_id = $1 AND upload_status = 'uploaded')::int AS n`,
    [B.tenant],
  );
  // Outlet, visit and uploaded photo of slice 1, the cancelled visit of slice 3.
  expect(Number(row?.n)).toBe(4);
});
