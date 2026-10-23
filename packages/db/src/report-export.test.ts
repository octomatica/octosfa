// Exports of reports (task 5.9, ADR-0076, migrations 0034 and 0038): the checks of `report_export`, what
// sfa_app may change, and the jobs the worker finds without a context. Isolation and grants are
// covered table by table in isolation.test.ts and platform.test.ts.
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { A, B, migratedDatabase, ownerQuery, rejectionCode } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 2 });
afterAll(async () => {
  await app.close();
});

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: A.user };
const REPORT_A = "0a000000-0000-4000-8000-000000000101";
const JOB = '{"kind": "zip", "query": {"text": "SELECT 1", "params": []}, "maxPhotos": 2000}';

const insertA = (columns: string, values: ReturnType<typeof sql>) =>
  app.withContext(ctxA, (tx) =>
    tx.execute<{ id: string }>(
      sql`INSERT INTO report_export (tenant_id, project_id, created_by, title, job, expires_at, ${sql.raw(columns)})
          VALUES (${A.tenant}, ${A.project}, ${A.user}, 'Photos', ${JOB}::jsonb, now() + interval '7 days', ${values})
          RETURNING id`,
    ),
  );

beforeEach(async () => {
  await q("DELETE FROM report_export WHERE title = 'Photos'");
});

describe("report_export", () => {
  test("a ZIP is created queued, without a report; the API marks the first download", async () => {
    const { rows } = await insertA("kind", sql`'zip'`);
    const id = rows[0]?.id as string;
    const [row] = await q("SELECT status, done_count, attempts FROM report_export WHERE id = $1", [
      id,
    ]);
    expect(row).toEqual({ status: "queued", done_count: 0, attempts: 0 });
    // Written without a language — English, as every export before the column (ADR-0094 п. 8).
    const [locale] = await q("SELECT locale FROM report_export WHERE id = $1", [id]);
    expect(locale).toEqual({ locale: "en" });
    await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE report_export SET downloaded_at = now() WHERE id = ${id}`),
    );
  });

  test("the language of an export is en or ru, set when it is created", async () => {
    await insertA("kind, locale", sql`'zip', 'ru'`);
    expect(await rejectionCode(insertA("kind, locale", sql`'zip', 'de'`))).toBe("23514");
    const { rows } = await insertA("kind", sql`'zip'`);
    const update = app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE report_export SET locale = 'ru' WHERE id = ${rows[0]?.id as string}`),
    );
    expect(await rejectionCode(update)).toBe("42501");
  });

  test("an Excel export needs its report, a ZIP has none", async () => {
    expect(await rejectionCode(insertA("kind", sql`'excel'`))).toBe("23514");
    expect(await rejectionCode(insertA("kind, report_id", sql`'zip', ${REPORT_A}`))).toBe("23514");
  });

  test("done has its file, failed its error, and only they", async () => {
    const { rows } = await insertA("kind", sql`'zip'`);
    const id = rows[0]?.id as string;
    const set = (statement: ReturnType<typeof sql>) =>
      app.withContext(ctxA, (tx) =>
        tx.execute(sql`UPDATE report_export SET ${statement} WHERE id = ${id}`),
      );
    expect(await rejectionCode(set(sql`status = 'done'`))).toBe("23514");
    expect(await rejectionCode(set(sql`status = 'failed'`))).toBe("23514");
    expect(await rejectionCode(set(sql`error = 'failed'`))).toBe("23514");
    await set(sql`status = 'done', storage_key = 'exports/x.zip', size_bytes = 10`);
  });

  test("who asked, what and the query never change", async () => {
    const { rows } = await insertA("kind", sql`'zip'`);
    const id = rows[0]?.id as string;
    for (const statement of [
      sql`created_by = ${B.user}`,
      sql`job = '{}'::jsonb`,
      sql`expires_at = now() + interval '1 year'`,
    ]) {
      const update = app.withContext(ctxA, (tx) =>
        tx.execute(sql`UPDATE report_export SET ${statement} WHERE id = ${id}`),
      );
      expect(await rejectionCode(update)).toBe("42501");
    }
  });

  test("the worker deletes rows by retention, only of its project (ADR-0086)", async () => {
    const { rows } = await insertA("kind", sql`'zip'`);
    const id = rows[0]?.id as string;
    const ctxB: SessionContext = { tenantId: B.tenant, projectId: B.project, userId: B.user };
    const deleteAs = (ctx: SessionContext) =>
      app.withContext(
        ctx,
        async (tx) => (await tx.execute(sql`DELETE FROM report_export WHERE id = ${id}`)).rowCount,
      );
    expect(await deleteAs(ctxB)).toBe(0);
    expect(await deleteAs(ctxA)).toBe(1);
  });
});

describe("report_export_pending", () => {
  const pending = () =>
    app.withContext({}, async (tx) =>
      (
        await tx.execute<{ tenant_id: string; project_id: string; id: string }>(
          sql`SELECT * FROM report_export_pending(10, 900)`,
        )
      ).rows.map((r) => r.id),
    );

  test("queued and stalled running exports of every project, ids only, without a context", async () => {
    // From gate/seed.sql: the queued ZIP of project A2.
    const seeded = "0a000000-0000-4000-8000-000000000131";
    // The seed is dated: keep its export in its 7 days whatever the day of the run.
    await q(
      `UPDATE report_export SET created_at = now(), expires_at = now() + interval '7 days' WHERE id = $1`,
      [seeded],
    );
    const { rows } = await insertA("kind", sql`'zip'`);
    const queued = rows[0]?.id as string;
    const running = (await insertA("kind, status", sql`'zip', 'running'`)).rows[0]?.id as string;
    const stalled = (await insertA("kind, status", sql`'zip', 'running'`)).rows[0]?.id as string;
    const expired = (await insertA("kind", sql`'zip'`)).rows[0]?.id as string;
    await q(`UPDATE report_export SET updated_at = now() - interval '1 hour' WHERE id = $1`, [
      stalled,
    ]);
    await q(
      `UPDATE report_export SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day' WHERE id = $1`,
      [expired],
    );
    const ids = await pending();
    expect(ids).toEqual(expect.arrayContaining([seeded, queued, stalled]));
    expect(ids).not.toContain(running);
    expect(ids).not.toContain(expired);
  });

  test("sfa_app cannot read the table without a context", async () => {
    const rows = await app.withContext(
      {},
      async (tx) => (await tx.execute(sql`SELECT id FROM report_export`)).rows,
    );
    expect(rows).toEqual([]);
  });
});
