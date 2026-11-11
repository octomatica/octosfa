// Filters and texts of the Access log page (task 7.3).
import { describe, expect, test } from "vitest";
import {
  type AccessLogEntry,
  accessLogQuery,
  actorText,
  csvFileName,
  NO_FILTERS,
  operationText,
  periodIsValid,
  projectText,
  tenantText,
} from "./access-log";

const entry = (overrides: Partial<AccessLogEntry> = {}): AccessLogEntry => ({
  id: "0e000000-0000-4000-8000-000000000001",
  at: "2026-10-22T09:00:00.000Z",
  user: { id: "u", name: "Ops", email: "ops@example.test" },
  api_key: null,
  tenant: { id: "t", name: "Demo" },
  project: { id: "p", name: "Demo Merch" },
  method: "GET",
  route: "/api/admin/v1/projects/:projectId/visits",
  status: 200,
  request_id: "r",
  ...overrides,
});

describe("accessLogQuery", () => {
  test("no filters — no parameters", () => {
    expect(accessLogQuery(NO_FILTERS)).toEqual({});
  });

  test("days become local midnights; the last day is included", () => {
    const q = accessLogQuery({ userId: "u", tenantId: "t", from: "2026-10-01", to: "2026-10-31" });
    expect(q).toEqual({
      user_id: "u",
      tenant_id: "t",
      from: new Date(2026, 9, 1).toISOString(),
      to: new Date(2026, 10, 1).toISOString(),
    });
  });

  test("a half-typed day is left out", () => {
    expect(accessLogQuery({ ...NO_FILTERS, from: "2026-1" })).toEqual({});
  });
});

test("periodIsValid", () => {
  expect(periodIsValid({ ...NO_FILTERS, from: "2026-10-02", to: "2026-10-01" })).toBe(false);
  expect(periodIsValid({ ...NO_FILTERS, from: "2026-10-01", to: "2026-10-01" })).toBe(true);
  expect(periodIsValid({ ...NO_FILTERS, from: "2026-10-01" })).toBe(true);
});

test("texts of a row", () => {
  expect(operationText(entry())).toBe("GET /projects/:projectId/visits");
  expect(tenantText(entry())).toBe("Demo");
  expect(tenantText(entry({ tenant: { id: "t", name: null } }))).toBe("Deleted client t");
  expect(projectText(entry())).toBe("Demo Merch");
  expect(projectText(entry({ project: null }))).toBe("Client level");
  expect(projectText(entry({ project: { id: "p", name: null } }))).toBe("Deleted project p");
});

test("csvFileName", () => {
  expect(csvFileName(NO_FILTERS)).toBe("access-log.csv");
  expect(csvFileName({ ...NO_FILTERS, from: "2026-10-01" }, "Żabka Polska S.A.")).toBe(
    "access-log_Żabka-Polska-S-A_2026-10-01_now.csv",
  );
  expect(csvFileName({ ...NO_FILTERS, to: "2026-10-31" })).toBe("access-log_start_2026-10-31.csv");
});

test("who accessed: the Platform admin or the API key of a connector", () => {
  expect(actorText(entry())).toBe("Ops");
  expect(actorText(entry({ user: { id: "u", name: null, email: null } }))).toBe("u");
  expect(actorText(entry({ user: null, api_key: { id: "k", prefix: "sfa_AbCd1234" } }))).toBe(
    "API key sfa_AbCd1234…",
  );
});
