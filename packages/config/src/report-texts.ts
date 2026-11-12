import type { ReportTemplate } from "./generated/report-definition.ts";
import { reportTemplateTextsJson } from "./generated/report-template-texts.ts";
import { REPORT_SYSTEM_FIELDS, type ReportSystemField } from "./reports.ts";

// Texts of reports by language (ADR-0094 п. 8). English is in the templates and in
// REPORT_SYSTEM_FIELDS; other languages — contracts/report-templates/i18n/<locale>.json by template
// key and path of the text, and the labels of system fields below.

/** Languages of report texts. */
export type ReportLocale = "en" | "ru";

/** `[path, text]` of every text of a template: its title, view titles, labels of fields. */
export function templateTexts(template: ReportTemplate): [string, string][] {
  const out: [string, string][] = [["title", template.title]];
  template.views.forEach((view, i) => {
    const at = `views.${i}`;
    out.push([`${at}.title`, view.title]);
    for (const part of ["rows", "columns", "metrics"] as const) {
      const items: unknown = (view as unknown as Record<string, unknown>)[part];
      if (!Array.isArray(items)) continue;
      items.forEach((item: unknown, j) => {
        const label = typeof item === "object" && item !== null && "label" in item && item.label;
        if (typeof label === "string") out.push([`${at}.${part}.${j}.label`, label]);
      });
    }
  });
  return out;
}

const textsOf = (locale: ReportLocale, key: string): Record<string, string> | undefined =>
  locale === "en" ? undefined : reportTemplateTextsJson[locale]?.[key];

/** The title of a standard report in `locale`; English when there is no translation. */
export function reportTemplateTitle(template: ReportTemplate, locale: ReportLocale): string {
  return textsOf(locale, template.key)?.title ?? template.title;
}

/**
 * Stored views of a standard report with its texts in `locale`. A view of the template and the
 * stored one have the same place, but not always the same metrics (an unbound optional parameter
 * removes some): a text is translated by its English text in the template's view of that place;
 * a text the template does not have stays as it is.
 */
export function localizedReportViews(
  template: ReportTemplate,
  views: readonly unknown[],
  locale: ReportLocale,
): unknown[] {
  const texts = textsOf(locale, template.key);
  if (texts === undefined) return [...views];
  const byView = new Map<number, Map<string, string>>();
  for (const [path, english] of templateTexts(template)) {
    const match = /^views\.(\d+)\./.exec(path);
    const translated = texts[path];
    if (match === null || translated === undefined) continue;
    const index = Number(match[1]);
    const map = byView.get(index) ?? new Map<string, string>();
    map.set(english, translated);
    byView.set(index, map);
  }
  return views.map((view, i) => {
    const map = byView.get(i);
    if (map === undefined || view === null || typeof view !== "object") return view;
    const tr = (text: unknown) => (typeof text === "string" ? (map.get(text) ?? text) : text);
    const out: Record<string, unknown> = { ...view };
    if ("title" in out) out.title = tr(out.title);
    for (const part of ["rows", "columns", "metrics"] as const) {
      const items = out[part];
      if (!Array.isArray(items)) continue;
      out[part] = items.map((item: unknown) =>
        typeof item === "object" && item !== null && "label" in item
          ? { ...item, label: tr(item.label) }
          : item,
      );
    }
    return out;
  });
}

const RU_FIELDS: Record<ReportSystemField, string> = {
  "sys.date": "Дата",
  "sys.user": "Сотрудник",
  "sys.supervisor": "Супервайзер",
  "sys.outlet": "Точка",
  "sys.product": "SKU",
  "sys.planned": "По плану",
  "sys.visit_status": "Статус визита",
  "sys.cancel_reason": "Причина отмены",
  "sys.question": "Вопрос",
  "sys.visits": "Визиты",
  "sys.planned_visits": "План",
  "sys.plan_done_visits": "Выполнено",
  "sys.plan_missed_visits": "Пропущено",
  "sys.plan_completion": "Выполнение плана, %",
  "sys.cancelled_visits": "Отменено",
  "sys.corrected_visits": "Исправлено",
  "sys.avg_duration": "Средняя длительность",
  "sys.out_of_geofence_share": "Вне геозоны, %",
  "sys.first_visit_at": "Первый визит",
  "sys.last_visit_at": "Последний визит",
  "sys.last_sync_at": "Последняя синхронизация",
  "sys.photos": "Фото",
  "sys.tasks": "Задачи",
  "sys.tasks_done": "Выполнено",
  "sys.tasks_overdue": "Просрочено",
  "sys.tasks_cancelled": "Отменено",
  "sys.task_completion": "Выполнено задач, %",
  "sys.order": "Номер заказа",
  "sys.orders": "Заказы",
  "sys.order_sum": "Сумма заказов",
  "sys.order_lines": "Строки заказов",
  "sys.order_quantity": "Количество",
  "sys.order_line_sum": "Сумма строк",
};

/** The label of a system field in `locale`. */
export function reportFieldLabel(field: ReportSystemField, locale: ReportLocale): string {
  return locale === "ru" ? RU_FIELDS[field] : REPORT_SYSTEM_FIELDS[field].label;
}
