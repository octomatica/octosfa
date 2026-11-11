// What an import row changes in a stored outlet (task 1.5): no database.
import { describe, expect, test } from "vitest";
import { mergeOutlet, type OutletValues, sameOutlet, type TimezoneResolver } from "./merge.ts";
import type { OutletInput } from "./outlet-rows.ts";

const stored: OutletValues = {
  name: "Shop",
  publicName: "Shop No. 1",
  address: "Main st 1",
  city: "Warsaw",
  region: "Mazovia",
  chain: "Chain",
  channel: "Retail",
  latitude: 52.23,
  longitude: 21.01,
  geofenceRadiusM: 150,
  timezone: "Europe/Warsaw",
  attributes: { Format: "Hyper", Category: "A" },
  active: true,
};

const input = (overrides: Partial<OutletInput> = {}): OutletInput => ({
  row: 2,
  externalCode: "A1",
  name: "Shop",
  text: {},
  attributes: {},
  ...overrides,
});

/** File zone, else `zone(lat)` from coordinates, else the project's. */
const zones: TimezoneResolver = (fromFile, coordinates) =>
  fromFile ?? (coordinates ? `Zone/${coordinates.latitude}` : "Project/Zone");

describe("mergeOutlet", () => {
  test("a new outlet: defaults, active, zone of the project without coordinates", () => {
    expect(mergeOutlet(undefined, input(), zones)).toEqual({
      name: "Shop",
      publicName: null,
      address: null,
      city: null,
      region: null,
      chain: null,
      channel: null,
      latitude: null,
      longitude: null,
      geofenceRadiusM: null,
      timezone: "Project/Zone",
      attributes: {},
      active: true,
    });
  });

  test("columns missing from the file keep the stored values, the zone included", () => {
    expect(mergeOutlet(stored, input({ name: "Shop 2" }), zones)).toEqual({
      ...stored,
      name: "Shop 2",
    });
    const same = { latitude: stored.latitude ?? 0, longitude: stored.longitude ?? 0 };
    expect(mergeOutlet(stored, input({ coordinates: same }), zones).timezone).toBe("Europe/Warsaw");
  });

  test("the zone is computed again when the coordinates change or the zone cell is empty", () => {
    const moved = { latitude: 50, longitude: 30 };
    expect(mergeOutlet(stored, input({ coordinates: moved }), zones).timezone).toBe("Zone/50");
    expect(mergeOutlet(stored, input({ timezone: null }), zones).timezone).toBe("Zone/52.23");
  });

  test("empty cells clear; attributes merge by key", () => {
    const merged = mergeOutlet(
      stored,
      input({
        text: { address: null, city: "Krakow" },
        coordinates: null,
        geofenceRadiusM: null,
        attributes: { Format: null, Category: "B", New: "x" },
        active: false,
      }),
      zones,
    );
    expect(merged).toEqual({
      ...stored,
      address: null,
      city: "Krakow",
      latitude: null,
      longitude: null,
      geofenceRadiusM: null,
      timezone: "Project/Zone",
      attributes: { Category: "B", New: "x" },
      active: false,
    });
  });

  test("the zone of the file wins over coordinates", () => {
    const merged = mergeOutlet(
      stored,
      input({ coordinates: { latitude: 50, longitude: 30 }, timezone: "Europe/Kyiv" }),
      zones,
    );
    expect(merged).toMatchObject({ latitude: 50, longitude: 30, timezone: "Europe/Kyiv" });
  });
});

describe("sameOutlet", () => {
  test("attribute order does not matter; any field does", () => {
    expect(sameOutlet(stored, { ...stored, attributes: { Category: "A", Format: "Hyper" } })).toBe(
      true,
    );
    expect(sameOutlet(stored, { ...stored, attributes: { Format: "Hyper" } })).toBe(false);
    expect(sameOutlet(stored, { ...stored, attributes: { Format: "Hyper", Category: "B" } })).toBe(
      false,
    );
    expect(sameOutlet(stored, { ...stored, latitude: 52.2300001 })).toBe(false);
    expect(sameOutlet(stored, { ...stored, address: null })).toBe(false);
    expect(sameOutlet(stored, { ...stored, publicName: null })).toBe(false);
  });
});
