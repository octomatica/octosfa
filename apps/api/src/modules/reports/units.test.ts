// Pure parts of reports (ADR-0065): relative dates, the screen's filters, the semaphore of heavy
// queries, the question part of the catalog, and the compiled SQL — values only as parameters.
import { readFileSync } from "node:fs";
import type { ReportDefinition } from "@sfa/config";
import { PgDialect, sql } from "@sfa/db";
import { describe, expect, test } from "vitest";
import { projectCatalog, questionPart } from "./catalog.ts";
import { CompileError, compileReport } from "./compiler.ts";
import { addDays, isCalendarDate, localDate, relativePeriod } from "./dates.ts";
import { withScreen } from "./screen.ts";
import { Semaphore } from "./semaphore.ts";

const demo = JSON.parse(
  readFileSync(new URL("../../../../../demo/visit-template.json", import.meta.url), "utf8"),
);

describe("dates", () => {
  test("relative periods on a day, in the project's time zone", () => {
    expect(relativePeriod("today", "2026-03-01")).toEqual({ from: "2026-03-01", to: "2026-03-01" });
    expect(relativePeriod("last_7_days", "2026-03-01")).toEqual({
      from: "2026-02-23",
      to: "2026-03-01",
    });
    expect(relativePeriod("last_30_days", "2026-03-01").from).toBe("2026-01-31");
    expect(relativePeriod("this_month", "2026-03-17")).toEqual({
      from: "2026-03-01",
      to: "2026-03-17",
    });
    expect(relativePeriod("prev_month", "2026-03-17")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(relativePeriod("prev_month", "2026-01-05")).toEqual({
      from: "2025-12-01",
      to: "2025-12-31",
    });
    // 23:30 UTC is already the next day in Warsaw.
    expect(localDate(new Date("2026-10-14T23:30:00Z"), "Europe/Warsaw")).toBe("2026-10-15");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(isCalendarDate("2026-02-29")).toBe(false);
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2026-1-01")).toBe(false);
  });
});

describe("screen filters", () => {
  const def: ReportDefinition = {
    schema_version: 1,
    title: "T",
    view: "table",
    rows: ["sys.user"],
    filters: {
      all: [
        { field: "sys.date", op: "between", value: { relative: "last_7_days" } },
        { not: { field: "q.promo", op: "active_on", value: { relative: "today" } } },
      ],
    },
  };
  test("the period replaces conditions on sys.date, the date — active_on; filters join by all", () => {
    const out = withScreen(def, {
      period: { from: "2026-10-01", to: "2026-10-05" },
      date: "2026-10-03",
      filters: { field: "attr.outlet.chain", op: "eq", value: "A" },
    });
    expect(out.filters).toEqual({
      all: [
        {
          all: [
            { field: "sys.date", op: "between", value: { from: "2026-10-01", to: "2026-10-05" } },
            { not: { field: "q.promo", op: "active_on", value: "2026-10-03" } },
          ],
        },
        { field: "attr.outlet.chain", op: "eq", value: "A" },
      ],
    });
  });
  test("a period without a date condition is added; nothing given — the same definition", () => {
    const bare: ReportDefinition = {
      ...def,
      filters: { any: [{ field: "sys.user", op: "eq", value: "x" }] },
    };
    const period = { from: { relative: "today" as const }, to: { relative: "today" as const } };
    expect(withScreen(bare, { period }).filters).toEqual({
      all: [bare.filters, { field: "sys.date", op: "between", value: period }],
    });
    const none: ReportDefinition = { schema_version: 1, title: "T", view: "photos" };
    expect(withScreen(none, {})).toBe(none);
    expect(withScreen(none, { period }).filters).toEqual({
      field: "sys.date",
      op: "between",
      value: period,
    });
  });
});

describe("semaphore", () => {
  test("at most `limit` per key; the next waits, takes a freed place, or gives up", async () => {
    const s = new Semaphore(1, 30);
    const first = await s.acquire("a");
    expect(first).toBeTypeOf("function");
    const other = await s.acquire("b");
    expect(other).toBeTypeOf("function");
    const waiting = s.acquire("a");
    first?.();
    first?.(); // releasing twice frees once
    const second = await waiting;
    expect(second).toBeTypeOf("function");
    expect(await s.acquire("a")).toBeUndefined();
    second?.();
    const third = await s.acquire("a");
    expect(third).toBeTypeOf("function");
    third?.();
    other?.();
  });
});

describe("catalog", () => {
  test("questions of every version: the latest label and type; absent from the latest — archived", () => {
    const v1 = {
      ...demo,
      config_version: 1,
      currency: "EUR",
      templates: [
        {
          key: "t",
          title: "T",
          blocks: [
            {
              key: "b",
              title: "B",
              repeat: { mode: "single" },
              questions: [
                { key: "gone", type: "text", label: "Gone" },
                { key: "kind", type: "select", label: "Old", options: [{ key: "a", label: "A" }] },
              ],
            },
          ],
        },
      ],
    };
    const v2 = {
      ...v1,
      config_version: 2,
      currency: "PLN",
      templates: [
        {
          ...v1.templates[0],
          blocks: [
            {
              ...v1.templates[0].blocks[0],
              questions: [
                { key: "kind", type: "select", label: "Kind", options: [{ key: "b", label: "B" }] },
              ],
            },
          ],
        },
      ],
    };
    const part = questionPart([v1, "not a config", v2]);
    expect(part.currency).toBe("PLN");
    const byId = new Map(part.fields.map((f) => [f.id, f]));
    expect(byId.get("q.gone")).toMatchObject({ archived: true, dimension: false });
    expect(byId.get("q.kind")).toMatchObject({
      label: "Kind",
      archived: false,
      options: { a: "A", b: "B" },
    });
    const catalog = projectCatalog(part, {
      outlet: [{ key: "chain", name: "dup", active: true }],
      product: [],
    });
    expect(catalog.fields.get("attr.outlet.chain")?.label).toBe("Chain");
  });
});

describe("compiled SQL", () => {
  const catalog = projectCatalog(questionPart([demo]), {
    outlet: [{ key: "Format", name: "Format", active: true }],
    product: [{ key: "rrp", name: "RRP", active: true }],
  });
  const ctx = {
    catalog,
    today: "2026-10-15",
    now: new Date("2026-10-15T10:00:00Z"),
    timezone: "Europe/Warsaw",
    team: ["0c000000-0000-4000-8000-000000000005"],
    lastPullAt: (u: ReturnType<typeof sql>) => sql`(SELECT NULL::timestamptz WHERE ${u} IS NULL)`,
  };
  const render = (def: unknown) =>
    new PgDialect().sqlToQuery(compileReport(def as ReportDefinition, ctx).query);

  test("values, keys and the scope are parameters, never text of the query", () => {
    const evil = "'; DROP TABLE rpt.fact_visit; --";
    const q = render({
      schema_version: 1,
      title: "T",
      view: "pivot",
      rows: ["attr.outlet.Format", "sys.supervisor"],
      columns: [{ field: "sys.date", grain: "week" }],
      metrics: [
        { field: "q.on_shelf", agg: "share_false" },
        { field: "sys.visits" },
        { field: "q.shelf_price", agg: "deviation_pct", baseline: "attr.product.rrp" },
      ],
      filters: {
        all: [
          { field: "attr.outlet.chain", op: "in", value: [evil] },
          { field: "q.shelf_condition", op: "neq", value: "good" },
        ],
      },
    });
    expect(q.sql).not.toContain("DROP");
    expect(q.sql).not.toContain("Format");
    expect(q.sql).not.toContain("on_shelf");
    expect(q.params).toContain(evil);
    expect(q.params).toContain("Format");
    // The scope is in every source: answers of on_shelf, answers of shelf_price, visits.
    expect(q.params.filter((p) => p === ctx.team[0])).toHaveLength(3);
  });

  test("every view compiles; KPI has no limit, the photo feed its page", () => {
    const kpi = compileReport(
      { schema_version: 1, title: "K", view: "kpi", metrics: [{ field: "sys.tasks_overdue" }] },
      ctx,
    );
    expect(kpi.limit).toBeUndefined();
    expect(kpi.sources).toEqual(["task"]);
    expect(kpi.heavy).toBe(false);
    const photos = compileReport({ schema_version: 1, title: "P", view: "photos" }, ctx);
    expect(photos.limit).toBe(60);
    expect(photos.columns[0]?.field).toBe("photo.id");
    const table = compileReport(
      { schema_version: 1, title: "T", view: "table", rows: ["sys.outlet", "q.promo_period"] },
      ctx,
    );
    expect(table.sources).toEqual(["q.promo_period"]);
    expect(table.heavy).toBe(true);
  });

  test("refusals carry the path", () => {
    const attempt = (def: unknown) => {
      try {
        compileReport(def as ReportDefinition, ctx);
      } catch (err) {
        if (err instanceof CompileError) return `${err.path}: ${err.message}`;
        throw err;
      }
      return "compiled";
    };
    const base = { schema_version: 1, title: "T", view: "table", rows: ["sys.user"] };
    expect(attempt({ ...base, rows: [{ field: "sys.user", grain: "week" }] })).toBe(
      "rows.0.grain: grain is for a date dimension",
    );
    expect(attempt({ ...base, metrics: [{ field: "sys.date" }] })).toBe(
      "metrics.0.field: sys.date is not a metric",
    );
    expect(
      attempt({
        ...base,
        metrics: [{ field: "q.shelf_price", agg: "deviation_pct", baseline: "attr.outlet.chain" }],
      }),
    ).toBe("metrics.0.baseline: baseline is a SKU attribute");
    expect(
      attempt({ ...base, rows: ["sys.outlet"], metrics: [{ field: "sys.last_sync_at" }] }),
    ).toBe("rows.0: sys.outlet cannot be combined with staff metrics");
    expect(
      attempt({ ...base, filters: { field: "sys.visit_status", op: "eq", value: "done" } }),
    ).toBe("filters.value: Visit status is completed or cancelled");
    expect(
      attempt({ ...base, filters: { field: "q.shelf_price", op: "between", value: "x" } }),
    ).toBe("filters.value: between takes {from, to}");
    expect(attempt({ ...base, filters: { field: "sys.planned", op: "gt", value: true } })).toBe(
      "filters.op: gt does not apply to sys.planned",
    );
  });

  describe("«Answers» (ADR-0087)", () => {
    const answers = (filters?: unknown) =>
      ({
        schema_version: 1,
        title: "A",
        view: "answers",
        ...(filters === undefined ? {} : { filters }),
      }) as ReportDefinition;
    const week = { field: "sys.date", op: "between", value: { relative: "last_7_days" } };
    const refusal = (def: ReportDefinition) => {
      try {
        compileReport(def, ctx);
      } catch (err) {
        if (err instanceof CompileError) return `${err.path}: ${err.message}`;
        throw err;
      }
      return "compiled";
    };

    test("filters, the cursor, question types and the scope are parameters", () => {
      const evil = "'; DROP TABLE rpt.fact_answer; --";
      const compiled = compileReport(
        answers({ all: [week, { field: "sys.question", op: "in", value: [evil] }] }),
        {
          ...ctx,
          after: {
            date: "2026-10-14",
            visitId: "1a000000-0000-4000-8000-000000000001",
            question: evil,
            product: "",
          },
        },
      );
      const q = new PgDialect().sqlToQuery(compiled.query);
      expect(q.sql).not.toContain("DROP");
      expect(q.sql).not.toContain("pos_types");
      expect(q.params.filter((p) => p === evil)).toHaveLength(4);
      expect(
        q.params.some((p) => typeof p === "string" && p.includes('"pos_types":"multiselect"')),
      ).toBe(true);
      // The scope is in both branches: answers and photos.
      expect(q.params.filter((p) => p === ctx.team[0])).toHaveLength(2);
      expect(q.params).toContain(501);
      expect(compiled).toMatchObject({ heavy: true, limit: 500, keyColumns: [0, 9, 5, 6] });
    });

    test("an export takes its own limit, without pages", () => {
      const compiled = compileReport(answers(week), { ...ctx, rowLimit: 1000 });
      expect(compiled.limit).toBe(1000);
      expect(compiled.columns.filter((c) => c.hidden).map((c) => c.field)).toEqual([
        "answer.type",
        "answer.visit",
      ]);
    });

    test("the period is bounded at the top level and up to 93 days", () => {
      const between = (from: string, to: string) => ({
        field: "sys.date",
        op: "between",
        value: { from, to },
      });
      expect(refusal(answers(week))).toBe("compiled");
      expect(
        refusal(answers({ field: "sys.date", op: "eq", value: { relative: "this_month" } })),
      ).toBe("compiled");
      expect(refusal(answers({ field: "sys.date", op: "eq", value: "2026-10-01" }))).toBe(
        "compiled",
      );
      expect(refusal(answers(between("2026-07-15", "2026-10-15")))).toBe("compiled");
      expect(
        refusal(answers({ all: [between("2026-07-15", { relative: "today" } as never), week] })),
      ).toBe("compiled");
      const tooLong = "filters: Answers: the period is up to 93 days";
      expect(refusal(answers())).toBe(tooLong);
      expect(refusal(answers(between("2026-07-14", "2026-10-15")))).toBe(tooLong);
      expect(refusal(answers({ field: "sys.date", op: "gte", value: "2026-10-01" }))).toBe(tooLong);
      // A period inside `any` or `not` does not bound the rows.
      expect(
        refusal(answers({ any: [week, { field: "sys.user", op: "eq", value: ctx.team[0] }] })),
      ).toBe(tooLong);
      expect(
        refusal(answers({ field: "sys.date", op: "between", value: { from: "x", to: "y" } })),
      ).toBe("filters.value.from: Expected a date YYYY-MM-DD or a relative period");
    });

    test("without staff names in the catalog the staff column is «Staff member»", () => {
      const fields = new Map([...catalog.fields].filter(([id]) => id !== "sys.user"));
      const compiled = compileReport(answers(week), { ...ctx, catalog: { ...catalog, fields } });
      expect(compiled.columns[4]).toMatchObject({ field: "sys.user", type: "text" });
      expect(compiled.labelled).toEqual([1, 6]);
      expect(new PgDialect().sqlToQuery(compiled.query).params).toContain("Staff member");
    });

    test("sys.question is a field of answers and photos only", () => {
      expect(catalog.fields.get("sys.question")?.options?.on_shelf).toBe(
        catalog.fields.get("q.on_shelf")?.label,
      );
      expect(
        refusal({
          schema_version: 1,
          title: "T",
          view: "table",
          rows: ["sys.question"],
          metrics: [{ field: "sys.visits" }],
        }),
      ).toBe("rows.0: sys.question cannot be combined with visit metrics");
      expect(
        refusal({
          schema_version: 1,
          title: "T",
          view: "table",
          rows: ["sys.question"],
          metrics: [{ field: "q.shelf_photo_before", agg: "count" }],
        }),
      ).toBe("compiled");
    });
  });
});
