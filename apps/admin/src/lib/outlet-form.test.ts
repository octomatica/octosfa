// @vitest-environment node
import { readFile } from "node:fs/promises";
import type { components } from "@sfa/api-client";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { ApiError, cannotReach } from "./errors";
import {
  createRequest,
  formCoordinates,
  formValues,
  OUTLET_TEXT_MAX_LENGTH,
  type OutletFormValues,
  osmUrl,
  outletFormErrors,
  parseDecimal,
  RADIUS_MAX_M,
  STANDARD_FIELDS,
  updateRequest,
  validateOutletForm,
} from "./outlet-form";

const OUTLET: components["schemas"]["Outlet"] = {
  id: "0e000000-0000-4000-8000-000000000001",
  external_code: "SHOP-1",
  name: "Hypermarket",
  public_name: null,
  address: "Main st 1",
  city: "Gdańsk",
  region: null,
  chain: "Chain A",
  channel: null,
  latitude: 54.352,
  longitude: 18.6466,
  geofence_radius_m: 150,
  timezone: "Europe/Warsaw",
  attributes: { Format: "Hyper" },
  active: true,
  assignees: [],
};

const values = (overrides: Partial<OutletFormValues> = {}): OutletFormValues => ({
  ...formValues(),
  external_code: "N-1",
  name: "New",
  ...overrides,
});

describe("formValues", () => {
  test("a stored outlet as text; a new one empty", () => {
    expect(formValues(OUTLET)).toEqual({
      external_code: "SHOP-1",
      name: "Hypermarket",
      public_name: "",
      address: "Main st 1",
      city: "Gdańsk",
      region: "",
      chain: "Chain A",
      channel: "",
      latitude: "54.352",
      longitude: "18.6466",
      geofence_radius_m: "150",
      timezone: "Europe/Warsaw",
      attributes: [{ id: 0, key: "Format", value: "Hyper" }],
    });
    expect(formValues().attributes).toEqual([]);
    expect(formValues().timezone).toBe("");
  });
});

describe("validateOutletForm", () => {
  test("a filled form passes", () => {
    expect(
      validateOutletForm(
        values({
          latitude: "54,352",
          longitude: " 18.6466 ",
          geofence_radius_m: "200",
          timezone: "Europe/Warsaw",
          attributes: [
            { id: 0, key: "Format", value: "Super" },
            { id: 1, key: "", value: "" },
          ],
        }),
      ),
    ).toEqual({});
  });

  test.each<[Partial<OutletFormValues>, string, string]>([
    [{ external_code: " " }, "external_code", "Code is required"],
    [{ name: "" }, "name", "Name is required"],
    [{ name: "x".repeat(501) }, "name", "At most 500 characters"],
    [{ address: "x".repeat(501) }, "address", "At most 500 characters"],
    [{ latitude: "north", longitude: "18" }, "latitude", "Not a number"],
    [{ latitude: "91", longitude: "18" }, "latitude", "From -90 to 90"],
    [{ latitude: "54", longitude: "181" }, "longitude", "From -180 to 180"],
    [{ latitude: "54", longitude: "x" }, "longitude", "Not a number"],
    [{ latitude: "54" }, "longitude", "Fill both coordinates or neither"],
    [{ longitude: "18" }, "latitude", "Fill both coordinates or neither"],
    [{ geofence_radius_m: "0" }, "geofence_radius_m", "A whole number of metres, from 1 to 100000"],
    [
      { geofence_radius_m: "1.5" },
      "geofence_radius_m",
      "A whole number of metres, from 1 to 100000",
    ],
    [
      { geofence_radius_m: "100001" },
      "geofence_radius_m",
      "A whole number of metres, from 1 to 100000",
    ],
    [{ timezone: "+03:00" }, "timezone", "Not an IANA time zone, e.g. Europe/Warsaw"],
    [
      { attributes: [{ id: 0, key: " ", value: "x" }] },
      "attributes",
      "Every attribute needs a name",
    ],
    [
      {
        attributes: [
          { id: 0, key: "Format", value: "a" },
          { id: 1, key: "Format ", value: "b" },
        ],
      },
      "attributes",
      "Attribute «Format» appears twice",
    ],
    [
      { attributes: [{ id: 0, key: " Geofence radius m", value: "1" }] },
      "attributes",
      "«Geofence radius m» is a field of the outlet, not an attribute",
    ],
    [
      { attributes: [{ id: 0, key: "F", value: "x".repeat(501) }] },
      "attributes",
      "At most 500 characters",
    ],
  ])("%j → %s: %s", (overrides, field, error) => {
    expect(validateOutletForm(values(overrides))).toEqual({ [field]: error });
  });
});

test("numbers and coordinates as typed; the OpenStreetMap link", () => {
  expect(parseDecimal("54,35")).toBe(54.35);
  expect(parseDecimal(" -.5 ")).toBe(-0.5);
  expect(parseDecimal("1e3")).toBeUndefined();
  expect(parseDecimal("")).toBeUndefined();
  expect(formCoordinates({ latitude: "54.35", longitude: "18.64" })).toEqual({
    latitude: 54.35,
    longitude: 18.64,
  });
  expect(formCoordinates({ latitude: "95", longitude: "18" })).toBeUndefined();
  expect(formCoordinates({ latitude: "54", longitude: "" })).toBeUndefined();
  expect(osmUrl(54.352, 18.6466)).toBe(
    "https://www.openstreetmap.org/?mlat=54.352&mlon=18.6466#map=18/54.352/18.6466",
  );
});

describe("requests", () => {
  test("create: trimmed, empty texts null, empty zone left to the API, empty attribute rows dropped", () => {
    expect(
      createRequest(
        values({
          external_code: " N-1 ",
          public_name: " Big Store ",
          address: " ",
          latitude: "54,352",
          longitude: "18.6466",
          geofence_radius_m: " 200 ",
          attributes: [
            { id: 0, key: " Format ", value: " Super " },
            { id: 1, key: "Size", value: "" },
          ],
        }),
      ),
    ).toEqual({
      external_code: "N-1",
      name: "New",
      public_name: "Big Store",
      address: null,
      city: null,
      region: null,
      chain: null,
      channel: null,
      latitude: 54.352,
      longitude: 18.6466,
      geofence_radius_m: 200,
      attributes: { Format: "Super" },
    });
    expect(createRequest(values({ timezone: "Asia/Tokyo" })).timezone).toBe("Asia/Tokyo");
  });

  test("update: the zone goes only when edited; emptied — null, picked again by the API", () => {
    const same = updateRequest(OUTLET, formValues(OUTLET));
    expect(same).not.toHaveProperty("timezone");
    expect(same).toMatchObject({ latitude: 54.352, attributes: { Format: "Hyper" } });
    expect(updateRequest(OUTLET, { ...formValues(OUTLET), timezone: "Europe/Kyiv" }).timezone).toBe(
      "Europe/Kyiv",
    );
    expect(updateRequest(OUTLET, { ...formValues(OUTLET), timezone: " " }).timezone).toBeNull();
    const cleared = updateRequest(OUTLET, { ...formValues(OUTLET), latitude: "", longitude: "" });
    expect(cleared).toMatchObject({ latitude: null, longitude: null });
  });
});

describe("outletFormErrors", () => {
  test.each<[unknown, object]>([
    [
      new ApiError(409, "body/external_code taken"),
      { external_code: "Another outlet of the project has this code" },
    ],
    [
      new ApiError(400, "body/timezone Not an IANA time zone, e.g. Europe/Warsaw"),
      { timezone: "Not an IANA time zone, e.g. Europe/Warsaw" },
    ],
    [
      new ApiError(400, "body/latitude Too big: expected number to be <=90"),
      { latitude: "Too big: expected number to be <=90" },
    ],
    [new ApiError(400, "body/colour Unrecognized key"), { form: "body/colour Unrecognized key" }],
    [new ApiError(403, "Forbidden"), { form: "Forbidden" }],
    [new TypeError("Failed to fetch"), { form: cannotReach() }],
  ])("%s → %j", (err, errors) => {
    expect(outletFormErrors(err)).toEqual(errors);
  });
});

test("limits match CreateOutletRequest of contracts/openapi/admin.yaml", async () => {
  const doc = parse(
    await readFile(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
  );
  const { properties, required } = doc.components.schemas.CreateOutletRequestInput;
  expect(required).toEqual(["external_code", "name"]);
  for (const field of ["external_code", "name", "address", "city", "region", "chain", "channel"]) {
    expect(properties[field].maxLength).toBe(OUTLET_TEXT_MAX_LENGTH);
  }
  expect(properties.geofence_radius_m).toMatchObject({ minimum: 1, maximum: RADIUS_MAX_M });
  expect(properties.latitude).toMatchObject({ minimum: -90, maximum: 90 });
  expect(properties.longitude).toMatchObject({ minimum: -180, maximum: 180 });
  const columns = doc.components.schemas.ImportOutletsRequestInput.description;
  expect(columns).toContain(
    `Known columns (the header row; case and spaces ignored): ${STANDARD_FIELDS.join(", ")}.`,
  );
});
