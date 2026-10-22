// Filters of the report screen over a definition (ADR-0065 п. 6): the period replaces the value of
// every condition on `sys.date`, the date — of every `active_on`, extra conditions join by `all`.
import type {
  RelativeDate,
  ReportDefinition,
  ReportFilter,
  ReportFilterCompare,
  ReportRange,
} from "@sfa/config";

export interface ScreenFilters {
  period?: ReportRange | undefined;
  /** The day of `active_on` («Promo» on the chosen date). */
  date?: string | RelativeDate | undefined;
  filters?: ReportFilter | undefined;
}

function replaced(
  filter: ReportFilter,
  screen: ScreenFilters,
  seen: { period: boolean },
): ReportFilter {
  if ("all" in filter)
    return { all: filter.all.map((f) => replaced(f, screen, seen)) } as ReportFilter;
  if ("any" in filter)
    return { any: filter.any.map((f) => replaced(f, screen, seen)) } as ReportFilter;
  if ("not" in filter) return { not: replaced(filter.not, screen, seen) };
  const c: ReportFilterCompare = filter;
  if (screen.period !== undefined && c.field === "sys.date") {
    seen.period = true;
    return { field: c.field, op: "between", value: screen.period };
  }
  if (screen.date !== undefined && c.op === "active_on") {
    return { ...c, value: screen.date };
  }
  return c;
}

/** The definition with the screen's filters applied; the result is checked like any definition. */
export function withScreen(def: ReportDefinition, screen: ScreenFilters): ReportDefinition {
  const seen = { period: false };
  const parts: ReportFilter[] = [];
  if (def.filters !== undefined) parts.push(replaced(def.filters, screen, seen));
  if (screen.period !== undefined && !seen.period) {
    parts.push({ field: "sys.date", op: "between", value: screen.period });
  }
  if (screen.filters !== undefined) parts.push(screen.filters);
  if (parts.length === 0) return def;
  const [first, ...rest] = parts as [ReportFilter, ...ReportFilter[]];
  return { ...def, filters: rest.length === 0 ? first : { all: [first, ...rest] } };
}
