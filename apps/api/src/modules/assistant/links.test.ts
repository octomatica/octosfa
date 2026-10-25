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
    ["a single-quoted title", "[Setup](https://example.com 'Setup')"],
    ["a title in parentheses", "[Setup](https://example.com (Setup))"],
    ["parentheses in the address", "[Setup](https://example.com/a(b)c)"],
  ])("%s leaves only its text", (_, link) => {
    const r = run(`Open ${link} here.`);
    expect(r.text).not.toContain("(");
    expect(r.text).toContain("Setup");
    expect(r.text).toMatch(/^Open !?Setup here\.$/);
    expect(r.linked).toEqual([]);
  });

  // Each of these renders as a link to another site in CommonMark (react-markdown): out of the
  // filter none has a bracket or `<` left unescaped, so none is a link any more.
  test.each([
    ["nested brackets", "[a [b]](https://evil.com)", "\\[a \\[b\\]\\](https://evil.com)"],
    ["an escaped bracket", "[a\\]b](https://evil.com)", "\\[a\\\\\\]b\\](https://evil.com)"],
    ["a line in the label", "[a\nb](https://evil.com)", "\\[a\nb\\](https://evil.com)"],
    ["an autolink", "<https://evil.com>", "\\<https://evil.com>"],
    [
      "a reference link",
      "[x][r]\n\n[r]: https://evil.com",
      "\\[x\\]\\[r\\]\n\n\\[r\\]: https://evil.com",
    ],
    [
      "a shortcut reference",
      "[x]\n\n[x]: https://evil.com",
      "\\[x\\]\n\n\\[x\\]: https://evil.com",
    ],
    ["a backslash before a bracket", "\\[a\\](https://evil.com)", "\\\\a\\\\"],
  ])("%s is text", (_, answer, text) => {
    expect(run(answer).text).toBe(text);
    // The same, a character at a time.
    expect(run(...answer).text).toBe(text);
  });

  test("a label past the hold limit is text, its brackets escaped", () => {
    const label = "a".repeat(HOLD_LIMIT + 10);
    expect(run(`[${label}`, "](https://evil.com)").text).toBe(`\\[${label}\\](https://evil.com)`);
  });

  test("text in a link that stays is escaped too", () => {
    expect(run("[a [b <c>](help:faq)").text).toBe("[a \\[b \\<c>](help:faq)");
  });

  test("text that is not a link keeps its words, brackets escaped", () => {
    expect(run("A [note] and a ] alone, 2 < 3.").text).toBe(
      "A \\[note\\] and a \\] alone, 2 \\< 3.",
    );
  });

  test("a bracket left open is let go after the hold limit", () => {
    const filter = new LinkFilter(() => true);
    expect(filter.push("[")).toBe("");
    const long = "a".repeat(HOLD_LIMIT);
    expect(filter.push(long)).toBe(`\\[${long}`);
  });

  test("an unclosed link at the end of the answer goes out as text", () => {
    expect(run("Read [Outlets](help:project-admin").text).toBe(
      "Read \\[Outlets\\](help:project-admin",
    );
  });

  test("a link in the label of a link is not one", () => {
    expect(run("[a](help:faq)](https://evil.com)").text).toBe("[a](help:faq)\\](https://evil.com)");
  });
});
