import { readFile } from "node:fs/promises";
import type { Plugin } from "vite";

/**
 * `docs/help/*.md?frontmatter` — only the frontmatter of a help article, as a string (ADR-0084
 * п. 4): the common chunk holds titles, roles and routes for «?», the texts load with the help.
 */
export function helpFrontmatter(): Plugin {
  return {
    name: "sfa-help-frontmatter",
    enforce: "pre",
    async load(id) {
      const [file = "", query] = id.split("?");
      if (query !== "frontmatter" || !file.endsWith(".md")) return null;
      this.addWatchFile(file);
      const raw = await readFile(file, "utf8");
      // No frontmatter — the whole text, so that parsing fails with the name of the file.
      const head = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(raw)?.[0] ?? raw;
      return `export default ${JSON.stringify(head)};`;
    },
  };
}
