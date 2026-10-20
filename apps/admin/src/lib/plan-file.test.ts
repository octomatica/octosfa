// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { PLAN_TEMPLATE, PLAN_TEMPLATE_COLUMNS } from "./plan-file";

test("the template: UTF-8 BOM, the columns, two example rows of as many cells", () => {
  const csv = PLAN_TEMPLATE.csv();
  expect(PLAN_TEMPLATE.fileName).toBe("visit-plan-template.csv");
  expect(csv.startsWith("﻿")).toBe(true);
  const lines = csv.slice(1).trimEnd().split("\r\n");
  expect(lines[0]).toBe(PLAN_TEMPLATE_COLUMNS.join(","));
  expect(lines).toHaveLength(3);
  for (const line of lines.slice(1)) {
    expect(line.split(",")).toHaveLength(PLAN_TEMPLATE_COLUMNS.length);
  }
});

test("the columns are the ones the API lists in admin.yaml", () => {
  const doc = parse(
    readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
  );
  const description: string = doc.components.schemas.ImportPlanRulesRequestInput.description;
  const known = /Known columns[^:]*: ([^.]+)\./.exec(description)?.[1]?.split(/,\s*/);
  expect([...PLAN_TEMPLATE_COLUMNS]).toEqual(known);
});
