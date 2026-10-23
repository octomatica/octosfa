// The index of the help (ADR-0084 п. 4): titles, roles and routes of the articles of `docs/help/`
// in the common chunk, for «?» on every screen; the texts are in `help-texts.ts`, which loads with
// the help page and the panel. `README.md` there describes the format and is not an article.
import { type HelpArticle, parseArticle } from "./help";

const HEADS = import.meta.glob<string>(
  ["../../../../docs/help/*/*.md", "../../../../docs/help/faq.md"],
  { query: "?frontmatter", import: "default", eager: true },
);

/** `../../../../docs/help/project-admin/outlets.md` → `project-admin/outlets`. */
export const idOf = (path: string) => path.replace(/^.*\/docs\/help\//, "").replace(/\.md$/, "");

/** The articles without their texts (`body` is empty). */
export const HELP_INDEX: readonly HelpArticle[] = Object.entries(HEADS).map(([path, head]) =>
  parseArticle(idOf(path), head),
);
