// ADR-0094 п. 8: every text of every standard template has its Russian translation, and stored
// views get them by place and English text.
import { describe, expect, test } from "vitest";
import { reportTemplateTextsJson } from "./generated/report-template-texts.ts";
import {
  localizedReportViews,
  reportFieldLabel,
  reportTemplateTitle,
  templateTexts,
} from "./report-texts.ts";
import {
  instantiateReportTemplate,
  REPORT_SYSTEM_FIELDS,
  type ReportSystemField,
  standardReportTemplates,
} from "./reports.ts";

const templates = standardReportTemplates();
const template = (key: string) => {
  const found = templates.find((t) => t.key === key);
  if (found === undefined) throw new Error(key);
  return found;
};

describe("translations of the templates", () => {
  const ru = reportTemplateTextsJson.ru ?? {};

  test("only the templates of the repository", () => {
    expect(Object.keys(ru).sort()).toEqual(templates.map((t) => t.key).sort());
  });

  test.each(templates.map((t) => [t.key, t] as const))("%s: every text, nothing else", (key, t) => {
    const texts = ru[key] ?? {};
    expect(Object.keys(texts).sort()).toEqual(
      templateTexts(t)
        .map(([path]) => path)
        .sort(),
    );
    for (const text of Object.values(texts)) {
      expect(text.trim()).not.toBe("");
      expect(text).not.toMatch(/\{\{/);
    }
  });

  test.each(templates.map((t) => [t.key, t] as const))(
    "%s: view titles fit a sheet name of Excel in both languages (ADR-0076 п. 6)",
    (key, t) => {
      const fits = (name: string) => name.length <= 31 && !/[:\\/?*[\]]/.test(name);
      t.views.forEach((view, i) => {
        expect(fits(view.title), view.title).toBe(true);
        const translated = ru[key]?.[`views.${i}.title`] ?? "";
        expect(fits(translated), translated).toBe(true);
      });
    },
  );

  test.each(templates.map((t) => [t.key, t] as const))(
    "%s: one English text of a view has one translation",
    (key, t) => {
      const seen = new Map<string, string>();
      for (const [path, english] of templateTexts(t)) {
        const view = /^views\.\d+\./.exec(path)?.[0];
        if (view === undefined) continue;
        const translated = ru[key]?.[path] as string;
        const id = `${view}${english}`;
        expect(seen.get(id) ?? translated).toBe(translated);
        seen.set(id, translated);
      }
    },
  );
});

describe("localized texts", () => {
  test("the title", () => {
    expect(reportTemplateTitle(template("prices"), "ru")).toBe("Цены");
    expect(reportTemplateTitle(template("prices"), "en")).toBe("Prices");
  });

  test("views of the template instantiated: titles and labels by place", () => {
    const prices = template("prices");
    const full = instantiateReportTemplate(prices, { price: "price", rrp: "rrp" });
    const short = instantiateReportTemplate(prices, { price: "price" });
    if (!full.ok || !short.ok) throw new Error("instantiate");
    const [view] = localizedReportViews(prices, full.views, "ru") as {
      title: string;
      metrics: { label: string }[];
    }[];
    expect(view?.title).toBe("Цены на полке по SKU и сетям");
    expect(view?.metrics.map((m) => m.label)).toEqual([
      "Мин.",
      "Средняя",
      "Макс.",
      "Отклонение от РРЦ, %",
    ]);
    // Without the RRP the deviation is left out: the others keep their translation.
    const [without] = localizedReportViews(prices, short.views, "ru") as {
      metrics: { label: string }[];
    }[];
    expect(without?.metrics.map((m) => m.label)).toEqual(["Мин.", "Средняя", "Макс."]);
    expect(localizedReportViews(prices, full.views, "en")).toEqual(full.views);
  });

  test("a text the template does not have stays; views without a template place too", () => {
    const tasks = template("tasks");
    const views = [
      { title: "Mine", view: "table", rows: ["sys.user", { field: "sys.date", label: "Day" }] },
      { title: "Tasks by assignee" },
      null,
    ];
    expect(localizedReportViews(tasks, views, "ru")).toEqual([
      { title: "Mine", view: "table", rows: ["sys.user", { field: "sys.date", label: "Day" }] },
      { title: "Tasks by assignee" },
      null,
    ]);
    const kpi = localizedReportViews(
      template("plan_completion"),
      [{}, { title: "Plan completion" }],
      "ru",
    );
    expect(kpi).toEqual([{}, { title: "Выполнение плана" }]);
  });

  test("labels of system fields in both languages", () => {
    for (const field of Object.keys(REPORT_SYSTEM_FIELDS) as ReportSystemField[]) {
      expect(reportFieldLabel(field, "en")).toBe(REPORT_SYSTEM_FIELDS[field].label);
      expect(reportFieldLabel(field, "ru")).toMatch(/[а-яё]|^SKU$/i);
    }
  });
});
