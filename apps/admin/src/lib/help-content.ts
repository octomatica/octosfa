// The articles of `docs/help/` (ADR-0084): Vite puts their texts into the bundle at build time,
// so the help works without the API. `README.md` there describes the format and is not an article.
import { type HelpArticle, parseArticle } from "./help";

const FILES = import.meta.glob<string>(
  ["../../../../docs/help/*/*.md", "../../../../docs/help/faq.md"],
  { query: "?raw", import: "default", eager: true },
);

/** `../../../../docs/help/project-admin/outlets.md` → `project-admin/outlets`. */
const idOf = (path: string) => path.replace(/^.*\/docs\/help\//, "").replace(/\.md$/, "");

export const HELP_ARTICLES: readonly HelpArticle[] = Object.entries(FILES).map(([path, raw]) =>
  parseArticle(idOf(path), raw),
);
