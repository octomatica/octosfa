import { expect, test } from "vitest";
import { isIanaTimeZone } from "./timezone.ts";

test.each([
  "Europe/Warsaw",
  "Europe/Kyiv",
  "Europe/Kiev",
  "Asia/Kolkata",
  "America/Argentina/Buenos_Aires",
  "America/Port-au-Prince",
  "Etc/GMT+3",
  "UTC",
])("%s is an IANA time zone", (name) => {
  expect(isIanaTimeZone(name)).toBe(true);
});

test.each([
  "",
  "Mars/Olympus_Mons",
  "+01:00",
  "-0300",
  "europe/warsaw",
  "Europe/WARSAW",
  "EUROPE/Warsaw",
  "Europe/Warsaw ",
  "Europe//Warsaw",
  "GMT+3",
  "Warsaw",
])("%j is rejected", (name) => {
  expect(isIanaTimeZone(name)).toBe(false);
});
