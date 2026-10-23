import { expect, test } from "vitest";
import { pluralEn, pluralRu } from "./plural";

const rows = (n: number) => pluralRu(n, "строка", "строки", "строк");

test("Russian has one, few and many; fractions take few", () => {
  expect([1, 21, 101].map(rows)).toEqual(["строка", "строка", "строка"]);
  expect([2, 3, 4, 22].map(rows)).toEqual(["строки", "строки", "строки", "строки"]);
  expect([0, 5, 11, 12, 14, 25].map(rows)).toEqual(Array(6).fill("строк"));
  expect(rows(1.5)).toBe("строки");
});

test("English has one and other", () => {
  expect(pluralEn(1, "row", "rows")).toBe("row");
  expect(pluralEn(0, "row", "rows")).toBe("rows");
  expect(pluralEn(2, "row", "rows")).toBe("rows");
});
