// The AG Grid theme (RFC-4): Quartz with colors from the CSS variables of theme.css, so one theme
// follows both admin themes without re-rendering the grid. Table text is 14 px.
import { themeQuartz } from "ag-grid-community";

export const gridTheme = themeQuartz.withParams({
  browserColorScheme: "inherit",
  fontFamily: "inherit",
  fontSize: 14,
  backgroundColor: "var(--background)",
  foregroundColor: "var(--foreground)",
  accentColor: "var(--primary)",
  borderColor: "var(--border)",
  chromeBackgroundColor: "var(--muted)",
  headerBackgroundColor: "var(--muted)",
  headerTextColor: "var(--foreground)",
  subtleTextColor: "var(--muted-foreground)",
  rowHoverColor: "var(--accent)",
  selectedRowBackgroundColor: "var(--accent)",
});
