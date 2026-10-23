import { describe, expect, test } from "vitest";
import { setLanguagePreference } from "@/i18n/locale";
import { projectAdmin, user } from "@/testing/fake-api";
import {
  type AttentionItem,
  attentionLink,
  attentionText,
  type HomeTile,
  homeChartData,
  periodText,
  sectionTiles,
  tileChange,
  tileValue,
} from "./home";

const PROJECT = "0a000000-0000-4000-8000-000000000002";
const tile = (t: Partial<HomeTile>): HomeTile => ({
  key: "visits",
  report_id: null,
  value: null,
  previous: null,
  state: "ok",
  ...t,
});

describe("tiles", () => {
  test("percent tiles change in points, counters in percent", () => {
    expect(tileChange(tile({ key: "oos", value: 35, previous: 25 }))).toEqual({
      direction: "up",
      text: "+10 pp",
    });
    expect(tileChange(tile({ key: "plan_completion", value: 33.333, previous: 50 }))).toEqual({
      direction: "down",
      text: "−16.7 pp",
    });
    expect(tileChange(tile({ value: 150, previous: 120 }))).toEqual({
      direction: "up",
      text: "+25%",
    });
    expect(tileChange(tile({ value: 3, previous: 3 }))).toEqual({ direction: "same", text: "0%" });
  });

  test("nothing to compare: no value, no previous, a counter from 0", () => {
    expect(tileChange(tile({ value: null, previous: 1 }))).toBeUndefined();
    expect(tileChange(tile({ value: 1, previous: null }))).toBeUndefined();
    expect(tileChange(tile({ value: 5, previous: 0 }))).toBeUndefined();
    expect(tileChange(tile({ key: "oos", value: 5, previous: 0 }))?.text).toBe("+5 pp");
  });

  test("values: percents with one decimal, counters with thousands", () => {
    expect(tileValue(tile({ key: "oos", value: 33.333 }))).toBe("33.3%");
    expect(tileValue(tile({ key: "photos", value: 12345 }))).toBe("12,345");
    expect(tileValue(tile({ value: null }))).toBe("—");
  });

  test("periods", () => {
    expect(periodText({ from: "2026-09-01", to: "2026-09-15" })).toBe("1 Sept 2026 – 15 Sept 2026");
    expect(periodText({ from: "2026-10-15", to: "2026-10-15" })).toBe("15 Oct 2026");
  });
});

test("chart points become categories of the report chart", () => {
  const data = homeChartData(
    {
      report_id: null,
      period: { from: "2026-10-05", to: "2026-10-15" },
      points: [
        { date: "2026-10-05", value: 20 },
        { date: "2026-10-12", value: null },
      ],
      state: "ok",
    },
    "week",
    { type: "percent", label: "OOS" },
  );
  expect(data.series).toEqual([{ name: "OOS", data: [20, null] }]);
  expect(data.categories).toHaveLength(2);
  expect(data.metric?.type).toBe("percent");
});

describe("needs attention", () => {
  const home = {
    attention: {
      items: [],
      oos_state: "ok" as const,
      oos_report_id: "r-oos",
      oos_period: { from: "2026-10-09", to: "2026-10-15" },
      activity_report_id: "r-activity",
    },
  };
  const noSync: AttentionItem = {
    kind: "no_sync",
    user_id: "u1",
    name: "Anna",
    last_sync_at: "2026-10-13T08:00:00Z",
  };
  const task: AttentionItem = {
    kind: "task_overdue",
    task_id: "t1",
    assignee_id: "u1",
    assignee_name: "Anna",
    outlet_id: "o1",
    outlet_name: "Shop One",
    due_date: "2026-10-10",
  };
  const oos: AttentionItem = {
    kind: "oos_growth",
    product_id: "p1",
    name: "Cola",
    share: 60,
    previous: 0,
  };

  test("each row opens its report with the same filter, or the task", () => {
    expect(attentionLink(noSync, home)).toEqual({
      to: "/projects/$projectId/reports/$reportId",
      reportId: "r-activity",
      search: { period: "today", user: "u1" },
    });
    expect(attentionLink(task, home)).toEqual({
      to: "/projects/$projectId/tasks/$taskId",
      taskId: "t1",
    });
    expect(attentionLink(oos, home)).toEqual({
      to: "/projects/$projectId/reports/$reportId",
      reportId: "r-oos",
      search: { period: "custom", from: "2026-10-09", to: "2026-10-15", product: "p1" },
    });
    const none = {
      attention: { ...home.attention, oos_report_id: null, activity_report_id: null },
    };
    expect(attentionLink(noSync, none)).toBeUndefined();
    expect(attentionLink(oos, none)).toBeUndefined();
  });

  test("texts", () => {
    const now = new Date("2026-10-15T10:00:00Z").getTime();
    expect(attentionText(noSync, now)).toEqual({ title: "Anna", detail: "No sync for 2 days" });
    expect(attentionText({ ...noSync, last_sync_at: "2026-10-14T04:00:00Z" }, now).detail).toBe(
      "No sync for 30 h",
    );
    expect(attentionText({ ...noSync, last_sync_at: null }, now).detail).toBe("Never synced");
    expect(attentionText(task, now)).toEqual({
      title: "Task overdue since 10 Oct 2026",
      detail: "Anna · Shop One",
    });
    expect(attentionText(oos, now)).toEqual({
      title: "OOS up: Cola",
      detail: "0% → 60% in the last 7 days",
    });
  });

  test("texts in Russian", () => {
    setLanguagePreference("ru");
    try {
      const now = new Date("2026-10-15T10:00:00Z").getTime();
      expect(attentionText(noSync, now).detail).toBe("Нет синхронизации 2 дня");
      expect(attentionText({ ...noSync, last_sync_at: "2026-10-10T04:00:00Z" }, now).detail).toBe(
        "Нет синхронизации 5 дней",
      );
      expect(attentionText(task, now).title).toBe("Задача просрочена с 10 окт. 2026 г.");
      expect(tileChange(tile({ key: "oos", value: 35.5, previous: 25 }))?.text).toBe("+10,5 п. п.");
      expect(tileValue(tile({ value: 1234 }))).toBe("1\u00a0234");
      expect(sectionTiles(projectAdmin(), PROJECT)[0]).toMatchObject({
        label: "Точки",
        description: "Импорт, правка, назначение сотрудников",
      });
    } finally {
      setLanguagePreference("system");
    }
  });
});

describe("sections by role", () => {
  test("Project admin: outlets, visits, reports, tasks, builder", () => {
    expect(sectionTiles(projectAdmin(), PROJECT).map((s) => s.label)).toEqual([
      "Outlets",
      "Visits",
      "Reports",
      "Tasks",
      "Visit builder",
    ]);
  });

  test("supervisor: visits, reports, tasks; observer: visits and reports (5.11)", () => {
    const member = (role: "supervisor" | "observer") =>
      user({ memberships: [{ tenant_id: "t", project_id: PROJECT, role }] });
    expect(sectionTiles(member("supervisor"), PROJECT).map((s) => s.label)).toEqual([
      "Visits",
      "Reports",
      "Tasks",
    ]);
    expect(sectionTiles(member("observer"), PROJECT).map((s) => s.label)).toEqual([
      "Visits",
      "Reports",
    ]);
  });
});
