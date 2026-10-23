// The load-test project (task 7.14, ADR-0093) at a small size: built through the admin API without
// row errors; the visits of the peak day are built without being sent and the server accepts every
// one of them as k6 will send it; the history of `infra/loadtest/history.sql` passes the checks of
// the template, as a phone's answers would.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Answer, type Product, parseVisitConfig, validateAnswers } from "@sfa/config";
import { psqlStatements } from "@sfa/db/testing";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, USERS } from "../test/auth-fixture.ts";
import { query } from "../test/db.ts";
import { SURFACES } from "./app.ts";
import { addDays } from "./demo-visits.ts";
import {
  captureVisits,
  type LoadProject,
  loadOutlets,
  loadPlanRules,
  peakDay,
  setupLoadProject,
} from "./loadtest.ts";
import { type AuthDatabase, openAuthDatabase, operatorTokens } from "./modules/auth/index.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const demo = (file: string) => readFileSync(resolve(ROOT, "demo", file));
const WORKERS = 20;
const OUTLETS = 10;

let h: Harness;
let authDb: AuthDatabase;
let tokens: ReturnType<typeof operatorTokens>;
let project: LoadProject;
const token = async (email: string, app: "admin" | "mobile") => {
  const t = await tokens.issue(email, app);
  if (!t) throw new Error(`no account ${email}`);
  return t;
};
const owner = <R extends pg.QueryResultRow>(text: string, params: unknown[] = []) =>
  query<R>(h.db.ownerUrl, text, params);

beforeAll(async () => {
  h = await harness();
  authDb = openAuthDatabase(h.db.platformUrl);
  tokens = operatorTokens({
    db: authDb,
    jwtSecret: h.jwtSecret,
    now: h.now,
    logger: { warn: () => {} },
  });
  project = await setupLoadProject(
    {
      app: h.app,
      token: (email) => token(email, "admin"),
      demo,
      expandPlans: () => h.plans.expandAll(),
      log: () => {},
    },
    {
      platformAdmin: USERS.platformAdmin.email,
      tenant: "Load test",
      project: "Load test",
      workers: WORKERS,
      outletsPerWorker: OUTLETS,
      validFrom: "2025-09-01",
    },
  );
}, 240_000);
afterAll(async () => {
  await authDb?.close();
  await h?.close();
});

describe("load files", () => {
  test("outlets: worker by worker in one city, chains of the demo set, a tenth without a point", () => {
    const rows = loadOutlets(10, 50).map((r) => r.split(","));
    expect(rows).toHaveLength(500);
    expect(new Set(rows.slice(0, 50).map((r) => r[3]))).toHaveProperty("size", 1);
    expect(new Set(rows.map((r) => r[9]))).toEqual(
      new Set(["Hypermarket", "Supermarket", "Convenience", "Traditional"]),
    );
    expect(rows.filter((r) => r[7] === "")).toHaveLength(50);
  });

  test("plan: ten outlets a working day, in order", () => {
    const rows = loadPlanRules(1, 50, "2025-09-01").map((r) => r.split(","));
    expect(rows.filter((r) => r[2] === "Mon").map((r) => r[4])).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
    ]);
    expect(new Set(rows.map((r) => r[2]))).toEqual(new Set(["Mon", "Tue", "Wed", "Thu", "Fri"]));
  });

  test("the peak day is the last working day before today", () => {
    expect(peakDay("2026-10-15")).toBe("2026-10-14");
    expect(peakDay("2026-10-19")).toBe("2026-10-16");
    expect(peakDay("2026-10-18")).toBe("2026-10-16");
  });
});

describe("setupLoadProject", () => {
  test("the team, outlets, SKU, lists, template and plan go in without row errors", async () => {
    // Field workers, a supervisor per 20 of them and the Project admin, with passwords.
    expect(project.credentials).toHaveLength(WORKERS + 1 + 1);
    const [counts] = await owner<Record<string, number>>(
      `SELECT (SELECT count(*)::int FROM outlet WHERE project_id = $1) AS outlets,
              (SELECT count(*)::int FROM assignment WHERE project_id = $1 AND active) AS assigned,
              (SELECT count(*)::int FROM visit_plan_rule WHERE project_id = $1 AND active) AS rules,
              (SELECT count(*)::int FROM product WHERE project_id = $1) AS products,
              (SELECT count(DISTINCT outlet_id)::int FROM outlet_assortment WHERE project_id = $1) AS stocked,
              (SELECT max(version) FROM config_version WHERE project_id = $1) AS version,
              (SELECT report_params ->> 'rrp' FROM project WHERE id = $1) AS rrp`,
      [project.projectId],
    );
    expect(counts).toEqual({
      outlets: WORKERS * OUTLETS,
      assigned: WORKERS * OUTLETS,
      rules: WORKERS * OUTLETS,
      products: 150,
      stocked: WORKERS * OUTLETS,
      version: 1,
      rrp: "rrp",
    });
  });
});

describe("the peak and the history", () => {
  const day = peakDay("2026-10-15");
  const captured: { email: string; visit_id: string; body: Record<string, unknown> }[] = [];

  test("the visits of the peak day are built, not sent, and the server takes each one", async () => {
    const summary = await captureVisits(
      {
        app: h.app,
        clock: { now: h.now, set: (at) => h.advance((at.getTime() - h.now().getTime()) / 1000) },
        expandPlans: () => h.plans.expandAll(),
        token,
        photos: { before: [], after: [], other: [] },
        log: () => {},
      },
      { projectId: project.projectId, adminEmail: project.projectAdmin, day },
      h.now(),
      (visit) => captured.push(visit),
    );
    expect(summary.failures).toEqual([]);
    expect(summary.workers).toHaveLength(WORKERS);
    // Two outlets a day each, ~7 % missed.
    expect(captured.length).toBeGreaterThan(WORKERS * 2 * 0.8);
    expect(captured.length).toBe(summary.completed + summary.cancelled + summary.unplanned);
    expect(
      (
        await owner<{ n: number }>(`SELECT count(*)::int AS n FROM visit WHERE project_id = $1`, [
          project.projectId,
        ])
      )[0],
    ).toEqual({ n: 0 });

    for (const v of captured) {
      const res = await h.app.inject({
        method: "PUT",
        url: `${SURFACES.mobile.prefix}/projects/${project.projectId}/visits/${v.visit_id}`,
        headers: {
          authorization: `Bearer ${await token(v.email, "mobile")}`,
          "x-app-version": "99.0.0",
          "x-device-time": h.now().toISOString(),
        },
        payload: v.body,
      });
      expect(res.statusCode, res.body).toBe(201);
    }
    const linked = await owner<{ n: number }>(
      `SELECT count(*)::int AS n FROM visit WHERE project_id = $1 AND local_date = $2 AND visit_plan_id IS NOT NULL`,
      [project.projectId, day],
    );
    expect(linked[0]?.n).toBe(summary.completed + summary.cancelled);
  });

  test("history.sql: two weeks before the peak day; every answered visit passes the template", async () => {
    const client = new pg.Client({ connectionString: h.db.ownerUrl });
    await client.connect();
    try {
      for (const statement of psqlStatements(
        readFileSync(resolve(ROOT, "infra/loadtest/history.sql"), "utf8"),
        {
          project: project.projectId,
          until: addDays(day, -1),
          visit_days: "14",
          answer_days: "7",
          part: "0",
          parts: "1",
        },
      )) {
        await client.query(statement);
      }
    } finally {
      await client.end();
    }

    const [doc] = await owner<{ document: unknown }>(
      `SELECT document FROM config_version WHERE project_id = $1 AND version = 1`,
      [project.projectId],
    );
    const parsed = parseVisitConfig(doc?.document);
    if (!parsed.ok) throw new Error("the demo template does not parse");
    const templates = new Map(parsed.config.templates.map((t) => [t.key, t]));

    const visits = await owner<{
      id: string;
      template_key: string;
      local_date: string;
      outlet: Record<string, string>;
    }>(
      `SELECT v.id, v.template_key, v.local_date::text AS local_date,
              jsonb_strip_nulls(jsonb_build_object('city', o.city, 'region', o.region, 'chain', o.chain,
                                                   'channel', o.channel)) || o.attributes AS outlet
         FROM visit v JOIN outlet o ON o.id = v.outlet_id
        WHERE v.project_id = $1 AND v.status = 'completed' AND v.local_date < $2
          AND EXISTS (SELECT 1 FROM answer a WHERE a.visit_id = v.id)`,
      [project.projectId, day],
    );
    expect(visits.length).toBeGreaterThan(WORKERS * 2 * 4);
    const answers = await owner<{
      visit_id: string;
      key: string;
      product: string | null;
      value: unknown;
    }>(
      `SELECT a.visit_id, a.question_key AS key, a.product_id AS product, a.value
         FROM answer a WHERE a.project_id = $1 AND a.local_date < $2`,
      [project.projectId, day],
    );
    const byVisit = new Map<string, typeof answers>();
    for (const a of answers) byVisit.set(a.visit_id, [...(byVisit.get(a.visit_id) ?? []), a]);
    const sku = await owner<{
      outlet_id: string | null;
      block: string;
      id: string;
      attrs: Record<string, string>;
    }>(
      `SELECT oa.outlet_id, 'availability' AS block, pr.id,
              jsonb_strip_nulls(jsonb_build_object('brand', pr.brand, 'category', pr.category)) || pr.attributes AS attrs
         FROM outlet_assortment oa JOIN product pr ON pr.id = oa.product_id
         JOIN product_list l ON l.id = oa.list_id AND l.key = 'main_matrix'
        WHERE oa.project_id = $1 AND oa.active
       UNION ALL
       SELECT NULL, 'focus', pr.id,
              jsonb_strip_nulls(jsonb_build_object('brand', pr.brand, 'category', pr.category)) || pr.attributes
         FROM product_list_item li JOIN product pr ON pr.id = li.product_id
         JOIN product_list l ON l.id = li.list_id AND l.key = 'focus_sku'
        WHERE li.project_id = $1 AND li.active`,
      [project.projectId],
    );
    const outletOf = await owner<{ id: string; outlet_id: string }>(
      `SELECT id, outlet_id FROM visit WHERE project_id = $1`,
      [project.projectId],
    );
    const outletByVisit = new Map(outletOf.map((v) => [v.id, v.outlet_id]));
    const snapshot = (block: string, outlet: string | undefined): Product[] =>
      sku
        .filter((s) => s.block === block && (block === "focus" || s.outlet_id === outlet))
        .map((s) => ({ id: s.id, attrs: s.attrs }));

    const failures: string[] = [];
    for (const v of visits) {
      const template = templates.get(v.template_key);
      if (!template) throw new Error(`no template ${v.template_key}`);
      const outlet = outletByVisit.get(v.id);
      const list: Answer[] = (byVisit.get(v.id) ?? []).map((a) =>
        a.product === null
          ? { key: a.key, value: a.value }
          : { key: a.key, product: a.product, value: a.value },
      );
      const errors = validateAnswers(template, list, {
        outlet: v.outlet,
        snapshots: {
          availability: snapshot("availability", outlet),
          focus: snapshot("focus", outlet),
        },
        date: v.local_date,
      });
      if (errors.length > 0) failures.push(`${v.id}: ${JSON.stringify(errors.slice(0, 3))}`);
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  test("the photo report of k6 opens on the history: its ids pass the response schema", async () => {
    const res = await h.app.inject({
      method: "GET",
      url: `${SURFACES.admin.prefix}/projects/${project.projectId}/photo-report?from=${addDays(day, -14)}&to=${addDays(day, -1)}&limit=60`,
      headers: { authorization: `Bearer ${await token(project.projectAdmin, "admin")}` },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<{ visits: unknown[] }>().visits.length).toBeGreaterThan(0);
  });
});
