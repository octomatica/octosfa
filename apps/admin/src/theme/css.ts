// theme.css is built from tokens.ts: `pnpm --filter @sfa/admin exec vitest run -u src/theme`
// rewrites it, tokens.test.ts fails while it differs. Hex in lower case, as Biome formats CSS.
import { chartColors, type ThemeTokens, themes } from "./tokens";

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function block(selector: string, tokens: ThemeTokens, charts: readonly string[], scheme: string) {
  const lines = [
    `  color-scheme: ${scheme};`,
    ...Object.entries(tokens).map(([name, value]) => `  --${kebab(name)}: ${value.toLowerCase()};`),
    ...charts.map((value, i) => `  --chart-${i + 1}: ${value.toLowerCase()};`),
  ];
  return `${selector} {\n${lines.join("\n")}\n}\n`;
}

/** The CSS variables of both themes: the light one on :root, the dark one on .dark. */
export function themeCss(): string {
  return [
    "/* Generated from src/theme/tokens.ts by src/theme/tokens.test.ts; do not edit by hand. */\n",
    block(":root", themes.light, chartColors.light, "light"),
    block(":root.dark", themes.dark, chartColors.dark, "dark"),
  ].join("\n");
}
