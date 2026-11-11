// What the admin outlet form changes (task 3.5): no database.
import { describe, expect, test } from "vitest";
import { filledAttributes, outletEdit } from "./outlet-form.ts";
import type { StoredOutlet } from "./repository.ts";

const stored: StoredOutlet = {
  id: "0e000000-0000-4000-8000-000000000001",
  externalCode: "A1",
  name: "Shop",
  publicName: null,
  address: "Main st 1",
  city: "Warsaw",
  region: null,
  chain: null,
  channel: null,
  latitude: 52.23,
  longitude: 21.01,
  geofenceRadiusM: 150,
  timezone: "Europe/Warsaw",
  attributes: { Format: "Hyper", Category: "A" },
  active: true,
};

describe("outletEdit", () => {
  test("a new outlet: trimmed code and name, empty texts cleared, nothing else touched", () => {
    expect(
      outletEdit(undefined, {
        external_code: " N-1 ",
        name: " New ",
        public_name: " New store ",
        address: " ",
        city: "Gdańsk",
      }),
    ).toEqual({
      ok: true,
      externalCode: "N-1",
      input: {
        row: 0,
        externalCode: "N-1",
        name: "New",
        publicName: "New store",
        text: { address: null, city: "Gdańsk" },
        attributes: {},
      },
    });
  });

  test("public name: null or blank clears it", () => {
    for (const public_name of [null, "  "]) {
      const edit = outletEdit(stored, { public_name });
      expect(edit.ok && edit.input.publicName).toBeNull();
    }
  });

  test("an empty request keeps the stored outlet as it is", () => {
    expect(outletEdit(stored, {})).toEqual({
      ok: true,
      externalCode: "A1",
      input: { row: 0, externalCode: "A1", name: "Shop", text: {}, attributes: {} },
    });
  });

  test.each([
    [{ external_code: " " }, "body/external_code The outlet code is required"],
    [{ name: "" }, "body/name The outlet name is required"],
    [{ latitude: 50 }, "body/longitude Latitude and longitude go together: fill both or neither"],
    [
      { latitude: null, longitude: 20 },
      "body/latitude Latitude and longitude go together: fill both or neither",
    ],
    [{ timezone: "+03:00" }, "body/timezone Not an IANA time zone, e.g. Europe/Warsaw"],
    [{ attributes: { " ": "x" } }, "body/attributes An attribute needs a name"],
    [
      { attributes: { Format: "a", " Format ": "b" } },
      "body/attributes Attribute «Format» appears twice",
    ],
    [
      { attributes: { City: "Sopot" } },
      "body/attributes «City» is a field of the outlet, not an attribute",
    ],
    [
      { attributes: { " geofence radius m ": "1" } },
      "body/attributes «geofence radius m» is a field of the outlet, not an attribute",
    ],
  ])("refused: %j", (fields, message) => {
    expect(outletEdit(stored, fields)).toEqual({ ok: false, message });
  });

  test("coordinates both or none; radius, zone and activity as sent", () => {
    const both = outletEdit(stored, {
      latitude: 50.45,
      longitude: 30.52,
      geofence_radius_m: null,
      timezone: " Europe/Kyiv ",
      active: false,
    });
    expect(both.ok && both.input).toMatchObject({
      coordinates: { latitude: 50.45, longitude: 30.52 },
      geofenceRadiusM: null,
      timezone: "Europe/Kyiv",
      active: false,
    });
    const none = outletEdit(stored, { latitude: null, longitude: null, timezone: "" });
    expect(none.ok && none.input).toMatchObject({ coordinates: null, timezone: null });
  });

  test("attributes are the whole set: a stored key left out or empty is removed", () => {
    const edit = outletEdit(stored, { attributes: { Format: " Super ", Category: "", Size: "L" } });
    expect(edit.ok && edit.input.attributes).toEqual({
      Format: "Super",
      Category: null,
      Size: "L",
    });
    expect(edit.ok && filledAttributes(edit.input)).toEqual([
      { key: "Format", name: "Format" },
      { key: "Size", name: "Size" },
    ]);
    const cleared = outletEdit(stored, { attributes: {} });
    expect(cleared.ok && cleared.input.attributes).toEqual({ Format: null, Category: null });
  });
});
