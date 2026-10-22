// The ECharts option of a chart view (task 5.7).
import { describe, expect, test } from "vitest";
import { chartOption } from "./report-chart";

const data = {
  categories: ["Week of 5 Oct 2026", "Week of 12 Oct 2026"],
  series: [
    { name: "Lidl", data: [10, null] },
    { name: "Aldi", data: [5, 7] },
  ],
  metric: {
    field: "q.on_shelf",
    kind: "metric" as const,
    label: "OOS, %",
    type: "percent" as const,
    grain: null,
    agg: "share_false",
    currency: null,
    options: null,
    hidden: false,
  },
};

describe("chart option", () => {
  test("a line per series, values formatted as the metric", () => {
    const option = chartOption(data, "line", "UTC");
    expect(option.xAxis.data).toEqual(data.categories);
    expect(option.series.map((s) => [s.name, s.type, "stack" in s])).toEqual([
      ["Lidl", "line", false],
      ["Aldi", "line", false],
    ]);
    expect(option.legend.show).toBe(true);
    expect(option.tooltip.valueFormatter(12.25)).toBe("12.3%");
    expect(option.yAxis.axisLabel.formatter(null)).toBe("—");
  });

  test("bars, stacked bars; one series has no legend", () => {
    expect(chartOption(data, "bar", "UTC").series[0]).toMatchObject({ type: "bar" });
    expect(chartOption(data, "stacked_bar", "UTC").series[0]).toMatchObject({
      type: "bar",
      stack: "total",
    });
    const single = chartOption(
      { ...data, series: data.series.slice(0, 1), metric: undefined },
      "bar",
      "UTC",
    );
    expect(single.legend.show).toBe(false);
    expect(single.tooltip.valueFormatter(3)).toBe("3");
  });
});
