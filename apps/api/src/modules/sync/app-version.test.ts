// ADR-0041: app versions of the mobile API — parsing, «older than the minimum», reported headers.
import { describe, expect, test } from "vitest";
import { clientVersion, isAppVersion, isOutdated, parseAppVersion } from "./app-version.ts";

describe("parseAppVersion", () => {
  test("major.minor.patch, an ignored suffix and a build number", () => {
    expect(parseAppVersion("1.4.0")).toEqual([1, 4, 0, 0]);
    expect(parseAppVersion("1.4.0+12")).toEqual([1, 4, 0, 12]);
    expect(parseAppVersion(" 0.10.3-beta.1+7 ")).toEqual([0, 10, 3, 7]);
  });

  test.each(["", "1.4", "1.4.0.1", "v1.4.0", "1.4.0+", "1.4.0+b12", "latest"])(
    "%j is not a version",
    (value) => {
      expect(parseAppVersion(value)).toBeUndefined();
      expect(isAppVersion(value)).toBe(false);
    },
  );
});

describe("isOutdated", () => {
  test.each([
    ["1.4.0+12", "1.4.0+12", false],
    ["1.4.0+13", "1.4.0+12", false],
    ["1.4.0+11", "1.4.0+12", true],
    ["1.4.0", "1.4.0+12", true],
    ["1.10.0", "1.9.9", false],
    ["1.9.9+999", "1.10.0", true],
    ["2.0.0", "1.99.99+99", false],
    ["0.0.0", "0.0.0", false],
  ])("%s against %s", (version, minimum, outdated) => {
    expect(isOutdated(version, minimum)).toBe(outdated);
  });

  test("no version or not a version: the oldest; nothing is older than 0.0.0", () => {
    expect(isOutdated(undefined, "0.0.1")).toBe(true);
    expect(isOutdated("latest", "0.0.1")).toBe(true);
    expect(isOutdated(undefined, "0.0.0")).toBe(false);
  });

  test("an invalid minimum is a bug of the configuration", () => {
    expect(() => isOutdated("1.0.0", "1.0")).toThrow("invalid minimum app version");
  });
});

describe("clientVersion", () => {
  test("keeps the app version as sent and a schema version that is a number", () => {
    expect(clientVersion(" 1.4.0+12 ", "2")).toEqual({
      appVersion: "1.4.0+12",
      maxSchemaVersion: 2,
    });
    expect(clientVersion("1.4.0", undefined)).toEqual({
      appVersion: "1.4.0",
      maxSchemaVersion: null,
    });
    for (const schema of ["0", "1.5", "two", "", "10001"]) {
      expect(clientVersion("1.4.0", schema)?.maxSchemaVersion).toBeNull();
    }
  });

  test("no app version, or longer than the device registration allows: nothing to keep", () => {
    expect(clientVersion(undefined, "1")).toBeUndefined();
    expect(clientVersion("  ", "1")).toBeUndefined();
    expect(clientVersion("1".repeat(51), "1")).toBeUndefined();
  });
});
