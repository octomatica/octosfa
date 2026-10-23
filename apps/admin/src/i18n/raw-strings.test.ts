// No interface text written straight into JSX (ADR-0094 п. 5): the Russian interface would show it
// in English. The screens of UNTRANSLATED move to the catalog in task R.3, which empties the list.
// @vitest-environment node
import { globSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { rawStrings } from "./raw-strings";

/** Screens still in English (task R.3); a translated screen leaves the list. */
const UNTRANSLATED = new Set([
  "features/answers-table.tsx",
  "features/builder/condition-editor.tsx",
  "features/builder/editor.tsx",
  "features/builder/fields.tsx",
  "features/builder/preview.tsx",
  "features/builder/structure.tsx",
  "features/cancel-reasons.tsx",
  "features/create-list-form.tsx",
  "features/create-project-form.tsx",
  "features/create-tenant-form.tsx",
  "features/draft-outcome.tsx",
  "features/exports.tsx",
  "features/file-import.tsx",
  "features/outlet-form.tsx",
  "features/password-dialog.tsx",
  "features/photo-feed.tsx",
  "features/plan-rule-form.tsx",
  "features/release-form.tsx",
  "features/release-notes.tsx",
  "features/report-settings.tsx",
  "features/retention.tsx",
  "features/task-form.tsx",
  "features/task-photos.tsx",
  "features/user-form.tsx",
  "pages/access-log-page.tsx",
  "pages/app-versions-page.tsx",
  "pages/help-page.tsx",
  "pages/new-outlet-page.tsx",
  "pages/new-task-page.tsx",
  "pages/outlet-page.tsx",
  "pages/outlets-page.tsx",
  "pages/product-lists-page.tsx",
  "pages/products-page.tsx",
  "pages/project-settings-page.tsx",
  "pages/rejections-page.tsx",
  "pages/report-page.tsx",
  "pages/reports-page.tsx",
  "pages/task-page.tsx",
  "pages/tasks-page.tsx",
  "pages/tenant-projects-page.tsx",
  "pages/tenants-page.tsx",
  "pages/user-page.tsx",
  "pages/users-page.tsx",
  "pages/visit-builder-page.tsx",
  "pages/visit-page.tsx",
  "pages/visit-plan-page.tsx",
  "pages/visit-template-page.tsx",
  "pages/visits-page.tsx",
]);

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
    UNTRANSLATED.has(file)
      ? []
      : rawStrings(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")).map(
          (r) => `${file}:${r.line} ${r.text}`,
        ),
  );
  expect(found).toEqual([]);
  // A translated screen leaves the list, and the list names only real files.
  const stale = [...UNTRANSLATED].filter(
    (file) =>
      !files.includes(file) ||
      rawStrings(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")).length === 0,
  );
  expect(stale).toEqual([]);
});
