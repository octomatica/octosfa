// No interface text written straight into JSX (ADR-0094 п. 5): the Russian interface would show it
// in English. Every screen takes its texts from the catalog (task R.3).
// @vitest-environment node
import { globSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { rawStrings } from "./raw-strings";

describe("rawStrings", () => {
  test('finds JSX text, {"text"} children and read attributes', () => {
    const source = [
      "const a = (",
      '  <div title="Hint" className="p-2">',
      "    Hello {name}",
      '    {"Child"}',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the source text under test
      "    {`Template ${x}`}",
      '    <img alt="Logo" src={u} />',
      '    <input placeholder="Search" aria-label={"Find"} />',
      "  </div>",
      ");",
    ].join("\n");
    expect(rawStrings(source)).toEqual([
      { line: 2, text: "Hint" },
      { line: 3, text: "Hello" },
      { line: 4, text: "Child" },
      { line: 5, text: "Template …" },
      { line: 6, text: "Logo" },
      { line: 7, text: "Search" },
      { line: 7, text: "Find" },
    ]);
  });

  test("passes texts from the catalog, symbols and other attributes", () => {
    const source = [
      "const a = (",
      '  <div className="grid gap-2" data-testid="x" title={t.title}>',
      "    {t.hello} ? → — {count} %",
      '    <img alt="" src={u} />',
      "    <code>external_code</code> <kbd>Enter</kbd>",
      "  </div>",
      ");",
    ].join("\n");
    expect(rawStrings(source)).toEqual([]);
  });
});

test("screens take their texts from the catalog", () => {
  const files = globSync("**/*.tsx", { cwd: new URL("..", import.meta.url).pathname })
    .filter((f) => !f.endsWith(".test.tsx"))
    .sort();
  const found = files.flatMap((file) =>
    rawStrings(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")).map(
      (r) => `${file}:${r.line} ${r.text}`,
    ),
  );
  expect(found).toEqual([]);
});
