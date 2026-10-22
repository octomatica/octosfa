// The ECharts theme of each admin theme (RFC-4): categories from chartColors, axes, grid lines and
// labels from the neutral tokens. ECharts draws with concrete colors, so a chart is re-created when
// the theme changes.
import { chartColors, type ResolvedTheme, themes } from "./tokens";

function axis(theme: ResolvedTheme) {
  const t = themes[theme];
  return {
    axisLine: { lineStyle: { color: t.input } },
    axisTick: { lineStyle: { color: t.input } },
    axisLabel: { color: t.mutedForeground },
    splitLine: { lineStyle: { color: t.border } },
  };
}

export function echartsTheme(theme: ResolvedTheme) {
  const t = themes[theme];
  return {
    color: [...chartColors[theme]],
    backgroundColor: "transparent",
    textStyle: { color: t.foreground },
    legend: { textStyle: { color: t.foreground } },
    tooltip: {
      backgroundColor: t.card,
      borderColor: t.border,
      textStyle: { color: t.cardForeground },
    },
    categoryAxis: axis(theme),
    valueAxis: axis(theme),
  };
}

/** Name under which the theme is registered with ECharts. */
export const echartsThemeName = (theme: ResolvedTheme) => `sfa-${theme}`;
