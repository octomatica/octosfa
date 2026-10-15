// @vitest-environment node
import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  browserTimeZone,
  knownTimeZones,
  NAME_MAX_LENGTH,
  validateName,
  validateTimeZone,
} from "./validation";

describe("validateName", () => {
  test.each([
    ["", "Name is required"],
    ["   ", "Name is required"],
    ["x".repeat(201), "Name must be at most 200 characters"],
  ])("%j: %s", (value, error) => {
    expect(validateName(value)).toBe(error);
  });

  test.each(["Demo", "x".repeat(200), `  ${"x".repeat(200)}  `])("%j is valid", (value) => {
    expect(validateName(value)).toBeUndefined();
  });
});

describe("validateTimeZone", () => {
  test.each([
    ["", "Time zone is required"],
    ["+01:00", "Not an IANA time zone, e.g. Europe/Warsaw"],
    ["europe/warsaw", "Not an IANA time zone, e.g. Europe/Warsaw"],
    ["Europe/", "Not an IANA time zone, e.g. Europe/Warsaw"],
  ])("%j: %s", (value, error) => {
    expect(validateTimeZone(value)).toBe(error);
  });

  // Current IANA names the browser's list (CLDR) does not have: the API decides, not the list.
  test.each([
    " Europe/Warsaw ",
    "Europe/Kyiv",
    "Asia/Kolkata",
    "America/Nuuk",
    "Etc/UTC",
    "UTC",
    "Etc/GMT+3",
  ])("%j is accepted", (value) => {
    expect(validateTimeZone(value)).toBeUndefined();
  });

  test("the suggestions have the regional zones, UTC and the browser's own zone", () => {
    const known = knownTimeZones();
    expect(known).toEqual(expect.arrayContaining(["Europe/Warsaw", "UTC", browserTimeZone()]));
    expect(new Set(known).size).toBe(known.length);
  });
});

test("name limits match the request schemas of contracts/openapi/admin.yaml", async () => {
  const doc = parse(
    await readFile(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
  );
  const schemas = doc.components.schemas;
  for (const id of ["CreateTenantRequestInput", "CreateProjectRequestInput"]) {
    expect(schemas[id].properties.name).toMatchObject({ minLength: 1, maxLength: NAME_MAX_LENGTH });
  }
  expect(schemas.CreateProjectRequestInput.required).toEqual(["name", "timezone"]);
});
