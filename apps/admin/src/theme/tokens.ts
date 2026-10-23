// Colors of the admin app (task 7.10, RFC-4 «Визуальный стиль админки», ADR-0080). This file is the
// only place where colors are written: theme.css (the shadcn CSS variables of both themes), the
// ECharts theme and the AG Grid theme are built from it. Client branding (#41, after MVP) is meant to
// replace only the accent tokens.

/** Colors of the product icon (assets/brand/octosfa.svg). */
export const brand = {
  /** Accent: primary buttons, focus, links of the light theme. */
  accent: "#484BF2",
  /** The accent lightened for text and links on the dark background. */
  accentOnDark: "#8B8EF7",
  /** The darkest blue of the icon: text of the light theme. */
  ink: "#09103E",
} as const;

/** Neutral scale from white to the icon's ink, with its slight blue tint. */
export const neutral = {
  0: "#FFFFFF",
  50: "#F6F7FB",
  100: "#EEF0F7",
  200: "#DFE2EE",
  300: "#C5C9DC",
  400: "#878DAB",
  500: "#5F6699",
  600: "#454B6E",
  700: "#2F3770",
  800: "#232C63",
  850: "#1A2256",
  900: "#0F1746",
  950: brand.ink,
} as const;

/**
 * Surfaces of the dark theme: the icon's ink taken almost to black, with a trace of its blue. The ink
 * itself as the background read as too blue (Aleh, 2026-10-23).
 */
export const darkSurface = {
  background: "#0B0D17",
  card: "#121522",
  muted: "#1A1E2E",
  raised: "#262B40",
  /** Field borders. */
  input: "#666C88",
  /** Secondary text. */
  text: "#A4A8BC",
} as const;

/** Semantic colors of one theme; each is a CSS variable of the same name in kebab case. */
export type ThemeTokens = {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  /** Primary buttons and other accent fills. */
  primary: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  /** Quiet surfaces: table headers, progress tracks, chips. */
  muted: string;
  /** Secondary text. */
  mutedForeground: string;
  /** Hover of ghost and outline buttons, the active menu item. */
  accent: string;
  accentForeground: string;
  /** Text and links of the accent color. */
  link: string;
  /** Errors: text, icons, the border of a wrong field. */
  destructive: string;
  /** Decorative lines: cards, tables, dividers. */
  border: string;
  /** The border of a field, which has to be seen (≥ 3:1). */
  input: string;
  ring: string;
  success: string;
  warning: string;
  /** Background of a warning notice. */
  warningSurface: string;
  info: string;
  /** Behind a modal window or the photo viewer. */
  overlay: string;
};

export const themes: Record<"light" | "dark", ThemeTokens> = {
  light: {
    background: neutral[0],
    foreground: brand.ink,
    card: neutral[0],
    cardForeground: brand.ink,
    primary: brand.accent,
    primaryForeground: neutral[0],
    secondary: neutral[100],
    secondaryForeground: brand.ink,
    muted: neutral[100],
    mutedForeground: neutral[500],
    accent: "#ECECFE",
    accentForeground: brand.ink,
    link: brand.accent,
    destructive: "#B91C1C",
    border: neutral[200],
    input: neutral[400],
    ring: brand.accent,
    success: "#15803D",
    warning: "#A45006",
    warningSurface: "#FEF6E7",
    info: brand.accent,
    overlay: "#09103E99",
  },
  dark: {
    background: darkSurface.background,
    foreground: "#F3F4FA",
    card: darkSurface.card,
    cardForeground: "#F3F4FA",
    primary: brand.accent,
    primaryForeground: neutral[0],
    secondary: darkSurface.muted,
    secondaryForeground: "#F3F4FA",
    muted: darkSurface.muted,
    mutedForeground: darkSurface.text,
    accent: darkSurface.raised,
    accentForeground: "#F3F4FA",
    link: brand.accentOnDark,
    destructive: "#F87171",
    border: darkSurface.raised,
    input: darkSurface.input,
    ring: brand.accentOnDark,
    success: "#4ADE80",
    warning: "#FBBF24",
    warningSurface: "#2A2416",
    info: brand.accentOnDark,
    overlay: "#000000B3",
  },
};

/** Eight colors of chart categories per theme, the accent first (RFC-4). */
export const chartColors: Record<"light" | "dark", readonly string[]> = {
  light: ["#484BF2", "#0E8A7E", "#D9480F", "#C2255C", "#2B8A3E", "#9C36B5", "#1971C2", "#A15C07"],
  dark: ["#8B8EF7", "#38D9C0", "#FF8A4C", "#F06595", "#69DB7C", "#DA77F2", "#4DABF7", "#FCC419"],
};

export type ResolvedTheme = keyof typeof themes;
