import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  ANSWERS_MAX_DAYS,
  ANSWERS_PAGE_SIZE,
  instantiateReportTemplate,
  parseReportDefinition,
  parseReportTemplate,
  REPORT_AGGS,
  REPORT_PARAMS,
  REPORT_SYSTEM_FIELDS,
  REPORT_TEMPLATE_PARAMS,
  type ReportBindings,
  type ReportDefinition,
  type ReportTemplate,
  reportDefinitionSchema,
  reportPlaceholders,
  standardReportTemplates,
} from "./index.ts";
import { sortedTemplates } from "./reports.ts";

// Shared fixtures of report definitions and templates (ADR-0063); only this package reads them:
// the phone has no reports.
const contracts = resolve(import.meta.dirname, "../../../contracts");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const jsonFiles = (dir: string) =>
  readdirSync(join(contracts, dir))
    .filter((f) => f.endsWith(".json"))
    .map((f) => [f, readJson(join(contracts, dir, f))] as const);

type DefinitionFixture = {
  name: string;
  definition: unknown;
  expect: { valid: boolean; path?: string };
};
type TemplateFixture = {
  name: string;
  template: string;
  bindings: ReportBindings;
  expect: { views?: unknown[]; missing?: string[]; invalid?: string[] };
};

const definitionFixtures = jsonFiles("fixtures/reports").map(
  ([f, d]) => [f, d as DefinitionFixture] as const,
);
const templateFixtures = jsonFiles("fixtures/report-templates").map(
  ([, d]) => d as TemplateFixture,
);
const templates = jsonFiles("report-templates");

const template = (file: string): ReportTemplate => {
  const result = parseReportTemplate(readJson(join(contracts, file)));
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
};

describe("definition fixtures (contracts/fixtures/reports)", () => {
  test("are found, valid ones start with valid-, invalid with invalid-", () => {
    expect(definitionFixtures.length).toBeGreaterThan(20);
    for (const [file, f] of definitionFixtures) {
      expect(file.startsWith(f.expect.valid ? "valid-" : "invalid-")).toBe(true);
    }
  });

  test.each(definitionFixtures.map(([, f]) => [f.name, f] as const))("%s", (_, f) => {
    const result = parseReportDefinition(f.definition);
    expect(result.ok).toBe(f.expect.valid);
    if (!result.ok && f.expect.path !== undefined) {
      expect(result.issues.map((i) => i.path)).toContain(f.expect.path);
    }
  });
});

describe("standard report templates (contracts/report-templates)", () => {
  const all = templates.map(([f, d]) => [f, d] as const);

  test("are the 7 reports of RFC-5, «Answers» (ADR-0078) and «Orders» (ADR-0140), in order", () => {
    const parsed = all.map(([f]) => template(`report-templates/${f}`));
    expect(parsed.map((t) => t.key).sort()).toEqual([
      "answers",
      "availability",
      "orders",
      "photos",
      "plan_completion",
      "prices",
      "promo",
      "tasks",
      "team_activity",
    ]);
    expect(parsed.map((t) => t.order).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test.each(all)("%s passes the template schema and names its file by key", (file, doc) => {
    const result = parseReportTemplate(doc);
    expect(result.ok ? [] : result.issues).toEqual([]);
    expect(file).toBe(`${(doc as ReportTemplate).key.replaceAll("_", "-")}.json`);
  });

  test.each(all)("%s uses only system fields of the catalog and its parameters", (file) => {
    const t = template(`report-templates/${file}`);
    const fields = JSON.stringify(t.views).match(/"(sys\.[a-z_]+)"/g) ?? [];
    for (const field of fields)
      expect(Object.keys(REPORT_SYSTEM_FIELDS)).toContain(field.slice(1, -1));
  });

  test.each(all)("%s instantiates with every parameter bound and without optional ones", (file) => {
    const t = template(`report-templates/${file}`);
    const bindings = {
      availability: "on_shelf",
      price: "shelf_price",
      rrp: "rrp",
      promo: "promo_period",
    };
    const full = instantiateReportTemplate(t, bindings);
    expect(full.ok).toBe(true);
    const withoutOptional = Object.fromEntries(
      Object.entries(bindings).filter(([k]) => !(t.optional_params ?? []).includes(k as never)),
    );
    expect(instantiateReportTemplate(t, withoutOptional).ok).toBe(true);
  });
});

describe("standardReportTemplates", () => {
  test("are the generated templates of contracts/report-templates, by order, parsed once", () => {
    const list = standardReportTemplates();
    expect(list.map((t) => t.key)).toEqual([
      "plan_completion",
      "team_activity",
      "availability",
      "prices",
      "promo",
      "photos",
      "tasks",
      "answers",
      "orders",
    ]);
    expect(list).toEqual(
      templates.map(([f]) => template(`report-templates/${f}`)).sort((a, b) => a.order - b.order),
    );
    expect(standardReportTemplates()).toBe(list);
  });

  test("an invalid template throws", () => {
    expect(() => sortedTemplates([{ key: "x" }])).toThrow("Invalid report template");
  });
});

describe("template fixtures (contracts/fixtures/report-templates)", () => {
  test("are found", () => {
    expect(templateFixtures.length).toBeGreaterThan(0);
  });

  test.each(templateFixtures.map((f) => [f.name, f] as const))("%s", (_, f) => {
    const result = instantiateReportTemplate(template(f.template), f.bindings);
    if (f.expect.views !== undefined) expect(result).toEqual({ ok: true, views: f.expect.views });
    else if (f.expect.missing !== undefined) {
      expect(result).toEqual({ ok: false, missing: f.expect.missing, issues: [] });
    } else {
      expect(result.ok).toBe(false);
      expect(result.ok ? [] : result.issues.map((i) => i.path)).toEqual(f.expect.invalid);
    }
  });
});

describe("parseReportTemplate", () => {
  const base = {
    key: "t",
    title: "T",
    order: 1,
    visible_to_client: false,
    views: [
      {
        schema_version: 1,
        title: "V",
        view: "pivot",
        rows: ["sys.product"],
        metrics: [{ field: "q.{{availability}}", agg: "share_false" }],
      },
    ],
  };

  test("a placeholder must be declared", () => {
    const result = parseReportTemplate(base);
    expect(result.ok ? [] : result.issues).toEqual([
      { path: "views", message: "Parameter {{availability}} is not declared" },
    ]);
  });

  test("a declared parameter must be used, and only once as required or optional", () => {
    const result = parseReportTemplate({
      ...base,
      required_params: ["availability", "price"],
      optional_params: ["availability"],
    });
    expect(result.ok ? [] : result.issues).toEqual([
      { path: "required_params.1", message: "Parameter price is not used" },
      { path: "optional_params.0", message: "Parameter availability is also required" },
    ]);
  });

  test("views are checked as definitions, with their paths", () => {
    const view = { ...base.views[0], schema_version: 2, sort: [{ metric: 3, dir: "asc" }] };
    const result = parseReportTemplate({
      ...base,
      required_params: ["availability"],
      views: [view],
    });
    expect(result.ok ? [] : result.issues.map((i) => i.path)).toEqual([
      "views.0.schema_version",
      "views.0.sort.0.metric",
    ]);
  });

  test("the shape is checked by the schema", () => {
    const result = parseReportTemplate({ ...base, views: [] });
    expect(result.ok ? [] : result.issues.map((i) => i.path)).toEqual(["views"]);
  });
});

describe("instantiateReportTemplate: unbound optional parameters", () => {
  const t: ReportTemplate = {
    key: "t",
    title: "T",
    order: 1,
    visible_to_client: true,
    required_params: ["price"],
    optional_params: ["rrp", "promo"],
    views: [
      {
        schema_version: 1,
        title: "V",
        view: "pivot",
        rows: ["sys.product", "q.{{promo}}"],
        columns: [{ field: "q.{{promo}}" }],
        metrics: [
          { field: "q.{{price}}", agg: "deviation_pct", baseline: "attr.product.{{rrp}}" },
          { field: "q.{{price}}", agg: "avg" },
        ],
        sort: [
          { metric: 0, dir: "desc" },
          { metric: 1, dir: "asc" },
          { field: "q.{{promo}}", dir: "asc" },
          { field: "sys.product", dir: "asc" },
        ],
        filters: {
          all: [
            { field: "q.{{promo}}", op: "active_on", value: { relative: "today" } },
            { not: { field: "q.{{promo}}", op: "eq", value: "x" } },
            { any: [{ field: "attr.product.{{rrp}}", op: "gt", value: 0 }] },
            { not: { field: "sys.outlet", op: "eq", value: "o1" } },
          ],
        },
      },
    ],
  };

  test("drop dimensions, metrics, sorts and conditions using them; sorts by metric follow", () => {
    expect(instantiateReportTemplate(t, { price: "shelf_price" })).toEqual({
      ok: true,
      views: [
        {
          schema_version: 1,
          title: "V",
          view: "pivot",
          rows: ["sys.product"],
          columns: [],
          metrics: [{ field: "q.shelf_price", agg: "avg" }],
          sort: [
            { metric: 0, dir: "asc" },
            { field: "sys.product", dir: "asc" },
          ],
          filters: { all: [{ not: { field: "sys.outlet", op: "eq", value: "o1" } }] },
        },
      ],
    });
  });

  test("filters that use only unbound parameters go away", () => {
    const view = {
      ...t.views[0],
      filters: { not: { field: "q.{{promo}}", op: "eq", value: "x" } },
    };
    const result = instantiateReportTemplate(
      { ...t, views: [view as ReportDefinition] },
      {
        price: "shelf_price",
      },
    );
    expect(result.ok && "filters" in (result.views[0] ?? {})).toBe(false);
    expect(result.ok).toBe(true);
  });

  test("bound ones are substituted everywhere, extra bindings are ignored", () => {
    const result = instantiateReportTemplate(t, {
      price: "shelf_price",
      rrp: "RRP, EUR",
      promo: "promo_period",
      availability: "on_shelf",
    });
    expect(result.ok).toBe(true);
    expect(reportPlaceholders(result)).toEqual([]);
    expect(JSON.stringify(result)).toContain('"attr.product.RRP, EUR"');
  });

  test("an empty string is not a binding", () => {
    expect(instantiateReportTemplate(t, { price: "" })).toEqual({
      ok: false,
      missing: ["price"],
      issues: [],
    });
  });
});

describe("tables of the semantic layer", () => {
  test("every template parameter has a meaning", () => {
    expect(REPORT_TEMPLATE_PARAMS).toEqual(["availability", "price", "rrp", "promo"]);
    const schemaParams = reportDefinitionSchemaParams();
    expect([...REPORT_TEMPLATE_PARAMS].sort()).toEqual([...schemaParams].sort());
    expect(REPORT_PARAMS.availability).toMatchObject({ kind: "question", type: "boolean" });
  });

  test("aggregates per question type are those of the contract", () => {
    const aggs = new Set(Object.values(REPORT_AGGS).flat());
    const definition = (agg: string) => ({
      schema_version: 1,
      title: "T",
      view: "kpi",
      metrics: [{ field: "q.x", agg }],
    });
    for (const agg of aggs)
      expect(reportDefinitionSchema.safeParse(definition(agg)).success).toBe(true);
  });

  test("answers come in pages of 500 over at most 93 days (ADR-0087)", () => {
    expect(ANSWERS_PAGE_SIZE).toBe(500);
    expect(ANSWERS_MAX_DAYS).toBe(93);
    expect(REPORT_SYSTEM_FIELDS["sys.question"]).toEqual({ kind: "dimension", label: "Question" });
  });

  test("system fields are dimensions or metrics with a label", () => {
    for (const [id, f] of Object.entries(REPORT_SYSTEM_FIELDS)) {
      expect(id).toMatch(/^sys\.[a-z][a-z0-9_]*$/);
      expect(["dimension", "metric"]).toContain(f.kind);
      expect(f.label.length).toBeGreaterThan(0);
    }
  });
});

function reportDefinitionSchemaParams(): string[] {
  const schema = readJson(join(contracts, "report-definition.schema.json")) as {
    $defs: { TemplateParam: { enum: string[] } };
  };
  return schema.$defs.TemplateParam.enum;
}

describe("review fixes", () => {
  test("the main view of every template is a table, a pivot, photos or answers (Excel)", () => {
    for (const [file] of templates) {
      expect(["table", "pivot", "photos", "answers"]).toContain(
        template(`report-templates/${file}`).views[0]?.view,
      );
    }
  });

  test("a sort by a field with an unbound optional parameter goes away without metrics", () => {
    const t: ReportTemplate = {
      key: "t",
      title: "T",
      order: 1,
      visible_to_client: false,
      optional_params: ["promo"],
      views: [
        {
          schema_version: 1,
          title: "V",
          view: "table",
          rows: ["sys.outlet", "q.{{promo}}"],
          sort: [{ field: "q.{{promo}}", dir: "asc" }],
        },
      ],
    };
    expect(instantiateReportTemplate(t, {})).toEqual({
      ok: true,
      views: [{ schema_version: 1, title: "V", view: "table", rows: ["sys.outlet"], sort: [] }],
    });
  });

  test("a view invalid without its optional parameters is caught by parseReportTemplate", () => {
    const result = parseReportTemplate({
      key: "t",
      title: "T",
      order: 1,
      visible_to_client: false,
      optional_params: ["rrp"],
      views: [
        {
          schema_version: 1,
          title: "V",
          view: "kpi",
          metrics: [{ field: "q.p", agg: "deviation_pct", baseline: "attr.product.{{rrp}}" }],
        },
      ],
    });
    expect(result.ok ? [] : result.issues.map((i) => i.path)).toEqual(["views.0.metrics"]);
  });

  test("an issue of the whole view has the path of the view, without a trailing dot", () => {
    const t: ReportTemplate = {
      key: "t",
      title: "T",
      order: 1,
      visible_to_client: false,
      required_params: ["price"],
      views: [{ schema_version: 1, title: "V", view: "photos" }],
    };
    const result = instantiateReportTemplate(t, { price: "p" });
    expect(result.ok).toBe(true);
    const bad = instantiateReportTemplate(
      { ...t, views: [{ ...t.views[0], title: "{{price}}" } as ReportDefinition] },
      { price: "{{rrp}}" },
    );
    expect(bad.ok ? [] : bad.issues.map((i) => i.path)).toEqual(["views.0"]);
  });

  test("baseline is a SKU attribute", () => {
    const result = parseReportDefinition({
      schema_version: 1,
      title: "R",
      view: "kpi",
      metrics: [{ field: "q.p", agg: "deviation_pct", baseline: "q.other" }],
    });
    expect(result.ok ? [] : result.issues.map((i) => i.path)).toEqual(["metrics.0.baseline"]);
  });
});
