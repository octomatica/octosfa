// Texts of reports by the language of the request (ADR-0094 п. 8, scenario R-4): labels of the
// catalog and of compiled columns, the fixed columns of the photo feed and «Answers», the lines of
// the sheet «Parameters» and fallback sheet names. Project texts (questions, attributes the
// project named) stay as the project wrote them.
import { readFileSync } from "node:fs";
import {
  instantiateReportTemplate,
  type ReportDefinition,
  type ReportFilter,
  standardReportTemplates,
} from "@sfa/config";
import { sql } from "@sfa/db";
import { describe, expect, test } from "vitest";
import { withLocale } from "../../i18n/index.ts";
import { projectCatalog, questionPart } from "./catalog.ts";
import { answersColumns, compileReport, photoColumns } from "./compiler.ts";
import { conditionText, filterLines, sheetNames } from "./export-text.ts";

const demo = JSON.parse(
  readFileSync(new URL("../../../../../demo/visit-template.json", import.meta.url), "utf8"),
);
const catalog = () =>
  projectCatalog(questionPart([demo]), {
    outlet: [{ key: "Format", name: "Format", active: true }],
    product: [],
  });
const ctx = () => ({
  catalog: catalog(),
  today: "2026-10-15",
  now: new Date("2026-10-15T10:00:00Z"),
  timezone: "Europe/Warsaw",
  team: undefined,
  lastPullAt: (u: ReturnType<typeof sql>) => sql`(SELECT NULL::timestamptz WHERE ${u} IS NULL)`,
});

describe("catalog", () => {
  test("system fields and standard attributes in Russian; the project's own as written", () => {
    const ru = withLocale("ru", catalog);
    expect(ru.fields.get("sys.user")?.label).toBe("Сотрудник");
    expect(ru.fields.get("sys.plan_completion")?.label).toBe("Выполнение плана, %");
    expect(ru.fields.get("attr.outlet.chain")?.label).toBe("Сеть");
    expect(ru.fields.get("attr.outlet.Format")?.label).toBe("Format");
    const en = catalog();
    expect(en.fields.get("sys.user")?.label).toBe("Staff");
    expect(en.fields.get("attr.outlet.chain")?.label).toBe("Chain");
    expect(ru.fields.get("q.on_shelf")?.label).toBe(en.fields.get("q.on_shelf")?.label);
  });
});

describe("compiled columns", () => {
  const view = (key: string, index: number) => {
    const template = standardReportTemplates().find((t) => t.key === key);
    const result = template && instantiateReportTemplate(template, {});
    if (!result?.ok) throw new Error(key);
    return result.views[index] as ReportDefinition;
  };

  test("a standard view: default labels of metrics by the language", () => {
    const def = view("team_activity", 0);
    const labels = (locale: "en" | "ru") =>
      withLocale(locale, () => compileReport(def, ctx()).columns.map((c) => c.label));
    expect(labels("en")).toEqual([
      "Staff",
      "Visits",
      "First visit",
      "Last visit",
      "Average duration",
      "Out of geofence, %",
      "Last sync",
    ]);
    expect(labels("ru")).toEqual([
      "Сотрудник",
      "Визиты",
      "Первый визит",
      "Последний визит",
      "Средняя длительность",
      "Вне геозоны, %",
      "Последняя синхронизация",
    ]);
  });

  test("the photo feed and «Answers»", () => {
    expect(withLocale("ru", () => photoColumns().map((c) => c.label))).toEqual([
      "Фото",
      "Визит",
      "Дата",
      "Сотрудник",
      "Точка",
      "SKU",
      "Вопрос",
      "Задача",
      "Источник",
      "Время съёмки",
      "Старое фото",
    ]);
    expect(photoColumns().map((c) => c.label)).toEqual([
      "Photo",
      "Visit",
      "Date",
      "Staff",
      "Outlet",
      "SKU",
      "Question",
      "Task",
      "Source",
      "Taken at",
      "Old photo",
    ]);
    expect(withLocale("ru", () => answersColumns(catalog()).map((c) => c.label))).toEqual([
      "Дата",
      "Точка",
      "Сеть",
      "Регион",
      "Сотрудник",
      "Вопрос",
      "SKU",
      "Значение",
      "Тип",
      "Визит",
    ]);
    expect(answersColumns(catalog()).map((c) => c.label)).toEqual([
      "Date",
      "Outlet",
      "Chain",
      "Region",
      "Staff member",
      "Question",
      "SKU",
      "Value",
      "Type",
      "Visit",
    ]);
  });
});

describe("texts of an export", () => {
  const filter: ReportFilter = {
    all: [
      { field: "sys.date", op: "between", value: { relative: "last_7_days" } },
      { field: "attr.outlet.chain", op: "in", value: ["Lidl", "Biedronka"] },
      { not: { field: "q.on_shelf", op: "eq", value: true } },
    ],
  };
  const textCtx = () => ({ catalog: catalog(), today: "2026-10-15", names: new Map() });

  test("the lines «Period» and «Filter» in the language of the request", () => {
    expect(withLocale("ru", () => filterLines(filter, textCtx()))).toEqual([
      ["Период", "последние 7 дней (2026-10-09 – 2026-10-15)"],
      ["Фильтр", "Сеть из Lidl, Biedronka"],
      ["Фильтр", expect.stringMatching(/^не \(.+ = да\)$/)],
    ]);
    expect(filterLines(filter, textCtx())).toEqual([
      ["Period", "last 7 days (2026-10-09 – 2026-10-15)"],
      ["Filter", "Chain in Lidl, Biedronka"],
      ["Filter", expect.stringMatching(/^not \(.+ = yes\)$/)],
    ]);
    expect(withLocale("ru", () => filterLines(undefined, textCtx()))).toEqual([
      ["Период", "все даты"],
    ]);
    const any: ReportFilter = {
      any: [
        { field: "sys.date", op: "eq", value: { relative: "today" } },
        { field: "sys.date", op: "active_on", value: "2026-10-01" },
      ],
    };
    expect(withLocale("ru", () => conditionText(any, textCtx()))).toBe(
      "(Дата = сегодня (2026-10-15 – 2026-10-15) или Дата действует на 2026-10-01)",
    );
  });

  test("fallback sheet names in Russian; «Parameters» is taken in both languages", () => {
    expect(withLocale("ru", () => sheetNames(["Параметры", "a/b", "OOS"]))).toEqual([
      "Данные",
      "Данные 2",
      "OOS",
    ]);
    expect(sheetNames(["parameters", "Параметры", "Данные"])).toEqual(["Data", "Data 2", "Данные"]);
  });
});
