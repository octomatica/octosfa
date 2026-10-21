// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  credentialsCsv,
  credentialsFileName,
  USER_TEMPLATE,
  USER_TEMPLATE_COLUMNS,
} from "./user-file";

const schemas = parse(
  readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
).components.schemas;

describe("user template", () => {
  test("UTF-8 BOM, the columns, two example rows", () => {
    const csv = USER_TEMPLATE.csv();
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(USER_TEMPLATE_COLUMNS.join(","));
    for (const line of lines) expect(line.split(",")).toHaveLength(USER_TEMPLATE_COLUMNS.length);
    expect(USER_TEMPLATE.fileName).toBe("users-template.csv");
  });

  test("the columns are the ones the API lists in admin.yaml", () => {
    const description: string = schemas.ImportUsersRequest.description;
    const known = /Known columns[^:]*: ([^.]+)\./.exec(description)?.[1]?.split(", ");
    expect([...USER_TEMPLATE_COLUMNS]).toEqual(known);
  });
});

describe("file of passwords", () => {
  test("row, email, name, password; a cell Excel would run as a formula is quoted", () => {
    const csv = credentialsCsv([
      { row: 2, email: "ann@example.test", name: "Ann, Field", password: "aaaa1111bbbb" },
      { row: 5, email: "bob@example.test", name: "=HYPERLINK(1)", password: "cccc2222dddd" },
    ]);
    expect(csv.slice(1).trimEnd().split("\r\n")).toEqual([
      "row,email,name,password",
      '2,ann@example.test,"Ann, Field",aaaa1111bbbb',
      "5,bob@example.test,'=HYPERLINK(1),cccc2222dddd",
    ]);
  });

  test("named by the local date and time", () => {
    expect(credentialsFileName(new Date(2026, 9, 21, 9, 5))).toBe(
      "user-passwords-2026-10-21-0905.csv",
    );
  });
});
