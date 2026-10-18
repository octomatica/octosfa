// Pure parts of the pull and config (ADR-0019): cursor, If-None-Match, device time.
import { describe, expect, test } from "vitest";
import { decodeCursor, encodeCursor } from "./cursor.ts";
import { isDeviceTime } from "./device-time.ts";
import { etagOf, matchesIfNoneMatch } from "./routes.ts";

describe("cursor", () => {
  test("round-trips as base64url JSON {v, seq, scope}", () => {
    const text = encodeCursor({ v: 1, seq: 12345, scope: 77 });
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(JSON.parse(Buffer.from(text, "base64url").toString("utf8"))).toEqual({
      v: 1,
      seq: 12345,
      scope: 77,
    });
    expect(decodeCursor(text)).toEqual({ v: 1, seq: 12345, scope: 77 });
  });

  test("anything else is not a cursor", () => {
    const b64 = (s: string) => Buffer.from(s).toString("base64url");
    for (const text of [
      "",
      "a+b/c=",
      "x".repeat(257),
      b64("{"),
      b64("[]"),
      b64('{"v":1,"seq":1}'),
      b64('{"v":0,"seq":1,"scope":1}'),
      b64('{"v":1,"seq":-1,"scope":1}'),
      b64('{"v":1,"seq":1.5,"scope":1}'),
      b64('{"v":1,"seq":1,"scope":1,"x":1}'),
    ]) {
      expect(decodeCursor(text), text).toBeUndefined();
    }
  });
});

describe("If-None-Match", () => {
  const etag = etagOf("0a000000-0000-4000-8000-000000000024");

  test("matches the tag, a list with it, its weak form and *", () => {
    expect(etag).toBe('"0a000000-0000-4000-8000-000000000024"');
    for (const header of [etag, ` ${etag} `, `"a", ${etag}`, `W/${etag}`, "*", " * "]) {
      expect(matchesIfNoneMatch(header, etag), header).toBe(true);
    }
  });

  test("does not match a missing header or other tags", () => {
    for (const header of [undefined, "", '"other"', etag.slice(1, -1), `"a", "b"`]) {
      expect(matchesIfNoneMatch(header, etag), String(header)).toBe(false);
    }
  });
});

test("device time: RFC 3339 with an offset only", () => {
  for (const ok of [
    "2026-10-17T10:31:00+02:00",
    "2026-10-17T08:31:00Z",
    "2026-10-17T08:31:00.5Z",
  ]) {
    expect(isDeviceTime(ok), ok).toBe(true);
  }
  for (const bad of ["2026-10-17T10:31:00", "2026-10-17", "2026-13-17T10:31:00Z", "now"]) {
    expect(isDeviceTime(bad), bad).toBe(false);
  }
});
