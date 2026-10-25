// The index of the help (ADR-0084 п. 4): titles, roles and routes of the articles of `docs/help/`
// in the common chunk, for «?» on every screen; the texts are in `help-texts.ts`, which loads with
// the help page and the panel. `README.md` there describes the format and is not an article. The
// index is of the English files: a Russian pair has the same roles and routes (ADR-0094 п. 10).
import { type HelpArticle, parseArticle } from "./help";

const HEADS = import.meta.glob<string>(
  [
    "../../../../docs/help/*/*.md",
    "../../../../docs/help/faq.md",
    "../../../../docs/help/assistant.md",
  ],
  { query: "?frontmatter", import: "default", eager: true },
);

/**
 * The English files of a glob of `docs/help/`. `*.md` also matches the Russian pairs, and a negative
 * pattern for the `.ru.md` files excludes them only under Vitest, not in `vite build`: there every
 * article came twice. So the pairs are dropped here, the same way in both.
 */
export const englishFiles = <T>(files: Record<string, T>): [string, T][] =>
  Object.entries(files).filter(([path]) => !path.endsWith(".ru.md"));

/** `../../../../docs/help/project-admin/outlets.ru.md` → `project-admin/outlets`. */
export const idOf = (path: string) =>
  path.replace(/^.*\/docs\/help\//, "").replace(/(\.ru)?\.md$/, "");

/** The file of an article in `docs/help/`, for the errors of `parseArticle`. */
export const fileOf = (path: string) => path.replace(/^.*\/docs\/help\//, "");

/** The articles without their texts (`body` is empty). */
export const HELP_INDEX: readonly HelpArticle[] = englishFiles(HEADS).map(([path, head]) =>
  parseArticle(idOf(path), head, fileOf(path)),
);
