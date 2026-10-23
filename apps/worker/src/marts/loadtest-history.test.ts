// The history generator of the load test (task 7.14, ADR-0093): `infra/loadtest/history.sql` on a
// small project (100 field workers, two weeks of visits, one week of answers). Its marts must be
// the rows the worker's rebuild gives from its working tables, and agree with each other: the same
// visit in `fact_visit`, `fact_answer`, `fact_photo` and `fact_plan`.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createAppDatabase } from "@sfa/db";
import { psqlStatements } from "@sfa/db/testing";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { migratedDatabase, query, type TestDatabase, withDatabase } from "../../test/db.ts";
import { rebuildProject } from "./rebuild.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const HISTORY = readFileSync(resolve(ROOT, "infra/loadtest/history.sql"), "utf8");
const TEMPLATE = readFileSync(resolve(ROOT, "demo/visit-template.json"), "utf8");

const WORKERS = 100;
/** Friday: two weeks of history are 10 working days, the last week 5. */
const UNTIL = "2026-10-16";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let tenant = "";
let project = "";

const q = <R extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: unknown[] = []) =>
  query<R>(db.ownerUrl, text, params);
const count = async (text: string, params: unknown[] = [project]) =>
  (await q<{ n: number }>(text, params))[0]?.n ?? -1;

/** As the schema owner, or as the superuser the stand uses (no foreign-key checks of bulk rows). */
async function runHistory(visitDays: number, answerDays: number, url = db.ownerUrl) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    for (const statement of psqlStatements(HISTORY, {
      project,
      until: UNTIL,
      visit_days: String(visitDays),
      answer_days: String(answerDays),
      part: "0",
      parts: "1",
    })) {
      await client.query(statement);
    }
  } finally {
    await client.end();
  }
}

/**
 * What `loadtest-setup` leaves, at a small size: field workers with ten outlets each on a weekly
 * route (two a day), 20 SKU, the matrix giving each outlet 8 of them, a focus list of 3, the demo
 * template published.
 */
async function base() {
  [{ id: tenant }] = (await q<{ id: string }>(
    `INSERT INTO tenant (name) VALUES ('Load') RETURNING id`,
  )) as [{ id: string }];
  [{ id: project }] = (await q<{ id: string }>(
    `INSERT INTO project (tenant_id, name, timezone) VALUES ($1, 'Load', 'Europe/Warsaw') RETURNING id`,
    [tenant],
  )) as [{ id: string }];
  const steps = [
    `INSERT INTO "user" (email, name)
     SELECT format('fw%s@loadtest.example', n), format('Worker %s', n) FROM generate_series(1, $3::int) n
     UNION ALL SELECT 'admin@loadtest.example', 'Admin'`,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     SELECT $1, $2, id, CASE WHEN email LIKE 'admin%' THEN 'project_admin' ELSE 'field_worker' END::membership_role
       FROM "user" WHERE email LIKE '%@loadtest.example'`,
    `INSERT INTO outlet (tenant_id, project_id, external_code, name, city, chain, timezone, latitude,
                         longitude, attributes)
     SELECT $1, $2, format('LT-%s', n), format('Shop %s', n), 'Gdańsk',
            CASE WHEN n % 2 = 0 THEN 'Grand Basket' END, 'Europe/Warsaw',
            CASE WHEN n % 7 <> 0 THEN 54.35 END, CASE WHEN n % 7 <> 0 THEN 18.6 END,
            jsonb_build_object('Format', CASE WHEN n % 2 = 0 THEN 'Hypermarket' ELSE 'Traditional' END)
       FROM generate_series(1, $3::int * 10) n`,
    `INSERT INTO product (tenant_id, project_id, external_code, name, category, attributes)
     SELECT $1, $2, format('SKU-%s', n), format('SKU %s', n),
            CASE WHEN n % 4 = 0 THEN 'Dairy' ELSE 'Snacks' END,
            jsonb_build_object('rrp', (2 + n * 0.5)::text)
       FROM generate_series(1, 20) n`,
    `INSERT INTO product_list (tenant_id, project_id, key, name, kind)
     VALUES ($1, $2, 'main_matrix', 'Main', 'matrix'), ($1, $2, 'focus_sku', 'Focus', 'static')`,
    `INSERT INTO outlet_assortment (tenant_id, project_id, list_id, outlet_id, product_id)
     SELECT $1, $2, l.id, o.id, pr.id
       FROM outlet o
       JOIN product_list l ON l.project_id = o.project_id AND l.key = 'main_matrix'
       JOIN product pr ON pr.project_id = o.project_id
        AND (substring(pr.external_code FROM 5)::int + substring(o.external_code FROM 4)::int) % 20 < 8
      WHERE o.project_id = $2`,
    `INSERT INTO product_list_item (tenant_id, project_id, list_id, product_id)
     SELECT $1, $2, l.id, pr.id FROM product_list l JOIN product pr ON pr.project_id = l.project_id
      WHERE l.project_id = $2 AND l.key = 'focus_sku' AND pr.external_code IN ('SKU-1', 'SKU-2', 'SKU-4')`,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     SELECT $1, $2, 1, $4::jsonb, id FROM "user" WHERE email = 'admin@loadtest.example'`,
    // Worker n has the outlets 10(n-1)+1 … 10n: two a day Monday to Friday, from today on.
    `INSERT INTO visit_plan_rule (tenant_id, project_id, user_id, outlet_id, weekdays, valid_from, position)
     SELECT $1, $2, u.id, o.id, ARRAY[1 + (k / 2)]::smallint[], '2026-10-22', 1 + k % 2
       FROM generate_series(1, $3::int) n
       JOIN "user" u ON u.email = format('fw%s@loadtest.example', n)
      CROSS JOIN generate_series(0, 9) k
       JOIN outlet o ON o.project_id = $2 AND o.external_code = format('LT-%s', (n - 1) * 10 + k + 1)`,
  ];
  // Values of the test only, written into the text: not every step uses every one.
  const values = [`'${tenant}'::uuid`, `'${project}'::uuid`, String(WORKERS)];
  for (const step of steps) {
    const text = step.replace(/\$([123])(::int)?/g, (_, n: string) => values[Number(n) - 1] ?? "");
    await q(text.replace("$4::jsonb", "$1::jsonb"), text.includes("$4") ? [TEMPLATE] : []);
  }
}

beforeAll(async () => {
  db = await migratedDatabase();
  app = createAppDatabase({ connectionString: db.appUrl, max: 2 });
  await base();
  await runHistory(14, 7);
}, 180_000);

afterAll(async () => {
  await app?.close();
});

describe("history.sql", () => {
  test("plans of the rules on working days, ~7 % missed and ~4 % cancelled", async () => {
    // 100 workers × 2 outlets a day × 10 working days.
    expect(await count(`SELECT count(*)::int AS n FROM visit_plan WHERE project_id = $1`)).toBe(
      WORKERS * 2 * 10,
    );
    const visits = await q<{ status: string; n: number }>(
      `SELECT status, count(*)::int AS n FROM visit WHERE project_id = $1 GROUP BY 1`,
      [project],
    );
    const by = {
      completed: 0,
      cancelled: 0,
      ...Object.fromEntries(visits.map((v) => [v.status, v.n])),
    };
    const all = WORKERS * 2 * 10;
    expect(by.completed).toBeGreaterThan(all * 0.84);
    expect(by.completed).toBeLessThan(all * 0.94);
    expect(by.cancelled).toBeGreaterThan(all * 0.02);
    expect(by.cancelled).toBeLessThan(all * 0.07);
    // Every visit serves its plan: same worker, outlet and day (the key checks it too).
    expect(
      await count(
        `SELECT count(*)::int AS n FROM visit v JOIN visit_plan vp ON vp.id = v.visit_plan_id
          WHERE v.project_id = $1 AND v.user_id = vp.user_id AND v.local_date = vp.plan_date`,
      ),
    ).toBe(by.completed + by.cancelled);
  });

  test("answers only in the last week, by the template: per SKU of the assortment, POS and promo by their conditions", async () => {
    expect(
      await count(
        `SELECT count(*)::int AS n FROM answer WHERE project_id = $1 AND local_date < $2::date - 6`,
        [project, UNTIL],
      ),
    ).toBe(0);
    // Each completed merch visit of the week answers on_shelf once per SKU of its outlet's matrix.
    const mismatched = await count(
      `SELECT count(*)::int AS n FROM visit v
        WHERE v.project_id = $1 AND v.status = 'completed' AND v.template_key = 'merch_visit'
          AND v.local_date >= $2::date - 6
          AND (SELECT count(*) FROM answer a WHERE a.visit_id = v.id AND a.question_key = 'on_shelf')
           <> (SELECT count(*) FROM outlet_assortment oa
                JOIN product_list l ON l.id = oa.list_id AND l.key = 'main_matrix'
               WHERE oa.outlet_id = v.outlet_id AND oa.active)`,
      [project, UNTIL],
    );
    expect(mismatched).toBe(0);
    // A price only where the SKU is on the shelf, a reason only where it is not.
    expect(
      await count(
        `SELECT count(*)::int AS n FROM answer s
           JOIN answer x ON x.visit_id = s.visit_id AND x.product_id = s.product_id
          WHERE s.project_id = $1 AND s.question_key = 'on_shelf'
            AND ((s.value = 'true' AND x.question_key = 'oos_reason')
              OR (s.value = 'false' AND x.question_key IN ('shelf_price', 'facings')))`,
      ),
    ).toBe(0);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM answer a
          WHERE a.project_id = $1 AND a.question_key = 'pos_types'
            AND NOT EXISTS (SELECT 1 FROM answer p WHERE p.visit_id = a.visit_id
                             AND p.question_key = 'pos_materials_present' AND p.value = 'true')`,
      ),
    ).toBe(0);
    // focus_check only in hypermarkets, over the 3 focus SKU.
    const focus = await q<{ format: string; skus: number }>(
      `SELECT DISTINCT o.attributes ->> 'Format' AS format,
              (SELECT count(*)::int FROM answer a WHERE a.visit_id = v.id AND a.question_key = 'on_shelf') AS skus
         FROM visit v JOIN outlet o ON o.id = v.outlet_id
        WHERE v.project_id = $1 AND v.template_key = 'focus_check' AND v.status = 'completed'
          AND v.local_date >= $2::date - 6`,
      [project, UNTIL],
    );
    expect(focus).toEqual([{ format: "Hypermarket", skus: 3 }]);
  });

  test("a rerun over the same days adds nothing, as the superuser of the stand too", async () => {
    const totals = () =>
      q(
        `SELECT (SELECT count(*) FROM visit_plan WHERE project_id = $1) AS plans,
                (SELECT count(*) FROM visit WHERE project_id = $1) AS visits,
                (SELECT count(*) FROM answer WHERE project_id = $1) AS answers,
                (SELECT count(*) FROM photo WHERE project_id = $1) AS photos`,
        [project],
      );
    const before = await totals();
    await runHistory(14, 7);
    const superuser = withDatabase(inject("pgUrl"), new URL(db.ownerUrl).pathname.slice(1));
    await runHistory(14, 7, superuser);
    expect(await totals()).toEqual(before);
  });

  test("its marts are what the worker's rebuild gives, and agree: the same visit in each", async () => {
    const facts = async () => {
      const rows: Record<string, unknown[]> = {};
      for (const [table, order] of [
        ["fact_visit", "visit_id"],
        ["fact_answer", "visit_id, question_key, product_id NULLS FIRST, val_option NULLS FIRST"],
        ["fact_photo", "photo_id"],
        ["fact_plan", "plan_id"],
      ] as const) {
        rows[table] = (
          await q(`SELECT * FROM rpt.${table} WHERE project_id = $1 ORDER BY ${order}`, [project])
        ).map(({ refreshed_at: _, ...row }) => row);
      }
      return rows;
    };
    const written = await facts();
    await rebuildProject(app, { tenantId: tenant, projectId: project });
    expect(await facts()).toEqual(written);

    const visits = await count(`SELECT count(*)::int AS n FROM visit WHERE project_id = $1`);
    expect(await count(`SELECT count(*)::int AS n FROM rpt.fact_visit WHERE project_id = $1`)).toBe(
      visits,
    );
    // Answers: one row per answer, a multiselect one per option, none for photo questions;
    // nothing without its visit fact.
    const answers = await count(
      `SELECT sum(CASE WHEN question_key = 'pos_types' THEN jsonb_array_length(value) ELSE 1 END)::int AS n
         FROM answer
        WHERE project_id = $1 AND question_key NOT IN ('shelf_photo_before', 'pos_photo', 'shelf_photo_after')`,
    );
    expect(answers).toBeGreaterThan(WORKERS * 5 * 2 * 5);
    expect(
      await count(`SELECT count(*)::int AS n FROM rpt.fact_answer WHERE project_id = $1`),
    ).toBe(answers);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM rpt.fact_answer fa
          WHERE fa.project_id = $1 AND NOT EXISTS (
            SELECT 1 FROM rpt.fact_visit fv
             WHERE fv.visit_id = fa.visit_id AND fv.visit_date = fa.visit_date
               AND fv.user_id = fa.user_id AND fv.outlet_id = fa.outlet_id
               AND fv.status = 'completed')`,
      ),
    ).toBe(0);
    // Values typed by the question: prices and facings as numbers, reasons as options.
    const typed = await q<{ question_key: string; filled: string }>(
      `SELECT question_key,
              CASE WHEN val_bool IS NOT NULL THEN 'bool' WHEN val_num IS NOT NULL THEN 'num'
                   WHEN val_option IS NOT NULL THEN 'option' WHEN val_date_from IS NOT NULL THEN 'date'
                   WHEN val_text IS NOT NULL THEN 'text' END AS filled
         FROM rpt.fact_answer WHERE project_id = $1 GROUP BY 1, 2 ORDER BY 1`,
      [project],
    );
    expect(Object.fromEntries(typed.map((t) => [t.question_key, t.filled]))).toEqual({
      comment: "text",
      facings: "num",
      nearest_expiry: "date",
      on_shelf: "bool",
      oos_reason: "option",
      planogram_compliant: "bool",
      pos_materials_present: "bool",
      pos_types: "option",
      promo_period: "date",
      promo_price: "num",
      promo_running: "bool",
      shelf_condition: "option",
      shelf_price: "num",
      shelf_share: "num",
    });
    expect(await count(`SELECT count(*)::int AS n FROM rpt.fact_photo WHERE project_id = $1`)).toBe(
      await count(`SELECT count(*)::int AS n FROM photo WHERE project_id = $1`),
    );
    // Every plan in fact_plan; the made ones carry their visit and its status.
    expect(
      await count(
        `SELECT count(*)::int AS n FROM rpt.fact_plan fp
           JOIN rpt.fact_visit fv ON fv.visit_id = fp.visit_id AND fv.status = fp.visit_status
          WHERE fp.project_id = $1`,
      ),
    ).toBe(visits);
    expect(await count(`SELECT count(*)::int AS n FROM rpt.fact_plan WHERE project_id = $1`)).toBe(
      WORKERS * 2 * 10,
    );
  });
});
