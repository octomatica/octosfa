import { describe, expect, test } from "vitest";
import {
  feedVisits,
  outletText,
  type PhotoReportItem,
  type PhotoReportVisit,
  photoChoicesDefinition,
  photoName,
  photoQuery,
  photoTitle,
  relativePeriod,
} from "./photo-report";

const ID = "0d000000-0000-4000-8000-000000000001";

const photo = (id: string, over: Partial<PhotoReportItem> = {}): PhotoReportItem => ({
  id,
  question_key: "shelf",
  question_label: "Shelf photo",
  task_id: null,
  product: null,
  taken_at: "2026-10-20T08:05:00.000Z",
  source: "camera",
  old_photo: false,
  thumb_url: null,
  url: null,
  url_expires_at: null,
  deleted_at: null,
  ...over,
});

const visit = (id: string, photos: PhotoReportItem[]): PhotoReportVisit => ({
  visit_id: id,
  visit_date: "2026-10-20",
  started_at: "2026-10-20T08:00:00.000Z",
  status: "completed",
  outlet: { id: ID, name: "Shop 1", address: "Main St 1", chain: "Zabka", timezone: null },
  user: { id: ID, name: "Anna" },
  photos,
});

describe("relativePeriod", () => {
  test("the presets of RFC-5 on a day, both ends included", () => {
    expect(relativePeriod("today", "2026-03-01")).toEqual({ from: "2026-03-01", to: "2026-03-01" });
    expect(relativePeriod("last_7_days", "2026-03-01")).toEqual({
      from: "2026-02-23",
      to: "2026-03-01",
    });
    expect(relativePeriod("last_30_days", "2026-03-01")).toEqual({
      from: "2026-01-31",
      to: "2026-03-01",
    });
    expect(relativePeriod("this_month", "2026-03-15")).toEqual({
      from: "2026-03-01",
      to: "2026-03-15",
    });
    expect(relativePeriod("prev_month", "2026-03-15")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(relativePeriod("prev_month", "2026-01-10")).toEqual({
      from: "2025-12-01",
      to: "2025-12-31",
    });
  });
});

describe("photoQuery", () => {
  test("custom dates, a preset, the report's default, the last 7 days without one", () => {
    expect(
      photoQuery({ period: "custom", from: "2026-10-01", to: "2026-10-31" }, "today", "x"),
    ).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(photoQuery({ period: "today" }, "last_30_days", "2026-10-22")).toEqual({
      from: "2026-10-22",
      to: "2026-10-22",
    });
    expect(photoQuery({}, "this_month", "2026-10-22")).toEqual({
      from: "2026-10-01",
      to: "2026-10-22",
    });
    expect(photoQuery({}, undefined, "2026-10-22")).toEqual({
      from: "2026-10-16",
      to: "2026-10-22",
    });
  });

  test("the filters go as the API names them; a broken id is dropped", () => {
    expect(
      photoQuery(
        { chain: "Zabka", outlet: ID, user: ID, question: "shelf", product: ID },
        undefined,
        "2026-10-22",
      ),
    ).toEqual({
      from: "2026-10-16",
      to: "2026-10-22",
      chain: "Zabka",
      outlet_id: ID,
      user_id: ID,
      question_key: "shelf",
      product_id: ID,
    });
    // Dates of a hand-edited link the API would refuse: the report's period instead.
    expect(
      photoQuery({ period: "custom", from: "2026-10-31", to: "2026-10-01" }, "today", "2026-10-22"),
    ).toEqual({ from: "2026-10-22", to: "2026-10-22" });
    expect(
      photoQuery({ period: "custom", from: "2026-02-31", to: "2026-03-01" }, "today", "2026-10-22"),
    ).toEqual({ from: "2026-10-22", to: "2026-10-22" });
    // Not a UUID of the contract (version 9).
    expect(
      photoQuery({ outlet: "0d000000-0000-9000-8000-000000000001" }, undefined, "2026-10-22"),
    ).toEqual({ from: "2026-10-16", to: "2026-10-22" });
    expect(photoQuery({ outlet: "x", user: "y", product: "z" }, undefined, "2026-10-22")).toEqual({
      from: "2026-10-16",
      to: "2026-10-22",
    });
  });
});

test("choices of a filter are values with photos", () => {
  expect(photoChoicesDefinition("outlet")).toEqual({
    schema_version: 1,
    title: "Outlet",
    view: "table",
    rows: ["sys.outlet"],
    metrics: [{ field: "sys.photos" }],
    limit: 1000,
  });
  expect(photoChoicesDefinition("product")).toMatchObject({ title: "SKU", rows: ["sys.product"] });
});

test("feedVisits: a visit on the border of two pages is one", () => {
  const a = visit("a", [photo("1"), photo("2")]);
  const a2 = visit("a", [photo("3")]);
  const b = visit("b", [photo("4")]);
  const merged = feedVisits([
    { visits: [a], next_cursor: "c" },
    { visits: [a2, b], next_cursor: null },
  ]);
  expect(merged.map((v) => [v.visit_id, v.photos.map((p) => p.id)])).toEqual([
    ["a", ["1", "2", "3"]],
    ["b", ["4"]],
  ]);
  expect(feedVisits([])).toEqual([]);
});

test("texts of a card", () => {
  expect(photoTitle(photo("1"))).toBe("Shelf photo");
  expect(photoTitle(photo("1", { question_label: null }))).toBe("shelf");
  expect(photoTitle(photo("1", { question_key: null, task_id: ID }))).toBe("Task photo");
  expect(photoName(photo("1", { product: { id: ID, name: "Cola 0.5" } }))).toBe(
    "Shelf photo · Cola 0.5",
  );
  expect(photoName(photo("1", { product: { id: ID, name: null } }))).toBe(
    "Shelf photo · Unknown SKU",
  );
  expect(outletText(visit("a", []))).toBe("Shop 1 · Zabka · Main St 1");
  expect(
    outletText({
      ...visit("a", []),
      outlet: { id: ID, name: null, address: null, chain: null, timezone: null },
    }),
  ).toBe("Unknown outlet");
});
