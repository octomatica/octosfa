// RFC-5 limits of reports (S5-11, ADR-0065 п. 8): a query over `statement_timeout` is stopped
// with «too heavy», a heavy query without a place within the wait is refused, both in the journal.
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const ADMIN = SURFACES.admin.prefix;

/** Many answers of one question: a median over them takes far more than a millisecond. */
async function seed(db: TestDatabase) {
  await query(
    db.ownerUrl,
    `INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id,
       question_key, val_num)
     SELECT $1, $2, gen_random_uuid(), DATE '2026-10-01' + (i % 14), $3, gen_random_uuid(), 'price', i
       FROM generate_series(1, 300000) AS i`,
    [IDS.tenant, IDS.project, USERS.fieldWorker.id],
  );
}

const MEDIAN = {
  schema_version: 1,
  title: "Median by outlet",
  view: "table",
  rows: ["sys.outlet"],
  metrics: [{ field: "q.price", agg: "median" }],
  limit: 10,
};

const hosts: Harness[] = [];

async function adminToken(h: Harness): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email: USERS.projectAdmin.email, password: PASSWORD },
  });
  return res.json().access_token;
}

/** A config with one money question `price`, so that the catalog knows it. */
async function publish(db: TestDatabase) {
  const document = {
    schema_version: 1,
    config_version: 1,
    published_at: "2026-10-01T00:00:00Z",
    currency: "PLN",
    templates: [
      {
        key: "visit",
        title: "Visit",
        blocks: [
          {
            key: "b",
            title: "B",
            repeat: { mode: "single" },
            questions: [{ key: "price", type: "money", label: "Price" }],
          },
        ],
      },
    ],
  };
  await query(
    db.ownerUrl,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 1, $3::jsonb, $4)`,
    [IDS.tenant, IDS.project, JSON.stringify(document), USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `UPDATE project SET current_config_version_id = (SELECT id FROM config_version WHERE project_id = $1) WHERE id = $1`,
    [IDS.project],
  );
  await seed(db);
}

let slow: Harness;
let narrow: Harness;

beforeAll(async () => {
  const start = new Date("2026-10-15T10:00:00Z");
  slow = await harness(undefined, {
    seed: publish,
    start,
    reportLimits: { timeoutMs: 1, heavyPerProject: 2, waitMs: 1000 },
  });
  narrow = await harness(undefined, {
    seed: publish,
    start,
    reportLimits: { timeoutMs: 60_000, heavyPerProject: 1, waitMs: 1 },
  });
  hosts.push(slow, narrow);
}, 120_000);

afterAll(async () => {
  await Promise.all(hosts.map((h) => h.close()));
});

const run = (h: Harness, token: string) =>
  h.app.inject({
    method: "POST",
    url: `${ADMIN}/projects/${IDS.project}/report-runs`,
    headers: { authorization: `Bearer ${token}` },
    payload: { definition: MEDIAN },
  });

test("a query over the time limit — 422 report_too_heavy, journal «timeout»", async () => {
  const res = await run(slow, await adminToken(slow));
  expect(res.statusCode, res.body).toBe(422);
  expect(res.json()).toMatchObject({ code: "report_too_heavy" });
  const line = slow.sink.lines.filter((l) => l.event === "reports.query").at(-1);
  expect(line).toMatchObject({ outcome: "timeout", heavy: true, rows: 0 });
});

test("no place for a heavy query within the wait — 429 report_busy; the first one runs", async () => {
  const token = await adminToken(narrow);
  const answers = await Promise.all([run(narrow, token), run(narrow, token)]);
  expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 429]);
  const busy = answers.find((r) => r.statusCode === 429);
  expect(busy?.json()).toMatchObject({ code: "report_busy" });
  const outcomes = narrow.sink.lines
    .filter((l) => l.event === "reports.query")
    .map((l) => l.outcome)
    .sort();
  expect(outcomes).toEqual(["busy", "ok"]);
  // The wait for a place is journaled apart from the query itself.
  const refused = narrow.sink.lines.find(
    (l) => l.event === "reports.query" && l.outcome === "busy",
  );
  expect(refused).toMatchObject({ ms: 0 });
  // A 1 ms timer can fire a fraction of a millisecond early by `performance.now()`, so the
  // rounded wait may be 0; the journal still carries it as a whole number of milliseconds.
  expect(Number.isInteger(refused?.wait_ms)).toBe(true);
  expect(refused?.wait_ms).toBeGreaterThanOrEqual(0);
  // The place is free again.
  expect((await run(narrow, token)).statusCode).toBe(200);
});
