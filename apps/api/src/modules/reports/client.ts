// What the client observer sees of reports (task 5.11, ADR-0074 п. 2–4): the catalog without the
// agency's own fields and, with «Hide staff names from the client», without the staff fields; a
// stored view brought down to that catalog; the name shown instead of a person's.
import type {
  AnswersReport,
  KpiReport,
  PhotosReport,
  ReportDefinition,
  ReportDimension,
  ReportFilter,
  ReportMetric,
} from "@sfa/config";
import type { ProjectCatalog } from "./catalog.ts";

/** Fields of the agency's own work the observer never sees (В1: tasks, team activity). */
export const AGENCY_FIELDS: readonly string[] = [
  "sys.tasks",
  "sys.tasks_done",
  "sys.tasks_overdue",
  "sys.tasks_cancelled",
  "sys.task_completion",
  "sys.last_sync_at",
];

/** Fields that name a person: hidden from the observer by the project setting (В2). */
export const STAFF_FIELDS: readonly string[] = ["sys.user", "sys.supervisor"];

/** Fields the observer does not see: the agency's, and the staff ones if names are hidden. */
export function hiddenFields(hideStaffNames: boolean): ReadonlySet<string> {
  return new Set([...AGENCY_FIELDS, ...(hideStaffNames ? STAFF_FIELDS : [])]);
}

/** The catalog without `hidden`: a definition naming one of them is refused by the compiler. */
export function clientCatalog(
  catalog: ProjectCatalog,
  hidden: ReadonlySet<string>,
): ProjectCatalog {
  return {
    ...catalog,
    fields: new Map([...catalog.fields].filter(([id]) => !hidden.has(id))),
  };
}

const dimField = (d: ReportDimension) => (typeof d === "string" ? d : d.field);

/** Whether the filter has a condition on one of `hidden`. */
function mentions(filter: ReportFilter, hidden: ReadonlySet<string>): boolean {
  if ("all" in filter) return filter.all.some((f) => mentions(f, hidden));
  if ("any" in filter) return filter.any.some((f) => mentions(f, hidden));
  if ("not" in filter) return mentions(filter.not, hidden);
  return hidden.has(filter.field);
}

/**
 * The filter without conditions on `hidden`, each taken as true: it only widens the rows, never
 * narrows them (ADR-0074 п. 3). In `all` the condition goes; `any` with a part left true is true as
 * a whole; `not` over a condition on a hidden field goes as a whole. `undefined` — nothing left.
 */
function filterWithout(
  filter: ReportFilter | undefined,
  hidden: ReadonlySet<string>,
): ReportFilter | undefined {
  if (filter === undefined) return undefined;
  if ("all" in filter) {
    const parts = filter.all.flatMap((f) => {
      const kept = filterWithout(f, hidden);
      return kept === undefined ? [] : [kept];
    });
    return parts.length === 0 ? undefined : ({ all: parts } as ReportFilter);
  }
  if ("any" in filter) {
    const parts = filter.any.map((f) => filterWithout(f, hidden));
    if (parts.some((f) => f === undefined)) return undefined;
    return { any: parts } as ReportFilter;
  }
  if ("not" in filter) return mentions(filter.not, hidden) ? undefined : filter;
  return hidden.has(filter.field) ? undefined : filter;
}

/**
 * A stored view as the observer gets it (ADR-0074 п. 3): hidden fields leave the rows, the columns,
 * the sort and the filters; rows left empty take the columns, and with no dimension at all the view
 * becomes a KPI of its first metric. A view without hidden fields comes back as it is.
 */
export function clientView(def: ReportDefinition, hidden: ReadonlySet<string>): ReportDefinition {
  const filters = filterWithout(def.filters, hidden);
  const withFilters = <T extends { filters?: ReportFilter }>(d: T): T => {
    const { filters: _, ...rest } = d;
    return (filters === undefined ? rest : { ...rest, filters }) as T;
  };
  // «Answers» has fixed columns: its staff column becomes «Staff member» (ADR-0087 п. 6).
  if (def.view === "kpi" || def.view === "photos" || def.view === "answers") {
    return withFilters(def);
  }
  const grouped = def as Exclude<ReportDefinition, KpiReport | PhotosReport | AnswersReport> & {
    columns?: ReportDimension[];
  };
  const keep = (dims: readonly ReportDimension[] | undefined) =>
    (dims ?? []).filter((d) => !hidden.has(dimField(d)));
  let rows = keep(grouped.rows);
  let columns = keep(grouped.columns);
  if (rows.length === 0) [rows, columns] = [columns, []];
  const metrics: readonly ReportMetric[] = def.metrics ?? [];
  const [first] = metrics;
  if (rows.length === 0 && first !== undefined) {
    const kpi: KpiReport = {
      schema_version: def.schema_version,
      title: def.title,
      view: "kpi",
      metrics: [first],
    };
    return withFilters(kpi);
  }
  const sort = def.sort?.filter((s) => !("field" in s) || !hidden.has(s.field));
  const { sort: _, columns: __, ...rest } = grouped;
  const out = {
    ...rest,
    rows,
    ...(columns.length > 0 ? { columns } : {}),
    ...(sort !== undefined && sort.length > 0 ? { sort } : {}),
  } as ReportDefinition;
  return withFilters(out);
}
