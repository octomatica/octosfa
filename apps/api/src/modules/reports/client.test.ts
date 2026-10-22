// A stored view brought down to the observer's catalog (ADR-0074 п. 3).
import type { ReportDefinition } from "@sfa/config";
import { describe, expect, test } from "vitest";
import { clientCatalog, clientView, hiddenFields } from "./client.ts";

const STAFF = hiddenFields(true);
const view = (v: object) => ({ schema_version: 1, title: "V", ...v }) as ReportDefinition;

describe("clientView", () => {
  test("a view without hidden fields comes back as it is", () => {
    const def = view({
      view: "table",
      rows: ["sys.outlet"],
      metrics: [{ field: "sys.visits" }],
      sort: [{ metric: 0, dir: "desc" }],
      limit: 10,
      filters: { field: "sys.date", op: "between", value: { relative: "today" } },
    });
    expect(clientView(def, STAFF)).toEqual(def);
    expect(clientView(view({ view: "photos" }), STAFF)).toEqual(view({ view: "photos" }));
  });

  test("staff rows go; columns take their place; sort and filters on them go", () => {
    const def = view({
      view: "pivot",
      rows: ["sys.user", "sys.supervisor"],
      columns: [{ field: "sys.date", grain: "day" }],
      metrics: [{ field: "sys.visits" }],
      sort: [
        { field: "sys.user", dir: "asc" },
        { metric: 0, dir: "desc" },
      ],
      filters: {
        all: [
          { field: "sys.date", op: "between", value: { relative: "last_7_days" } },
          { field: "sys.user", op: "eq", value: "u" },
          { not: { field: "sys.supervisor", op: "eq", value: "s" } },
          { any: [{ field: "sys.user", op: "eq", value: "u" }] },
        ],
      },
    });
    expect(clientView(def, STAFF)).toEqual(
      view({
        view: "pivot",
        rows: [{ field: "sys.date", grain: "day" }],
        metrics: [{ field: "sys.visits" }],
        sort: [{ metric: 0, dir: "desc" }],
        filters: {
          all: [{ field: "sys.date", op: "between", value: { relative: "last_7_days" } }],
        },
      }),
    );
  });

  test("a view left with no dimension becomes a KPI of its first metric", () => {
    const def = view({
      view: "table",
      rows: ["sys.user"],
      metrics: [{ field: "sys.visits" }, { field: "sys.photos" }],
      sort: [{ field: "sys.user", dir: "asc" }],
      limit: 100,
      filters: { field: "sys.user", op: "eq", value: "u" },
    });
    expect(clientView(def, STAFF)).toEqual(
      view({ view: "kpi", metrics: [{ field: "sys.visits" }] }),
    );
    const any = view({
      view: "kpi",
      metrics: [{ field: "sys.visits" }],
      filters: {
        any: [
          { field: "sys.outlet", op: "eq", value: "o" },
          { field: "sys.user", op: "eq", value: "u" },
        ],
      },
    });
    // A condition on a hidden field is taken as true: `any` with it is true, nothing narrows.
    expect(clientView(any, STAFF)).toEqual(
      view({ view: "kpi", metrics: [{ field: "sys.visits" }] }),
    );
    const outlet = { field: "sys.outlet", op: "eq", value: "o" };
    const nested = view({
      view: "kpi",
      metrics: [{ field: "sys.visits" }],
      filters: {
        all: [
          { not: { all: [outlet, { field: "sys.user", op: "eq", value: "u" }] } },
          { any: [outlet, { all: [outlet, { field: "sys.supervisor", op: "eq", value: "s" }] }] },
          { not: outlet },
        ],
      },
    });
    // `not` over a hidden condition goes whole (dropping only the inner one would narrow).
    expect(clientView(nested, STAFF)).toEqual(
      view({
        view: "kpi",
        metrics: [{ field: "sys.visits" }],
        filters: { all: [{ any: [outlet, { all: [outlet] }] }, { not: outlet }] },
      }),
    );
  });

  test("without metrics a view with no dimension is left to the compiler to refuse", () => {
    const def = view({ view: "table", rows: ["sys.user"] });
    expect(clientView(def, STAFF)).toMatchObject({ view: "table", rows: [] });
  });
});

describe("the observer's catalog", () => {
  const catalog = {
    currency: "PLN",
    fields: new Map(
      ["sys.user", "sys.tasks", "sys.visits", "sys.last_sync_at"].map((id) => [id, { id }]),
    ),
  } as unknown as Parameters<typeof clientCatalog>[0];

  test("without the agency's fields; with names hidden — without staff fields too", () => {
    expect([...clientCatalog(catalog, hiddenFields(false)).fields.keys()]).toEqual([
      "sys.user",
      "sys.visits",
    ]);
    const hidden = clientCatalog(catalog, hiddenFields(true));
    expect([...hidden.fields.keys()]).toEqual(["sys.visits"]);
    expect(hidden.currency).toBe("PLN");
  });
});
