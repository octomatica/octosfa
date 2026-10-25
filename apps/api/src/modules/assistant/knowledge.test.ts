// ADR-0122 п. 3, 4: every article of docs/help is in the prefix of both languages, and the prefix is
// the same for every request.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HELP_SECTION_DIRS } from "@sfa/help";
import { describe, expect, test } from "vitest";
import { headingsOf, helpPrefix, readHelp } from "./knowledge.ts";

const library = readHelp();

describe("readHelp", () => {
  test("every article of docs/help, in both languages", () => {
    const en = library.articles("en");
    const ru = library.articles("ru");
    expect(en.length).toBeGreaterThan(20);
    expect(ru.map((a) => a.id)).toEqual(en.map((a) => a.id));
    expect(en.map((a) => a.id)).toContain("faq");
    expect(en.map((a) => a.id)).toContain("assistant");
    expect(en.map((a) => a.id)).toContain("project-admin/outlets");
    expect(library.article("ru", "project-admin/outlets")?.title).toBe("Точки");
    expect(library.article("en", "project-admin/outlets")?.title).toBe("Outlets");
    expect(library.article("en", "nowhere")).toBeUndefined();
  });

  test("the order of the tree: sections, then the common articles, the FAQ last", () => {
    const ids = library.articles("en").map((a) => a.id);
    expect(ids.slice(-2)).toEqual(["assistant", "faq"]);
    expect(ids[0]?.startsWith("platform-admin/")).toBe(true);
  });

  function folder(files: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), "help-"));
    for (const section of HELP_SECTION_DIRS) mkdirSync(join(dir, section));
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    return dir;
  }
  const article = (title: string) => `---\ntitle: ${title}\nroles: [observer]\n---\n\nText.\n`;

  test("an article without its Russian pair stays English; README and other files are not read", () => {
    const dir = folder({
      "faq.md": article("FAQ"),
      "faq.ru.md": article("Вопросы"),
      "observer/a.md": article("A"),
      "observer/notes.txt": "not an article",
      "assistant.md": article("Assistant"),
    });
    const own = readHelp(dir);
    expect(own.articles("ru").map((a) => a.title)).toEqual(["A", "Assistant", "Вопросы"]);
  });

  test("a broken article throws, naming its file", () => {
    const dir = folder({
      "faq.md": article("FAQ"),
      "faq.ru.md": article("Вопросы"),
      "assistant.md": article("Assistant"),
      "observer/a.md": "no frontmatter",
    });
    expect(() => readHelp(dir)).toThrow("docs/help/observer/a.md");
  });

  test("a missing common article throws", () => {
    const dir = folder({ "faq.md": article("FAQ"), "observer/a.md": article("A") });
    expect(() => readHelp(dir)).toThrow("assistant.md");
  });
});

describe("helpPrefix", () => {
  test.each(["en", "ru"] as const)("%s: the instruction and every article", (locale) => {
    const prefix = helpPrefix(library, locale);
    for (const a of library.articles(locale)) {
      expect(prefix).toContain(`<article id="${a.id}" title="${a.title}"`);
      expect(prefix).toContain(a.body.slice(0, 40));
    }
    expect(prefix).toContain(locale === "ru" ? "Write in Russian" : "Write in English");
  });

  test("the same bytes every time: the cache of the provider hits", () => {
    expect(helpPrefix(readHelp(), "ru")).toBe(helpPrefix(library, "ru"));
  });

  test("links between articles become help:<id>, the form of an answer", () => {
    const prefix = helpPrefix(library, "en");
    expect(prefix).toContain("](help:project-admin/project-settings)");
    expect(prefix).not.toMatch(/\]\([^)]*\.md(#[^)]*)?\)/);
  });
});

describe("headingsOf", () => {
  test("the ## headings without marks", () => {
    expect(
      headingsOf({
        id: "faq",
        section: undefined,
        title: "FAQ",
        roles: ["observer"],
        routes: [],
        order: 0,
        body: "Intro\n\n## Import *files*\n\n### Not this\n\n##   `Visits`\n\n##\n",
      }),
    ).toEqual(["Import files", "Visits"]);
  });

  test("the article of the outlets screen", () => {
    const outlets = library.article("ru", "project-admin/outlets");
    expect(outlets && headingsOf(outlets)[0]).toBe("Загрузить точки из файла");
  });
});
