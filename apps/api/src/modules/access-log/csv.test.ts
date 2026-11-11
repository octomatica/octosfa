// The CSV statement (slice 7 В5) and the cleanup timer of the access log, without a database.
import { describe, expect, test, vi } from "vitest";
import { withLocale } from "../../i18n/index.ts";
import { csvField, entriesCsv } from "./csv.ts";
import type { Entry } from "./repository.ts";
import { deleteExpiredEntries, startAccessLogRetention } from "./retention.ts";

describe("csvField", () => {
  test.each([
    ["plain", "plain"],
    ["a, b", '"a, b"'],
    ['say "hi"', '"say ""hi"""'],
    ["two\nlines", '"two\nlines"'],
    ["=HYPERLINK(1)", "'=HYPERLINK(1)"],
    ["+1", "'+1"],
    ["-1", "'-1"],
    ["@a", "'@a"],
    ["=a,b", '"\'=a,b"'],
  ])("%j → %j", (value, csv) => {
    expect(csvField(value)).toBe(csv);
  });
});

test("entriesCsv: BOM, header, a row per entry; gone names fall back to ids", () => {
  const entry: Entry = {
    id: "e1",
    at: new Date("2026-10-22T09:30:15.123Z"),
    user: { id: "u1", name: "Ops, Anna", email: "ops@example.test" },
    apiKey: null,
    tenant: { id: "t1", name: null },
    project: null,
    method: "GET",
    route: "/api/admin/v1/tenants/:tenantId/projects",
    status: null,
    requestId: "r1",
  };
  expect(entriesCsv([entry])).toBe(
    "﻿Time (UTC),Platform admin,Email,Client,Project,Method,Route,Status,Request ID\r\n" +
      '2026-10-22 09:30:15,"Ops, Anna",ops@example.test,t1,,GET,/api/admin/v1/tenants/:tenantId/projects,,r1\r\n',
  );
});

test("entriesCsv: the request of a connector names its API key, in the language of the request", () => {
  const entry: Entry = {
    id: "e2",
    at: new Date("2026-11-11T08:00:00Z"),
    user: null,
    apiKey: { id: "k1", prefix: "sfa_AbCd1234" },
    tenant: { id: "t1", name: "Client" },
    project: { id: "p1", name: "Project" },
    method: "POST",
    route: "/api/connector/v1/projects/:projectId/directories/:directory",
    status: 200,
    requestId: "r2",
  };
  const row = "2026-11-11 08:00:00,API key sfa_AbCd1234…,,Client,Project,POST,";
  expect(entriesCsv([entry])).toContain(row);
  expect(withLocale("ru", () => entriesCsv([entry]))).toContain("Ключ API sfa_AbCd1234…,,Client");
});

describe("retention", () => {
  const logger = () => ({ info: vi.fn(), error: vi.fn() });

  test("a run logs what it deleted; a failure is logged and reported", async () => {
    const log = logger();
    expect(await deleteExpiredEntries(async () => 3, { logger: log })).toBe(true);
    expect(log.info).toHaveBeenCalledWith(
      { event: "access_log.deleted", deleted: 3 },
      "expired access log rows deleted",
    );
    const onError = vi.fn();
    const failure = new Error("down");
    expect(
      await deleteExpiredEntries(
        async () => {
          throw failure;
        },
        { logger: log, onError },
      ),
    ).toBe(false);
    expect(onError).toHaveBeenCalledWith(failure);
  });

  test("the timer runs at start and on each interval, never twice at once, until stopped", async () => {
    vi.useFakeTimers();
    try {
      let release: () => void = () => {};
      const runs = vi.fn(
        () =>
          new Promise<number>((resolve) => {
            release = () => resolve(0);
          }),
      );
      const stop = startAccessLogRetention(runs, { logger: logger(), intervalMs: 1000 });
      expect(runs).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(runs).toHaveBeenCalledTimes(1); // the first run is still going
      release();
      await vi.advanceTimersByTimeAsync(1000);
      expect(runs).toHaveBeenCalledTimes(2);
      release();
      await stop();
      await vi.advanceTimersByTimeAsync(5000);
      expect(runs).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
