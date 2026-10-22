// The report screen logic (task 5.7): filters and URL, run body, pivot layout and levels, values.
import type { ReportDefinition } from "@sfa/config";
import { describe, expect, test } from "vitest";
import { ApiError } from "./errors";
import {
  applicableSearch,
  cellKey,
  chartData,
  choicesDefinition,
  defaultPeriod,
  dimensionText,
  expandable,
  expandableValue,
  levelDefinition,
  metricText,
  parseReportSearch,
  photoReportSearch,
  pivotLayout,
  type ReportColumn,
  type ReportResult,
  runFilters,
  runRefusal,
  screenOptions,
  screenOrder,
} from "./reports";

const col = (c: Partial<ReportColumn> & Pick<ReportColumn, "field" | "kind" | "type">) =>
  ({
    label: c.field,
    grain: null,
    agg: null,
    currency: null,
    options: null,
    hidden: false,
    ...c,
  }) as ReportColumn;

const last7 = { field: "sys.date", op: "between", value: { relative: "last_7_days" } } as const;

const PLAN: ReportDefinition[] = [
  {
    schema_version: 1,
    title: "Plan",
    view: "pivot",
    rows: ["sys.user"],
    columns: [{ field: "sys.date", grain: "day" }],
    metrics: [{ field: "sys.planned_visits" }],
    filters: last7,
  },
  {
    schema_version: 1,
    title: "KPI",
    view: "kpi",
    metrics: [{ field: "sys.plan_completion" }],
    filters: last7,
  },
  {
    schema_version: 1,
    title: "Cancelled",
    view: "table",
    rows: ["sys.cancel_reason"],
    metrics: [{ field: "sys.cancelled_visits" }],
    filters: { all: [last7, { field: "sys.visit_status", op: "eq", value: "cancelled" }] },
  },
];

const PROMO: ReportDefinition = {
  schema_version: 1,
  title: "Promo",
  view: "table",
  rows: ["sys.outlet", "attr.outlet.chain", "q.promo_period"],
  metrics: [{ field: "sys.photos" }],
  filters: { field: "q.promo_period", op: "active_on", value: { relative: "today" } },
};

const TEAM: ReportDefinition = {
  schema_version: 1,
  title: "Team",
  view: "table",
  rows: ["sys.user"],
  metrics: [{ field: "sys.visits" }, { field: "sys.last_sync_at" }],
  filters: { field: "sys.date", op: "between", value: { relative: "today" } },
};

const OOS: ReportDefinition = {
  schema_version: 1,
  title: "OOS",
  view: "pivot",
  rows: ["sys.product", "attr.outlet.chain", "attr.outlet.region"],
  metrics: [{ field: "q.on_shelf", agg: "share_false" }],
  filters: last7,
  sort: [
    { metric: 0, dir: "desc" },
    { field: "attr.outlet.region", dir: "asc" },
  ],
};

describe("search of the URL", () => {
  test("keeps known filters and drops broken ones", () => {
    expect(
      parseReportSearch({
        period: "last_30_days",
        chain: "Lidl",
        user: "",
        date: "2026-10-22",
        from: "2026-10-01",
        junk: "x",
      }),
    ).toEqual({ period: "last_30_days", chain: "Lidl", date: "2026-10-22" });
    expect(parseReportSearch({ period: "custom", from: "2026-10-01", to: "2026-10-07" })).toEqual({
      period: "custom",
      from: "2026-10-01",
      to: "2026-10-07",
    });
    // Custom without both dates, an unknown preset, a broken date — nothing.
    expect(parseReportSearch({ period: "custom", from: "2026-10-01" })).toEqual({});
    expect(parseReportSearch({ period: "forever", date: "22.10.2026" })).toEqual({});
  });
});

describe("screen options", () => {
  test("period and every filter for a report by date", () => {
    expect(screenOptions(PLAN)).toEqual({
      period: true,
      date: false,
      fields: ["chain", "region", "outlet", "user", "supervisor"],
    });
    expect(defaultPeriod(PLAN)).toBe("last_7_days");
  });

  test("Promo: a date instead of the period", () => {
    expect(screenOptions([PROMO])).toMatchObject({ period: false, date: true });
    expect(defaultPeriod([PROMO])).toBeUndefined();
  });

  test("SKU only where every view counts answers (task 5.10)", () => {
    expect(screenOptions([OOS]).fields).toEqual([
      "chain",
      "region",
      "outlet",
      "product",
      "user",
      "supervisor",
    ]);
    expect(screenOptions([OOS, PLAN[1] as ReportDefinition]).fields).not.toContain("product");
    expect(screenOptions([PROMO]).fields).not.toContain("product");
    expect(parseReportSearch({ product: "p1" })).toEqual({ product: "p1" });
    expect(runFilters({ product: "p1" }).filters).toEqual({
      field: "sys.product",
      op: "eq",
      value: "p1",
    });
    // Choices of the SKU: rows with the count of the views' question.
    expect(choicesDefinition("product", [OOS])).toEqual({
      schema_version: 1,
      title: "SKU",
      view: "table",
      rows: ["sys.product"],
      metrics: [{ field: "q.on_shelf", agg: "count" }],
      limit: 1000,
    });
  });

  test("staff rows (last sync) take no outlet filters", () => {
    expect(screenOptions([TEAM]).fields).toEqual(["user", "supervisor"]);
  });

  test("filters a report does not take are dropped", () => {
    const search = {
      period: "custom" as const,
      from: "2026-10-01",
      to: "2026-10-02",
      date: "2026-10-03",
      chain: "Lidl",
      user: "u1",
    };
    expect(applicableSearch(search, screenOptions([TEAM]))).toEqual({
      period: "custom",
      from: "2026-10-01",
      to: "2026-10-02",
      user: "u1",
    });
    expect(applicableSearch(search, screenOptions([PROMO]))).toEqual({
      date: "2026-10-03",
      chain: "Lidl",
      user: "u1",
    });
  });
});

describe("run body", () => {
  test("nothing set — the definition's own filters", () => {
    expect(runFilters({})).toEqual({});
  });

  test("a preset, custom dates, the date and field filters joined by all", () => {
    expect(runFilters({ period: "this_month", chain: "Lidl" })).toEqual({
      period: { from: { relative: "this_month" }, to: { relative: "this_month" } },
      filters: { field: "attr.outlet.chain", op: "eq", value: "Lidl" },
    });
    expect(
      runFilters({
        period: "custom",
        from: "2026-10-01",
        to: "2026-10-07",
        date: "2026-10-05",
        region: "North",
        supervisor: "s1",
      }),
    ).toEqual({
      period: { from: "2026-10-01", to: "2026-10-07" },
      date: "2026-10-05",
      filters: {
        all: [
          { field: "attr.outlet.region", op: "eq", value: "North" },
          { field: "sys.supervisor", op: "eq", value: "s1" },
        ],
      },
    });
  });

  test("choices of a filter: a table of its values without metrics", () => {
    expect(choicesDefinition("outlet")).toEqual({
      schema_version: 1,
      title: "Outlet",
      view: "table",
      rows: ["sys.outlet"],
      limit: 1000,
    });
  });
});

describe("layout", () => {
  test("KPI on top, the main view, other tables, charts below", () => {
    const chart: ReportDefinition = {
      schema_version: 1,
      title: "Chart",
      view: "chart",
      chart: "line",
      rows: [{ field: "sys.date", grain: "week" }],
      metrics: [{ field: "sys.visits" }],
    };
    expect(screenOrder(PLAN)).toEqual([1, 0, 2]);
    expect(screenOrder([OOS, chart])).toEqual([0, 1]);
    expect(screenOrder([chart, OOS])).toEqual([1, 0]);
  });

  test("a pivot of several rows opens level by level", () => {
    expect(expandable(OOS)).toBe(true);
    expect(expandable(PLAN[0] as ReportDefinition)).toBe(false);
    if (!expandable(OOS)) return;
    // Level 0: the first dimension only; a sort by a cut dimension is dropped.
    expect(levelDefinition(OOS, 0, [])).toEqual({
      schema_version: 1,
      title: "OOS",
      view: "pivot",
      rows: ["sys.product"],
      metrics: [{ field: "q.on_shelf", agg: "share_false" }],
      filters: last7,
      sort: [{ metric: 0, dir: "desc" }],
    });
    // Inside a group: one more level and a condition per opened value.
    expect(levelDefinition(OOS, 2, ["p1", "Lidl"])).toMatchObject({
      rows: ["sys.product", "attr.outlet.chain", "attr.outlet.region"],
      filters: {
        all: [
          last7,
          { field: "sys.product", op: "eq", value: "p1" },
          { field: "attr.outlet.chain", op: "eq", value: "Lidl" },
        ],
      },
      sort: [
        { metric: 0, dir: "desc" },
        { field: "attr.outlet.region", dir: "asc" },
      ],
    });
    const { filters: _f, sort: _s, ...bare } = OOS;
    expect(levelDefinition(bare, 0, [])).not.toHaveProperty("filters");
    expect(levelDefinition(bare, 1, ["p1"])).toMatchObject({
      filters: { all: [{ field: "sys.product", op: "eq", value: "p1" }] },
    });
    expect(expandableValue(null)).toBe(false);
    expect(expandableValue("")).toBe(false);
    expect(expandableValue(false)).toBe(true);
  });

  test("a pivot: one line per row group, a cell per column value × metric", () => {
    const result: ReportResult = {
      columns: [
        col({ field: "sys.user", kind: "dimension", type: "user" }),
        col({ field: "sys.date", kind: "dimension", type: "date", grain: "day" }),
        col({ field: "sys.planned_visits", kind: "metric", type: "integer", label: "Planned" }),
        col({ field: "sys.plan_completion", kind: "metric", type: "percent", label: "%" }),
      ],
      rows: [
        ["u2", "2026-10-21", 3, 100],
        ["u2", "2026-10-20", 2, 50],
        ["u1", "2026-10-21", 1, null],
      ],
      labels: { u1: "Anna", u2: "Bob" },
      truncated: false,
      next_cursor: null,
    };
    const layout = pivotLayout(result, 1);
    expect(layout.groups.map((g) => g.label)).toEqual(["20 Oct 2026", "21 Oct 2026"]);
    expect(layout.lines.map((l) => l.path)).toEqual([["u2"], ["u1"]]);
    expect(layout.lines[0]?.cells).toEqual({
      [cellKey("2026-10-21", 0)]: 3,
      [cellKey("2026-10-21", 1)]: 100,
      [cellKey("2026-10-20", 0)]: 2,
      [cellKey("2026-10-20", 1)]: 50,
    });
    expect(layout.metrics.map((m) => m.column.label)).toEqual(["Planned", "%"]);
  });

  test("a chart: categories in the server's order, a series per metric or per column value", () => {
    const byMetric = chartData({
      columns: [
        col({ field: "sys.date", kind: "dimension", type: "date", grain: "week" }),
        col({ field: "q.on_shelf", kind: "metric", type: "percent", label: "OOS, %" }),
      ],
      rows: [
        ["2026-10-05", 10],
        ["2026-10-12", null],
      ],
      labels: {},
      truncated: false,
      next_cursor: null,
    });
    expect(byMetric.categories).toEqual(["Week of 5 Oct 2026", "Week of 12 Oct 2026"]);
    expect(byMetric.series).toEqual([{ name: "OOS, %", data: [10, null] }]);
    const bySeries = chartData({
      columns: [
        col({ field: "sys.date", kind: "dimension", type: "date", grain: "month" }),
        col({ field: "attr.outlet.chain", kind: "dimension", type: "text" }),
        col({ field: "sys.visits", kind: "metric", type: "integer" }),
      ],
      rows: [
        ["2026-09-01", "Lidl", 4],
        ["2026-10-01", "Aldi", "7"],
      ],
      labels: {},
      truncated: false,
      next_cursor: null,
    });
    expect(bySeries.categories).toEqual(["Sept 2026", "Oct 2026"]);
    expect(bySeries.series).toEqual([
      { name: "Aldi", data: [null, 7] },
      { name: "Lidl", data: [4, null] },
    ]);
  });
});

describe("values", () => {
  test("dimensions", () => {
    const t = (c: Partial<ReportColumn>, v: string | boolean | null, labels = {}) =>
      dimensionText(col({ field: "f", kind: "dimension", type: "text", ...c }), v, labels);
    expect(t({ type: "outlet" }, "o1", { o1: "Shop 1" })).toBe("Shop 1");
    expect(t({ type: "user" }, "u9")).toBe("u9");
    expect(t({ type: "select", options: { a: "Option A" } }, "a")).toBe("Option A");
    expect(t({ type: "boolean" }, true)).toBe("Yes");
    expect(t({ type: "boolean" }, false)).toBe("No");
    expect(t({ type: "date", grain: "day" }, "2026-10-17")).toBe("17 Oct 2026");
    expect(t({ type: "daterange" }, "2026-10-01/2026-10-10")).toBe("1 Oct 2026 – 10 Oct 2026");
    expect(t({ type: "visit_status" }, "cancelled")).toBe("Cancelled");
    expect(t({ type: "text" }, null)).toBe("Not set");
    expect(t({ type: "text" }, "Lidl")).toBe("Lidl");
  });

  test("metrics", () => {
    const t = (c: Partial<ReportColumn>, v: string | number | boolean | null) =>
      metricText(col({ field: "f", kind: "metric", type: "number", ...c }), v, "Europe/Warsaw");
    expect(t({ type: "percent" }, 33.3333)).toBe("33.3%");
    expect(t({ type: "seconds" }, 1500.4)).toBe("25 min");
    expect(t({ type: "money", currency: "PLN" }, 4.5)).toBe("4.5 PLN");
    expect(t({ type: "money" }, 4.567)).toBe("4.57");
    expect(t({ type: "integer" }, 1234)).toBe("1,234");
    expect(t({ type: "number" }, "2.345")).toBe("2.35");
    expect(t({ type: "datetime" }, "2026-10-17T07:00:00.000Z")).toBe("17 Oct, 09:00");
    expect(t({ type: "datetime" }, "soon")).toBe("soon");
    expect(t({ type: "number" }, "n/a")).toBe("n/a");
    expect(t({ type: "number" }, null)).toBe("—");
    expect(t({ type: "boolean" }, true)).toBe("Yes");
  });

  test("refusals of a run", () => {
    expect(
      runRefusal(
        new ApiError(409, "x", { code: "report_not_configured", missing_params: ["price"] }),
      ),
    ).toEqual({ kind: "not_configured", missing: ["price"] });
    expect(runRefusal(new ApiError(409, "x", { code: "report_not_configured" }))).toEqual({
      kind: "not_configured",
      missing: [],
    });
    expect(runRefusal(new ApiError(422, "x", { code: "report_too_heavy" }))).toEqual({
      kind: "too_heavy",
    });
    expect(runRefusal(new ApiError(429, "x", { code: "report_busy" }))).toEqual({ kind: "busy" });
    expect(runRefusal(new ApiError(400, "bad field"))).toEqual({
      kind: "error",
      message: "bad field",
    });
    expect(runRefusal(new TypeError("fetch"))).toMatchObject({ kind: "error" });
  });

  test("the photos of a Promo line: its outlet and promo period", () => {
    const layout = {
      dims: [
        col({ field: "sys.outlet", kind: "dimension", type: "outlet" }),
        col({ field: "q.promo", kind: "dimension", type: "daterange" }),
      ],
    };
    const line = (path: (string | null)[]) => ({ path, cells: {} });
    expect(photoReportSearch(layout, line(["o1", "2026-10-01/2026-10-10"]), {})).toEqual({
      outlet: "o1",
      period: "custom",
      from: "2026-10-01",
      to: "2026-10-10",
    });
    expect(
      photoReportSearch(layout, line(["o1", null]), {
        period: "custom",
        from: "2026-10-01",
        to: "2026-10-02",
      }),
    ).toEqual({
      outlet: "o1",
      period: "custom",
      from: "2026-10-01",
      to: "2026-10-02",
    });
    expect(photoReportSearch(layout, line(["o1", null]), {})).toEqual({ outlet: "o1" });
    expect(photoReportSearch(layout, line([null, null]), {})).toBeUndefined();
    expect(photoReportSearch({ dims: [] }, line([]), {})).toBeUndefined();
  });
});
