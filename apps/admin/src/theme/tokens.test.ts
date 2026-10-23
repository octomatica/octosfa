import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast } from "./contrast";
import { themeCss } from "./css";
import { echartsTheme } from "./echarts";
import { chartColors, type ThemeTokens, themes } from "./tokens";

const src = join(__dirname, "..");

describe("theme.css", () => {
  it("is built from tokens.ts (vitest -u rewrites it)", async () => {
    await expect(themeCss()).toMatchFileSnapshot("./theme.css");
  });

  it("every token is a Tailwind color of index.css", () => {
    const css = readFileSync(join(src, "index.css"), "utf8");
    for (const name of Object.keys(themes.light)) {
      const kebab = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      expect(css).toContain(`--color-${kebab}: var(--${kebab});`);
    }
  });
});

// Text ≥ 4.5:1; field borders, focus ring, accent fills and chart marks ≥ 3:1 (RFC-4, WCAG AA).
const TEXT: [keyof ThemeTokens, keyof ThemeTokens][] = [
  ["foreground", "background"],
  ["foreground", "muted"],
  ["cardForeground", "card"],
  ["mutedForeground", "background"],
  ["mutedForeground", "card"],
  ["mutedForeground", "muted"],
  ["primaryForeground", "primary"],
  ["secondaryForeground", "secondary"],
  ["accentForeground", "accent"],
  ["link", "background"],
  ["link", "card"],
  ["link", "muted"],
  ["destructive", "background"],
  ["destructive", "card"],
  ["destructive", "muted"],
  ["success", "background"],
  ["success", "card"],
  ["warning", "background"],
  ["warning", "card"],
  ["warning", "warningSurface"],
  ["foreground", "warningSurface"],
  ["info", "background"],
];
const ELEMENT: [keyof ThemeTokens, keyof ThemeTokens][] = [
  ["input", "background"],
  ["input", "card"],
  ["ring", "background"],
  ["primary", "background"],
];

describe.each(["light", "dark"] as const)("the %s theme", (name) => {
  const t = themes[name];

  it.each(TEXT)("text %s on %s ≥ 4.5:1", (fg, bg) => {
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(ELEMENT)("element %s on %s ≥ 3:1", (fg, bg) => {
    expect(contrast(t[fg], t[bg])).toBeGreaterThanOrEqual(3);
  });

  it("has 8 chart colors, the accent first, each ≥ 3:1 on the background and distinct", () => {
    const colors = chartColors[name];
    expect(colors).toHaveLength(8);
    expect(colors[0]).toBe(t.link);
    for (const c of colors) {
      expect(contrast(c, t.background)).toBeGreaterThanOrEqual(3);
      expect(contrast(c, t.card)).toBeGreaterThanOrEqual(3);
    }
    expect(new Set(colors).size).toBe(8);
  });

  it("gives ECharts the chart colors and neutral axes", () => {
    const theme = echartsTheme(name);
    expect(theme.color).toEqual(chartColors[name]);
    expect(theme.valueAxis.axisLabel.color).toBe(t.mutedForeground);
    expect(theme.categoryAxis.splitLine.lineStyle.color).toBe(t.border);
  });
});

it("keeps the accent of the icon in both themes", () => {
  expect(themes.light.primary).toBe("#484BF2");
  expect(themes.dark.primary).toBe("#484BF2");
  expect(themes.dark.link).toBe("#8B8EF7");
  expect(themes.dark.background).toBe("#0B0D17");
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [path] : [];
  });
}

describe("screens", () => {
  // Outside src/theme colors come only from the tokens: no Tailwind palette, no literal colors.
  const files = sources(src).filter((f) => !relative(src, f).startsWith("theme"));
  const PALETTE =
    /\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|decoration|placeholder|accent|caret|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)\b/;
  const LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/;
  // The type scale of RFC-4: 12 / 14 / 16 / 20 / 24.
  const SIZE = /\btext-(?:lg|3xl|4xl|5xl|6xl|\[\d)/;
  // The accent fill is too dark for text on the dark background: text of the accent is text-link.
  const ACCENT_TEXT = /\btext-primary(?!-)/;
  // Tokens already switch with the theme: a dark: pair means a color outside them.
  const DARK_PAIR = /\bdark:[\w[-]/;
  const NAMED =
    /\b(?:fill|stroke|color|background|backgroundColor|borderColor)(?:=|:\s*)["'](?!none|currentColor|transparent|inherit|var\()[a-zA-Z]+["']/;
  // A focus ring is an element border (≥ 3:1): the ring token at full strength.
  const FADED_RING = /\b(?:ring|outline)-ring\//;

  it.each([
    ["Tailwind palette colors", PALETTE],
    ["literal colors", LITERAL],
    ["font sizes outside the scale", SIZE],
    ["the accent fill as text color", ACCENT_TEXT],
    ["dark: pairs", DARK_PAIR],
    ["named colors", NAMED],
    ["faded focus rings", FADED_RING],
  ])("use no %s", (_, pattern) => {
    const found = files.flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .flatMap((line, i) =>
          pattern.test(line) ? [`${relative(src, f)}:${i + 1}: ${line}`] : [],
        ),
    );
    expect(found).toEqual([]);
  });
});
