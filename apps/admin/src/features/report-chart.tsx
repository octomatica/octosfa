// A chart view of a report (task 5.7, RFC-3: ECharts). Only the parts used here are registered, so
// the bundle of the reports screen carries no other chart types.
import { BarChart, LineChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";
import { type ChartData, type ChartKind, metricText } from "@/lib/reports";
import { echartsTheme, echartsThemeName } from "@/theme/echarts";
import { useTheme } from "@/theme/preference";

echarts.use([LineChart, BarChart, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);
for (const theme of ["light", "dark"] as const) {
  echarts.registerTheme(echartsThemeName(theme), echartsTheme(theme));
}

/** The ECharts option of a chart view; exported for tests. */
export function chartOption(data: ChartData, kind: ChartKind, timeZone: string) {
  const format = (v: unknown) =>
    data.metric ? metricText(data.metric, (v as number | null) ?? null, timeZone) : String(v);
  return {
    animation: false,
    tooltip: { trigger: "axis", valueFormatter: format },
    legend: { show: data.series.length > 1, bottom: 0 },
    grid: {
      left: 8,
      right: 16,
      top: 16,
      bottom: data.series.length > 1 ? 40 : 8,
      containLabel: true,
    },
    xAxis: { type: "category", data: data.categories },
    yAxis: { type: "value", axisLabel: { formatter: format } },
    series: data.series.map((s) => ({
      name: s.name,
      type: kind === "line" ? "line" : "bar",
      data: s.data,
      connectNulls: false,
      ...(kind === "stacked_bar" ? { stack: "total" } : {}),
    })),
  };
}

export function ReportChart({
  data,
  kind,
  timeZone,
  label,
}: {
  data: ChartData;
  kind: ChartKind;
  timeZone: string;
  label: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  // ECharts draws with concrete colors: the chart is re-created in the other theme.
  const { resolved } = useTheme();
  useEffect(() => {
    if (!element.current) return;
    const chart = echarts.init(element.current, echartsThemeName(resolved), { renderer: "svg" });
    chart.setOption(chartOption(data, kind, timeZone));
    const resize = () => chart.resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      chart.dispose();
    };
  }, [data, kind, timeZone, resolved]);
  return <div ref={element} role="img" aria-label={label} className="h-72 w-full" />;
}
