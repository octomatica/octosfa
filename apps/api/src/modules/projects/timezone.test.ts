// Shape only; the exact name against tzdata is checked in projects.test.ts (Postgres).
import { expect, test } from "vitest";
import { hasIanaShape } from "./timezone.ts";

test.each([
  "Europe/Warsaw",
  "Europe/Kyiv",
  "America/Argentina/Buenos_Aires",
  "America/Port-au-Prince",
  "Etc/GMT+3",
  "UTC",
])("%s has the shape of an IANA name", (name) => {
  expect(hasIanaShape(name)).toBe(true);
});

test.each([
  "",
  "+01:00",
  "-0300",
  "europe/warsaw",
  "Europe/warsaw",
  "Europe/Warsaw ",
  "Europe//Warsaw",
  "posixrules",
  "Factory",
])("%j is rejected", (name) => {
  expect(hasIanaShape(name)).toBe(false);
});
