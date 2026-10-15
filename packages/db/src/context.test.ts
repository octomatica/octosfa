import { describe, expect, test } from "vitest";
import { contextSettings } from "./context.ts";

const T = "0a000000-0000-4000-8000-000000000001";
const P = "0a000000-0000-4000-8000-000000000002";
const U = "0a000000-0000-4000-8000-000000000003";

describe("contextSettings", () => {
  test("sets all three settings, absent ones to '' (no context)", () => {
    expect(contextSettings({ tenantId: T, projectId: P, userId: U })).toEqual([
      ["app.tenant_id", T],
      ["app.project_id", P],
      ["app.user_id", U],
    ]);
    expect(contextSettings({ userId: U })).toEqual([
      ["app.tenant_id", ""],
      ["app.project_id", ""],
      ["app.user_id", U],
    ]);
  });

  test("project without tenant is rejected", () => {
    expect(() => contextSettings({ projectId: P })).toThrow(/requires tenantId/);
  });

  test("non-UUID values are rejected before reaching SQL", () => {
    expect(() => contextSettings({ tenantId: "x' or '1'='1" })).toThrow(
      /app.tenant_id is not a UUID/,
    );
    expect(() => contextSettings({ tenantId: T, userId: "" })).toThrow(/app.user_id/);
  });
});
