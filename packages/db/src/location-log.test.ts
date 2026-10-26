// The location log (task L.2, ADR-0124 п. 3, 8, 9, migration 0045): the project settings, what a
// point may hold, repeats by the device id, RLS on another project (G-6) and what sfa_app may do.
// Isolation and grants are also covered table by table in isolation.test.ts and platform.test.ts,
// the erasure list in erasure.test.ts.
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { A, A_ROWS, A2, migratedDatabase, ownerQuery, rejectionCode } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";
import { LOCATION_SOURCES } from "./schema.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
afterAll(() => app.close());

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const ctxA: SessionContext = { tenantId: A.tenant, projectId: A.project, userId: A.user };
const inA = (statement: ReturnType<typeof sql>) =>
  app.withContext(ctxA, (tx) => tx.execute(statement));

/** Rows of gate/seed.sql. */
const POINT_A = "0a000000-0000-4000-8000-000000000191";
const POINT_A2 = "0a000000-0000-4000-8000-000000000193";

interface Point {
  id?: string;
  projectId?: string;
  userId?: string;
  source?: string;
  lat?: number;
  lon?: number;
  accuracyM?: number;
}

const insert = (p: Point = {}) =>
  inA(sql`INSERT INTO location_point (id, tenant_id, project_id, user_id, source, lat, lon,
      accuracy_m, measured_at, clock_skew_ms, visit_id)
    VALUES (${p.id ?? randomUUID()}, ${A.tenant}, ${p.projectId ?? A.project}, ${p.userId ?? A.user},
      ${p.source ?? "day_map"}, ${p.lat ?? 52.23}, ${p.lon ?? 21.01}, ${p.accuracyM ?? 10},
      '2026-10-26 09:00+00', 0, NULL)
    ON CONFLICT (id) DO NOTHING`);

describe("project settings (ADR-0124 п. 9)", () => {
  test("a new project has the journal off and keeps points 90 days", async () => {
    const [p] = await q(
      `INSERT INTO project (tenant_id, name, timezone) VALUES ($1, 'Log', 'Europe/Warsaw')
       RETURNING location_log_enabled, location_retention_days`,
      [A.tenant],
    );
    expect(p).toEqual({ location_log_enabled: false, location_retention_days: 90 });
  });

  test.each([6, 366])("a term of %i days is rejected", async (days) => {
    expect(
      await rejectionCode(
        q(`UPDATE project SET location_retention_days = $1 WHERE id = $2`, [days, A.project]),
      ),
    ).toBe("23514");
  });

  test.each([7, 365])("a term of %i days is accepted, by sfa_app too", async (days) => {
    await app.withContext(ctxA, (tx) =>
      tx.execute(sql`UPDATE project SET location_log_enabled = true,
        location_retention_days = ${days} WHERE id = ${A.project}`),
    );
    const [p] = await q(`SELECT location_retention_days FROM project WHERE id = $1`, [A.project]);
    expect(p?.location_retention_days).toBe(days);
  });
});

describe("a point (ADR-0124 п. 3, 8)", () => {
  test.each(LOCATION_SOURCES)("source %s is accepted", async (source) => {
    await insert({ source });
  });

  test("an unknown source is rejected", async () => {
    expect(await rejectionCode(insert({ source: "background" }))).toBe("23514");
  });

  test.each([{ lat: 90.0001 }, { lat: -90.0001 }, { lon: 180.0001 }, { lon: -180.0001 }])(
    "coordinates out of range are rejected: %o",
    async (p) => {
      expect(await rejectionCode(insert(p))).toBe("23514");
    },
  );

  test("the edges of the range and zero accuracy are accepted", async () => {
    await insert({ lat: 90, lon: -180, accuracyM: 0 });
    await insert({ lat: -90, lon: 180 });
  });

  test("negative accuracy is rejected", async () => {
    expect(await rejectionCode(insert({ accuracyM: -0.5 }))).toBe("23514");
  });

  test("a point needs an account: an unknown user is rejected", async () => {
    expect(await rejectionCode(insert({ userId: randomUUID() }))).toBe("23503");
  });

  test("a point of a visit not received yet is accepted: visit_id has no key", async () => {
    const id = randomUUID();
    await inA(sql`INSERT INTO location_point (id, tenant_id, project_id, user_id, source, lat, lon,
        accuracy_m, measured_at, clock_skew_ms, visit_id)
      VALUES (${id}, ${A.tenant}, ${A.project}, ${A.user}, 'visit_start', 52.23, 21.01, 5,
        now(), 0, ${randomUUID()})`);
    const [row] = await q(`SELECT visit_id FROM location_point WHERE id = $1`, [id]);
    expect(row?.visit_id).toEqual(expect.any(String));
  });

  test("a repeated point (same id) is ignored and keeps the first values", async () => {
    const id = randomUUID();
    await insert({ id, lat: 10 });
    await insert({ id, lat: 20 });
    const rows = await q(`SELECT lat FROM location_point WHERE id = $1`, [id]);
    expect(rows).toEqual([{ lat: 10 }]);
  });

  test("received_at is set by the server", async () => {
    const id = randomUUID();
    await insert({ id });
    const [row] = await q<{ received_at: Date }>(
      `SELECT received_at FROM location_point WHERE id = $1`,
      [id],
    );
    expect(Date.now() - (row?.received_at.getTime() ?? 0)).toBeLessThan(60_000);
  });
});

describe("access of sfa_app (G-6, ADR-0124 п. 8)", () => {
  test("project A sees its points and none of project A2", async () => {
    const rows = await inA(
      sql`SELECT id FROM location_point WHERE id IN (${POINT_A}, ${POINT_A2})`,
    );
    expect(rows.rows).toEqual([{ id: POINT_A }]);
  });

  test("a point with the id of project A2 is not inserted under project A", async () => {
    expect(await rejectionCode(insert({ projectId: A2.project, userId: A2.user }))).toBe("42501");
  });

  test("a point never changes: no UPDATE", async () => {
    expect(
      await rejectionCode(inA(sql`UPDATE location_point SET lat = 0 WHERE id = ${POINT_A}`)),
    ).toBe("42501");
  });

  test("points of the project are deleted, points of project A2 are untouched", async () => {
    const id = randomUUID();
    await insert({ id });
    const deleted = await inA(
      sql`DELETE FROM location_point WHERE id IN (${id}, ${POINT_A2}) RETURNING id`,
    );
    expect(deleted.rows).toEqual([{ id }]);
    expect(await q(`SELECT id FROM location_point WHERE id = $1`, [POINT_A2])).toHaveLength(1);
  });

  test("the seed point of a visit points to a visit of the project", async () => {
    const [row] = await q(`SELECT visit_id FROM location_point WHERE id = $1`, [POINT_A]);
    expect(row?.visit_id).toBe(A_ROWS.visit);
  });
});
