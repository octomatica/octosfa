import type { components } from "@sfa/api-client";
import { describe, expect, test, vi } from "vitest";
import { failureText, readyCount, sizeText, startDownload, stateText } from "./exports";

type ReportExport = components["schemas"]["ReportExport"];

const exp = (over: Partial<ReportExport>): ReportExport => ({
  id: "e",
  kind: "excel",
  status: "queued",
  title: "t",
  file_name: "t.xlsx",
  done: 0,
  total: null,
  progress: null,
  size_bytes: null,
  error: null,
  created_at: "2026-10-22T08:00:00.000Z",
  finished_at: null,
  expires_at: "2026-10-29T08:00:00.000Z",
  downloaded: false,
  ...over,
});

describe("texts of an export", () => {
  test("failure, size and state", () => {
    expect(failureText("too_heavy")).toMatch(/took too long/);
    expect(failureText("stopped")).toMatch(/stopped several times/);
    expect(failureText("failed")).toBe("The file could not be prepared. Try again.");
    expect(failureText(null)).toBe("The file could not be prepared. Try again.");
    expect(sizeText(null)).toBe("");
    expect(sizeText(10)).toBe("10 B");
    expect(sizeText(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(sizeText(300 * 1024 * 1024)).toBe("300 MB");
    expect(sizeText(5 * 1024 ** 4)).toBe("5120 GB");
    expect(stateText(exp({}))).toBe("Waiting to start…");
    expect(stateText(exp({ status: "running", done: 12345 }))).toBe("12,345 rows");
    expect(stateText(exp({ status: "running", kind: "zip", done: 1, total: 4 }))).toBe(
      "1 of 4 photos",
    );
    expect(stateText(exp({ status: "failed" }))).toBe("Failed");
  });

  test("the badge counts ready exports not yet downloaded", () => {
    expect(
      readyCount([
        exp({ status: "done" }),
        exp({ status: "done", downloaded: true }),
        exp({ status: "running" }),
      ]),
    ).toBe(1);
  });

  test("a download clicks a link to the file and removes it", () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    startDownload("https://b2.example.test/x.xlsx?sig");
    expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector("a")).toBeNull();
    click.mockRestore();
  });
});
