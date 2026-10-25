// ADR-0122 п. 5: the links of an answer are checked in the stream.
import { describe, expect, test } from "vitest";
import { HOLD_LIMIT, LinkFilter } from "./links.ts";

const READABLE = new Set(["project-admin/outlets", "faq"]);

/** The text out of the filter for these pieces of an answer, and the articles it linked. */
function run(...pieces: string[]) {
  const filter = new LinkFilter((id) => READABLE.has(id));
  const out = pieces.map((p) => filter.push(p));
  out.push(filter.end());
  return { text: out.join(""), out, linked: filter.linked };
}

describe("LinkFilter", () => {
  test("a link to an article the user reads stays and is noted", () => {
    const r = run("See [Outlets](help:project-admin/outlets) and [FAQ](help:faq).");
    expect(r.text).toBe("See [Outlets](help:project-admin/outlets) and [FAQ](help:faq).");
    expect(r.linked).toEqual(["project-admin/outlets", "faq"]);
  });

  test("a link split across pieces is held until it closes", () => {
    const r = run("See [Out", "lets](help:project-", "admin/outlets) now");
    expect(r.out).toEqual(["See ", "", "[Outlets](help:project-admin/outlets) now", ""]);
    expect(r.linked).toEqual(["project-admin/outlets"]);
  });

  test("an article linked twice is noted once", () => {
    expect(run("[A](help:faq) [B](help:faq)").linked).toEqual(["faq"]);
  });

  test.each([
    ["a made-up article", "[Setup](help:project-admin/nowhere)"],
    ["an article of another role", "[Setup](help:platform-admin/clients-and-projects)"],
    ["a web address", "[Setup](https://example.com/setup)"],
    ["an address of the admin", "[Setup](/projects/1/outlets)"],
    ["javascript", "[Setup](javascript:alert(1))"],
    ["an address in brackets", "[Setup](<https://example.com/a b>)"],
    ["a title", '[Setup](https://example.com "Setup")'],
    ["an image", "![Setup](https://example.com/x.png)"],
  ])("%s leaves only its text", (_, link) => {
    const r = run(`Open ${link} here.`);
    expect(r.text).not.toContain("(");
    expect(r.text).toContain("Setup");
    expect(r.linked).toEqual([]);
  });

  test("text that is not a link goes out as written", () => {
    expect(run("A [note] and [x] y, then a ] alone.").text).toBe(
      "A [note] and [x] y, then a ] alone.",
    );
  });

  test("a bracket left open is let go after the hold limit", () => {
    const filter = new LinkFilter(() => true);
    expect(filter.push("[")).toBe("");
    const long = "a".repeat(HOLD_LIMIT);
    expect(filter.push(long)).toBe(`[${long}`);
  });

  test("an unclosed link at the end of the answer goes out as text", () => {
    expect(run("Read [Outlets](help:project-admin").text).toBe("Read [Outlets](help:project-admin");
  });

  test("brackets across a line are text", () => {
    expect(run("[a\nb](help:faq)").text).toBe("[a\nb](help:faq)");
  });
});
