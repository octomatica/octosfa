// Columns and row errors of an outlet file (task 1.5, S1-3): no database.
import { describe, expect, test } from "vitest";
import { MAX_TEXT, outletRows } from "./outlet-rows.ts";
import type { Table } from "./table.ts";

const table = (header: string[], ...rows: string[][]): Table => ({
  header,
  rows: rows.map((cells, i) => ({ row: i + 2, cells })),
});

describe("columns", () => {
  test("known columns ignoring case and spaces, extra columns become attributes", () => {
    const result = outletRows(
      table(
        [" External Code ", "NAME", "Address", "Format", "Category A/B/C", ""],
        ["A1", "Shop", "Main st 1", "Hyper", "A", "ignored"],
      ),
    );
    expect(result.errors).toEqual([]);
    expect(result.attributes).toEqual([
      { key: "Format", name: "Format" },
      { key: "Category A/B/C", name: "Category A/B/C" },
    ]);
    expect(result.outlets).toEqual([
      {
        row: 2,
        externalCode: "A1",
        name: "Shop",
        text: { address: "Main st 1" },
        attributes: { Format: "Hyper", "Category A/B/C": "A" },
      },
    ]);
  });

  test("required columns", () => {
    expect(() => outletRows(table(["external_code", "address"]))).toThrow(
      "Required columns are missing: name",
    );
  });

  test("the same column twice", () => {
    expect(() => outletRows(table(["external_code", "name", "Name"]))).toThrow(
      "Column «Name» appears twice in the first row",
    );
    expect(() => outletRows(table(["external_code", "name", "Format", "Format"]))).toThrow(
      /«Format» appears twice/,
    );
  });

  test("a header longer than a cell may be", () => {
    expect(() => outletRows(table(["external_code", "name", "x".repeat(MAX_TEXT + 1)]))).toThrow(
      "A column name is too long",
    );
  });
});

describe("values", () => {
  const header = [
    "external_code",
    "name",
    "city",
    "latitude",
    "longitude",
    "geofence_radius_m",
    "timezone",
    "active",
    "Format",
  ];

  test("full row; decimal comma; empty cells clear fields and attributes", () => {
    const { outlets, errors } = outletRows(
      table(
        header,
        ["A1", "Shop", "Warsaw", "52,23", "21.01", "150", "Europe/Warsaw", "TRUE", "Hyper"],
        ["A2", "Kiosk", "", "", "", "", "", "", ""],
        ["A3", "Closed", "", "", "", "", "", "нет", ""],
      ),
    );
    expect(errors).toEqual([]);
    expect(outlets).toEqual([
      {
        row: 2,
        externalCode: "A1",
        name: "Shop",
        text: { city: "Warsaw" },
        coordinates: { latitude: 52.23, longitude: 21.01 },
        geofenceRadiusM: 150,
        timezone: "Europe/Warsaw",
        active: true,
        attributes: { Format: "Hyper" },
      },
      {
        row: 3,
        externalCode: "A2",
        name: "Kiosk",
        text: { city: null },
        coordinates: null,
        geofenceRadiusM: null,
        timezone: null,
        attributes: { Format: null },
      },
      {
        row: 4,
        externalCode: "A3",
        name: "Closed",
        text: { city: null },
        coordinates: null,
        geofenceRadiusM: null,
        timezone: null,
        active: false,
        attributes: { Format: null },
      },
    ]);
  });

  test("row errors: the row is skipped, the others are kept", () => {
    // code, name, latitude, longitude, geofence_radius_m, active
    const r = (code: string, name = "N", lat = "", lon = "", radius = "", active = "") => [
      code,
      name,
      lat,
      lon,
      radius,
      active,
    ];
    const { outlets, errors } = outletRows(
      table(
        ["external_code", "name", "latitude", "longitude", "geofence_radius_m", "active"],
        r(""),
        r("OK1", ""),
        r("OK2"),
        r("OK2"),
        r("C1", "N", "52.1"),
        r("C2", "N", "", "21"),
        r("C3", "N", "north", "21"),
        r("C4", "N", "52", "east"),
        r("C5", "N", "91", "21"),
        r("C6", "N", "52", "-181"),
        r("R1", "N", "", "", "0"),
        r("R2", "N", "", "", "12.5"),
        r("A1", "N", "", "", "", "maybe"),
      ),
    );
    expect(outlets.map((o) => o.externalCode)).toEqual(["OK2"]);
    expect(errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, "external_code", "required"],
      [3, "name", "required"],
      [5, "external_code", "duplicate_code"],
      [6, "longitude", "invalid_coordinates"],
      [7, "latitude", "invalid_coordinates"],
      [8, "latitude", "invalid_number"],
      [9, "longitude", "invalid_number"],
      [10, "latitude", "invalid_coordinates"],
      [11, "longitude", "invalid_coordinates"],
      [12, "geofence_radius_m", "invalid_radius"],
      [13, "geofence_radius_m", "invalid_radius"],
      [14, "active", "invalid_active"],
    ]);
    expect(errors[2]?.message).toBe("The same code is already in row 4");
  });

  test("too long values; the column is named as in the file", () => {
    const { outlets, errors } = outletRows(
      table(
        ["Name", "External_Code", "Note"],
        ["y".repeat(MAX_TEXT + 1), "L1", ""],
        ["Shop", "L2", "x".repeat(MAX_TEXT + 1)],
      ),
    );
    expect(outlets).toEqual([]);
    expect(errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, "Name", "too_long"],
      [3, "Note", "too_long"],
    ]);
  });

  test("columns that are not in the file are left undefined: stored values are kept", () => {
    const { outlets } = outletRows(table(["external_code", "name"], ["A1", "Shop"]));
    expect(outlets).toEqual([
      { row: 2, externalCode: "A1", name: "Shop", text: {}, attributes: {} },
    ]);
  });

  test("public name: a text field; an empty cell clears it, too long is an error", () => {
    const { outlets, errors } = outletRows(
      table(
        ["external_code", "name", "Public Name"],
        ["A1", "Shop", " Shop No. 1 "],
        ["A2", "Kiosk", ""],
        ["A3", "Long", "x".repeat(MAX_TEXT + 1)],
      ),
    );
    expect(outlets.map((o) => [o.externalCode, o.publicName])).toEqual([
      ["A1", "Shop No. 1"],
      ["A2", null],
    ]);
    expect(errors.map((e) => [e.row, e.column, e.code])).toEqual([[4, "Public Name", "too_long"]]);
  });

  test("short rows: missing cells are empty", () => {
    const { outlets, errors } = outletRows(
      table(["external_code", "name", "city", "Format"], ["A1", "Shop"]),
    );
    expect(errors).toEqual([]);
    expect(outlets[0]).toMatchObject({ text: { city: null }, attributes: { Format: null } });
  });
});
