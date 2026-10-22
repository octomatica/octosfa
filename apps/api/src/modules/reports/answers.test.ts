// The report «Answers» (task 7.13, ADR-0087, S7-10): a row per answer with the value as in the
// visit card, photos as a count with the visit, pages of 500, at most 93 days, the supervisor's
// subtree, staff names hidden from the observer, the Excel export of the same columns.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ReportExportJob } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import type { PhotoStorage } from "../visits/index.ts";
import { decodeCursor, encodeCursor } from "./service.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const T = IDS.tenant;
/** 12:00 in Warsaw: today of the project is 2026-10-15. */
const START = new Date("2026-10-15T10:00:00Z");

const W = USERS.fieldWorker.id;
const X = USERS.twoProjects.id;
const S = USERS.supervisor.id;

const O1 = "0e000000-0000-4000-8000-000000000001";
const O2 = "0e000000-0000-4000-8000-000000000002";
const P1 = "0f000000-0000-4000-8000-000000000001";
const P2 = "0f000000-0000-4000-8000-000000000002";
const V1 = "1a000000-0000-4000-8000-000000000001";
const V2 = "1a000000-0000-4000-8000-000000000002";
const V4 = "1a000000-0000-4000-8000-000000000004";
/** A visit with 600 answers on 2026-10-01: pages. */
const V9 = "1a000000-0000-4000-8000-000000000009";

const storage: PhotoStorage = {
  uploadUrl: async () => {
    throw new Error("not used");
  },
  putObject: async () => {},
  objectSize: async () => undefined,
  deleteObject: async () => {},
  downloadUrl: async (key, now) => ({ url: `https://files.test/${key}`, expiresAt: now }),
};

async function seed(db: TestDatabase) {
  const owner = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);
  const document = JSON.parse(
    readFileSync(new URL("../../../../../demo/visit-template.json", import.meta.url), "utf8"),
  );
  await owner(
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 1, $3::jsonb, $4)`,
    [T, P, JSON.stringify({ ...document, config_version: 1 }), USERS.projectAdmin.id],
  );
  await owner(
    `UPDATE project SET current_config_version_id = (SELECT id FROM config_version WHERE project_id = $1) WHERE id = $1`,
    [P],
  );
  await owner(
    "UPDATE project_membership SET supervisor_id = $1 WHERE project_id = $2 AND user_id = $3",
    [S, P, W],
  );
  for (const [user, name, supervisor] of [
    [W, "Anna", S],
    [X, "Boris", null],
    [S, "Sam", null],
  ] as const) {
    await owner(
      `INSERT INTO rpt.dim_user (tenant_id, project_id, user_id, name, role, supervisor_id)
       VALUES ($1, $2, $3, $4, 'field_worker', $5)`,
      [T, P, user, name, supervisor],
    );
  }
  await owner(
    `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, chain, region, timezone, active)
     VALUES ($1, $2, $3, 'O1', 'Shop One', 'Zabka', 'North', 'Europe/Warsaw', true),
            ($1, $2, $4, 'O2', 'Shop Two', 'Biedronka', 'South', 'Europe/Warsaw', true)`,
    [T, P, O1, O2],
  );
  await owner(
    `INSERT INTO rpt.dim_product (tenant_id, project_id, product_id, external_code, name, active)
     VALUES ($1, $2, $3, 'P1', 'Cola', true), ($1, $2, $4, 'P2', 'Water', true)`,
    [T, P, P1, P2],
  );
  for (const [id, user, outlet, date] of [
    [V1, W, O1, "2026-10-14"],
    [V2, W, O2, "2026-10-15"],
    [V4, X, O2, "2026-10-13"],
    [V9, W, O1, "2026-10-01"],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, supervisor_id, outlet_id,
         config_version, template_key, status, started_at, finished_at, revision, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 'merch_visit', 'completed', $8, $8, 1, $8)`,
      [T, P, id, date, user, user === W ? S : null, outlet, `${date}T08:00:00Z`],
    );
  }
  const answer = (
    visitId: string,
    user: string,
    outlet: string,
    date: string,
    key: string,
    product: string | null,
    v: { bool?: boolean; num?: string; text?: string; option?: string; from?: string; to?: string },
  ) =>
    owner(
      `INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id, product_id,
         question_key, val_bool, val_num, val_text, val_option, val_date_from, val_date_to)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        T,
        P,
        visitId,
        date,
        user,
        outlet,
        product,
        key,
        v.bool ?? null,
        v.num ?? null,
        v.text ?? null,
        v.option ?? null,
        v.from ?? null,
        v.to ?? null,
      ],
    );
  const v1 = [V1, W, O1, "2026-10-14"] as const;
  await answer(...v1, "on_shelf", P1, { bool: true });
  await answer(...v1, "on_shelf", P2, { bool: false });
  await answer(...v1, "shelf_price", P1, { num: "5.50" });
  await answer(...v1, "promo_period", null, { from: "2026-10-10", to: "2026-10-20" });
  await answer(...v1, "shelf_condition", null, { option: "good" });
  await answer(...v1, "pos_types", null, { option: "wobbler" });
  await answer(...v1, "pos_types", null, { option: "poster" });
  const v2 = [V2, W, O2, "2026-10-15"] as const;
  await answer(...v2, "comment", null, { text: "Shelf moved; ask the manager" });
  await answer(...v2, "facings", P1, { num: "3" });
  await answer(...v2, "nearest_expiry", P1, { from: "2026-11-30", to: "2026-11-30" });
  await answer(V4, X, O2, "2026-10-13", "on_shelf", P1, { bool: true });
  // 600 answers of one visit: two pages and a bit.
  await owner(
    `INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id, question_key, val_text)
     SELECT $1, $2, $3, '2026-10-01', $4, $5, 'k' || lpad(n::text, 3, '0'), 'v' || n
       FROM generate_series(1, 600) AS n`,
    [T, P, V9, W, O1],
  );
  // Two photos of a question in V1, one of a task (not an answer).
  for (const [key, task] of [
    ["shelf_photo_before", null],
    ["shelf_photo_before", null],
    [null, randomUUID()],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_photo (tenant_id, project_id, photo_id, visit_id, visit_date, user_id, outlet_id,
         question_key, task_id, source, taken_at, storage_key)
       VALUES ($1, $2, $3, $4, '2026-10-14', $5, $6, $7, $8, 'camera', '2026-10-14T08:01:00Z', 'k')`,
      [T, P, randomUUID(), V1, W, O1, key, task],
    );
  }
}

let h: Harness;
const tokens = { admin: "", supervisor: "", observer: "" };
let answersId = "";

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

const call = (method: "GET" | "POST" | "PATCH", url: string, token: string, payload?: object) =>
  h.app.inject({
    method,
    url: `${ADMIN}${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload }),
  });

beforeAll(async () => {
  h = await harness(undefined, { seed, start: START, storage });
  tokens.admin = await adminToken(USERS.projectAdmin.email);
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.observer = await adminToken(USERS.observer.email);
  const list = await call("GET", `/projects/${P}/reports`, tokens.admin);
  expect(list.statusCode, list.body).toBe(200);
  answersId = list.json().find((r: { template_key: string }) => r.template_key === "answers").id;
});

afterAll(async () => {
  await h?.close();
});

type Cell = string | number | boolean | null;
type Result = {
  columns: {
    field: string;
    label: string;
    type: string;
    hidden: boolean;
    currency: string | null;
    options: Record<string, string> | null;
  }[];
  rows: Cell[][];
  labels: Record<string, string>;
  truncated: boolean;
  next_cursor: string | null;
};

const LAST_WEEK = { from: "2026-10-09", to: "2026-10-15" };

async function runAnswers(token = tokens.admin, body: object = {}) {
  return call("POST", `/projects/${P}/reports/${answersId}/run`, token, body);
}

async function rows(token = tokens.admin, body: object = {}): Promise<Result> {
  const res = await runAnswers(token, body);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

/** Rows as `date visit question SKU → value (type)`. */
const brief = (r: Result) =>
  r.rows.map(
    (row) =>
      `${row[0]} ${row[5]} ${row[6] === null ? "-" : r.labels[row[6] as string]} = ${row[7]} (${row[8]})`,
  );

describe("S7-10: a row per answer, the value as in the visit card", () => {
  test("the report is standard, for the client too, with the 7 days of the template", async () => {
    const list = await call("GET", `/projects/${P}/reports`, tokens.admin);
    const entry = list.json().find((r: { template_key: string }) => r.template_key === "answers");
    expect(entry).toMatchObject({ title: "Answers", visible_to_client: true, missing_params: [] });
    expect(entry.views[0]).toMatchObject({ view: "answers" });
  });

  test("columns are fixed, two of them hidden data of the row", async () => {
    const r = await rows();
    expect(r.columns.map((c) => [c.field, c.label, c.type, c.hidden])).toEqual([
      ["sys.date", "Date", "date", false],
      ["sys.outlet", "Outlet", "outlet", false],
      ["attr.outlet.chain", "Chain", "text", false],
      ["attr.outlet.region", "Region", "text", false],
      ["sys.user", "Staff member", "user", false],
      ["sys.question", "Question", "question", false],
      ["sys.product", "SKU", "product", false],
      ["answer.value", "Value", "answer", false],
      ["answer.type", "Type", "text", true],
      ["answer.visit", "Visit", "text", true],
    ]);
    const question = r.columns[5];
    expect(question?.options?.pos_types).toBe("Which POS materials?");
    expect(r.columns[7]?.currency).toBe(document().currency);
  });

  test("the template's 7 days: newest first, values by type, photos counted", async () => {
    const r = await rows();
    expect(r.truncated).toBe(false);
    expect(r.next_cursor).toBeNull();
    expect(brief(r)).toEqual([
      "2026-10-15 comment - = Shelf moved; ask the manager (text)",
      "2026-10-15 facings Cola = 3 (number)",
      "2026-10-15 nearest_expiry Cola = 2026-11-30 (date)",
      "2026-10-14 on_shelf Cola = true (boolean)",
      "2026-10-14 on_shelf Water = false (boolean)",
      "2026-10-14 pos_types - = Poster, Wobbler (multiselect)",
      "2026-10-14 promo_period - = 2026-10-10/2026-10-20 (daterange)",
      "2026-10-14 shelf_condition - = Clean and full (select)",
      "2026-10-14 shelf_photo_before - = 2 (photo)",
      "2026-10-14 shelf_price Cola = 5.50 (money)",
      "2026-10-13 on_shelf Cola = true (boolean)",
    ]);
    const photo = r.rows.find((row) => row[8] === "photo");
    expect(photo?.[9]).toBe(V1);
    const first = r.rows[0] as Cell[];
    expect([first[1], first[2], first[3], first[4]]).toEqual([O2, "Biedronka", "South", W]);
    expect(r.labels).toMatchObject({ [O2]: "Shop Two", [W]: "Anna", [X]: "Boris", [P1]: "Cola" });
  });

  test("filters of the screen: question, chain, SKU, employee", async () => {
    const only = async (filters: object) =>
      brief(await rows(tokens.admin, { period: LAST_WEEK, filters }));
    expect(await only({ field: "sys.question", op: "eq", value: "on_shelf" })).toHaveLength(3);
    expect(await only({ field: "attr.outlet.chain", op: "eq", value: "Zabka" })).toHaveLength(7);
    expect(await only({ field: "sys.product", op: "eq", value: P2 })).toEqual([
      "2026-10-14 on_shelf Water = false (boolean)",
    ]);
    expect(await only({ field: "sys.user", op: "eq", value: X })).toEqual([
      "2026-10-13 on_shelf Cola = true (boolean)",
    ]);
    // A question without photos asked of photos: none.
    expect(
      await only({ field: "sys.question", op: "in", value: ["shelf_photo_before", "comment"] }),
    ).toHaveLength(2);
  });
});

describe("choices of the screen's filters (ADR-0087 п. 2)", () => {
  test("a table of SKUs or questions without metrics lists the ones answered", async () => {
    const choices = async (field: string) => {
      const res = await call("POST", `/projects/${P}/report-runs`, tokens.admin, {
        definition: { schema_version: 1, title: "C", view: "table", rows: [field], limit: 1000 },
        period: LAST_WEEK,
      });
      expect(res.statusCode, res.body).toBe(200);
      return (res.json() as Result).rows.map((row) => row[0]);
    };
    expect(new Set(await choices("sys.product"))).toEqual(new Set([P1, P2, null]));
    expect(await choices("sys.question")).toEqual(
      expect.arrayContaining(["on_shelf", "comment", "pos_types"]),
    );
  });
});

describe("pages of 500 (ADR-0087 п. 5)", () => {
  const DAY = { period: { from: "2026-10-01", to: "2026-10-01" } };

  test("the first page has 500 rows and a cursor; the next one goes on without a repeat", async () => {
    const first = await rows(tokens.admin, DAY);
    expect(first.rows).toHaveLength(500);
    expect(first.truncated).toBe(true);
    expect(first.next_cursor).not.toBeNull();
    const second = await rows(tokens.admin, { ...DAY, cursor: first.next_cursor });
    expect(second.rows).toHaveLength(100);
    expect(second.truncated).toBe(false);
    expect(second.next_cursor).toBeNull();
    const keys = [...first.rows, ...second.rows].map((r) => r[5]);
    expect(new Set(keys).size).toBe(600);
    expect(keys).toEqual([...keys].sort());
  });

  test("a cursor of another view or a broken one is refused", async () => {
    const reports = (await call("GET", `/projects/${P}/reports`, tokens.admin)).json();
    const plan = reports.find(
      (r: { template_key: string }) => r.template_key === "plan_completion",
    );
    const cursor = encodeCursor(["2026-10-01", O1, "x", O1, null, "k001", null], [0, 1, 5, 3]);
    const other = await call("POST", `/projects/${P}/reports/${plan.id}/run`, tokens.admin, {
      cursor,
    });
    expect(other.statusCode).toBe(400);
    expect(other.json().message).toContain("body/cursor");
    for (const broken of ["nope", Buffer.from('["2026-13-40","x","q",""]').toString("base64url")]) {
      const res = await runAnswers(tokens.admin, { ...DAY, cursor: broken });
      expect(res.statusCode, broken).toBe(400);
    }
  });

  test("cursors carry the key of a row", () => {
    const cursor = encodeCursor(["2026-10-01", V9, "k500", null], [0, 1, 2, 3]);
    expect(decodeCursor(cursor)).toEqual({
      date: "2026-10-01",
      visitId: V9,
      question: "k500",
      product: "",
    });
    expect(decodeCursor(Buffer.from('["2026-10-01","x","q",""]').toString("base64url"))).toBe(
      undefined,
    );
    expect(decodeCursor(Buffer.from("{}").toString("base64url"))).toBeUndefined();
  });
});

describe("at most 93 days (RFC-5)", () => {
  test("93 days run, 94 are refused with the reason", async () => {
    expect(
      (await runAnswers(tokens.admin, { period: { from: "2026-07-15", to: "2026-10-15" } }))
        .statusCode,
    ).toBe(200);
    const res = await runAnswers(tokens.admin, {
      period: { from: "2026-07-14", to: "2026-10-15" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain("Answers: the period is up to 93 days");
  });

  test("a definition without a period is refused", async () => {
    const res = await call("POST", `/projects/${P}/report-runs`, tokens.admin, {
      definition: { schema_version: 1, title: "A", view: "answers" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain("93 days");
  });
});

describe("who sees what", () => {
  test("a supervisor sees the answers of their subtree only", async () => {
    const r = await rows(tokens.supervisor);
    expect(new Set(r.rows.map((row) => row[4]))).toEqual(new Set([W]));
    expect(r.rows).toHaveLength(10);
  });

  test("the observer sees «Staff member» instead of names when they are hidden", async () => {
    const shown = await rows(tokens.observer);
    expect(shown.rows).toHaveLength(11);
    expect(shown.labels[W]).toBe("Anna");
    const hide = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      hide_staff_names: true,
    });
    expect(hide.statusCode, hide.body).toBe(200);
    try {
      const hidden = await rows(tokens.observer);
      expect(hidden.columns[4]).toMatchObject({
        field: "sys.user",
        label: "Staff member",
        type: "text",
      });
      expect(new Set(hidden.rows.map((row) => row[4]))).toEqual(new Set(["Staff member"]));
      expect(JSON.stringify(hidden)).not.toContain(W);
      expect(JSON.stringify(hidden)).not.toContain("Anna");
      // Project admin still sees names.
      expect((await rows(tokens.admin)).labels[W]).toBe("Anna");
      const byUser = await runAnswers(tokens.observer, {
        filters: { field: "sys.user", op: "eq", value: W },
      });
      expect(byUser.statusCode).toBe(400);
    } finally {
      await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
        hide_staff_names: false,
      });
    }
  });
});

describe("Excel by the same path (ADR-0087 п. 8)", () => {
  test("the export has the columns of the screen, the hidden ones marked, no cursor or page", async () => {
    const res = await call("POST", `/projects/${P}/exports`, tokens.admin, {
      kind: "excel",
      report_id: answersId,
      period: LAST_WEEK,
    });
    expect(res.statusCode, res.body).toBe(202);
    const [row] = await query<{ job: ReportExportJob }>(
      h.db.ownerUrl,
      "SELECT job FROM report_export WHERE id = $1",
      [res.json().id],
    );
    const job = row?.job as ReportExportJob;
    if (job.kind !== "excel") throw new Error("not excel");
    const [sheet] = job.sheets;
    expect(sheet?.name).toBe("Answers");
    expect(sheet?.columns.map((c) => c.field)).toEqual([
      "sys.date",
      "sys.outlet",
      "attr.outlet.chain",
      "attr.outlet.region",
      "sys.user",
      "sys.question",
      "sys.product",
      "answer.value",
      "answer.type",
      "answer.visit",
    ]);
    expect(sheet?.columns.filter((c) => c.hidden).map((c) => c.field)).toEqual([
      "answer.type",
      "answer.visit",
    ]);
    expect(sheet?.query.params).toContain(1_000_001);
    expect(sheet?.query.text).not.toContain(W);
  });
});

function document(): { currency: string } {
  return JSON.parse(
    readFileSync(new URL("../../../../../demo/visit-template.json", import.meta.url), "utf8"),
  );
}
