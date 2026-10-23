import type { ReportDefinition } from "@sfa/config";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import {
  CellStyleModule,
  ClientSideRowModelModule,
  type ColDef,
  type ColGroupDef,
  type ICellRendererParams,
  ModuleRegistry,
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { EmptyState } from "@/components/empty-state";
import {
  ClearFiltersIcon,
  ExcelIcon,
  PhotosDownloadIcon,
  RefreshIcon,
  ReportsIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AnswersTable } from "@/features/answers-table";
import { ExportButton } from "@/features/exports";
import { PhotoFeed } from "@/features/photo-feed";
import {
  useProjects,
  useReportDefinitionRuns,
  useReportFields,
  useReportPages,
  useReportRun,
  useReports,
} from "@/features/queries";
import { ReportChart } from "@/features/report-chart";
import { t } from "@/i18n";
import { Rich } from "@/i18n/rich";
import { canManageReportSettings, canViewVisits, isObserver, staffNamesHidden } from "@/lib/access";
import {
  answersOptions,
  answersRunFilters,
  periodBounds,
  periodHint,
  periodTooLong,
} from "@/lib/answers";
import { useApi } from "@/lib/api-context";
import {
  PHOTO_SCREEN_FIELDS,
  type PhotoQuery,
  photoChoicesDefinition,
  photoQuery,
} from "@/lib/photo-report";
import {
  applicableSearch,
  cellKey,
  chartData,
  choicesDefinition,
  defaultPeriod,
  dimensionText,
  expandable,
  expandableValue,
  levelDefinition,
  metricText,
  PERIOD_PRESETS,
  type PeriodPreset,
  type PivotLayout,
  type PivotLine,
  photoReportSearch,
  pivotLayout,
  REPORT_PARAM_LABELS,
  type ReportListEntry,
  type ReportParam,
  type ReportResult,
  type ReportSearch,
  type ReportValue,
  type RunRefusal,
  reportViews,
  runFilters,
  runRefusal,
  SCREEN_FIELDS,
  type ScreenField,
  screenOptions,
  screenOrder,
} from "@/lib/reports";
import { gridLocaleText, gridTheme } from "@/theme/ag-grid";
import { LoadState, PageTitle } from "./app-layout";

// Rows held in the browser: the server groups and sorts them (RFC-5, AG Grid Community); metric
// columns are aligned right.
ModuleRegistry.registerModules([ClientSideRowModelModule, CellStyleModule]);

const ROUTE = "/app/projects/$projectId/reports/$reportId" as const;
const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";
/** The server sorts; one object for every render, so the grid does not rebuild its columns. */
const DEFAULT_COL_DEF = { sortable: false, suppressMovable: true };

/** Today in the project's time zone, `YYYY-MM-DD`. */
function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
}

/** How long the choices of a filter stay fresh: they change only with new visits. */
const CHOICES_STALE_MS = 5 * 60_000;

type RunFilters = ReturnType<typeof runFilters>;

/**
 * Platform admin, Project admin, supervisor, observer: one report with its filters (task 5.7, RFC-5
 * «Стандартные отчёты», ADR-0063 п. 4): KPI on top, the main table or pivot, charts below; the
 * photo report — its feed (task 5.8). The filters live in the URL, so a link opens the report as
 * it is on the screen. The API narrows the rows of a supervisor to their team.
 */
export function ReportPage() {
  const { projectId, reportId } = useParams({ from: ROUTE });
  const project = useProjects([projectId])[0]?.data;
  const user = useApi().session.get()?.user;
  const reports = useReports(projectId);
  const report = reports.data?.find((r) => r.id === reportId);
  return (
    <>
      <Link
        to="/projects/$projectId/reports"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        {t().reports.backToReports}
      </Link>
      <PageTitle>{report?.title ?? t().reports.reportFallback}</PageTitle>
      <LoadState isPending={reports.isPending} error={reports.error} />
      {reports.data && !report && (
        <p className="text-sm text-muted-foreground">{t().reports.notInProject}</p>
      )}
      {/* The observer waits for the project: it says whether staff names are hidden (S5-9). */}
      {report && (project || !(user && isObserver(user, projectId))) && (
        <ReportScreen
          projectId={projectId}
          report={report}
          photosReportId={reports.data?.find((r) => r.template_key === "photos")?.id}
          timeZone={project?.timezone ?? "UTC"}
          staffHidden={staffNamesHidden(user, project)}
        />
      )}
    </>
  );
}

function ReportScreen({
  projectId,
  report,
  photosReportId,
  timeZone,
  staffHidden,
}: {
  projectId: string;
  report: ReportListEntry;
  photosReportId: string | undefined;
  timeZone: string;
  /** Names hidden from the observer: no «Employee» and «Supervisor» filters (S5-9). */
  staffHidden: boolean;
}) {
  const search = useSearch({ from: ROUTE });
  const navigate = useNavigate();
  const views = reportViews(report);
  // The photo report (task 5.8) filters by what its feed API takes: no region and no supervisor,
  // but the question and the SKU of the photos.
  const photos = views[0]?.view === "photos";
  // «Answers» (task 7.13): a row per answer, filtered by the question too, at most 93 days.
  const answers = views[0]?.view === "answers";
  const options = photos
    ? {
        period: true,
        date: false,
        fields: PHOTO_SCREEN_FIELDS.filter((f) => !staffHidden || f !== "user"),
      }
    : answers
      ? answersOptions(staffHidden)
      : screenOptions(views, staffHidden);
  const applied =
    photos || answers
      ? {
          ...applicableSearch(search, options),
          ...(search.question ? { question: search.question } : {}),
        }
      : applicableSearch(search, options);
  // The feed's query; its dates also give the choices of the filters, so they are of the same days.
  const feed = photos ? photoQuery(applied, defaultPeriod(views), todayIn(timeZone)) : undefined;
  const filters = feed
    ? { ...runFilters(applied), period: { from: feed.from, to: feed.to } }
    : answers
      ? answersRunFilters(applied)
      : runFilters(applied);
  const setSearch = (next: ReportSearch) =>
    void navigate({
      to: "/projects/$projectId/reports/$reportId",
      params: { projectId, reportId: report.id },
      search: next,
      replace: true,
    });
  const notConfigured = report.missing_params.length > 0;
  return (
    <>
      {!notConfigured && (
        <ReportFilters
          projectId={projectId}
          views={views}
          options={options}
          search={applied}
          filters={filters}
          timeZone={timeZone}
          onChange={setSearch}
          {...(photos
            ? {
                choiceDefinition: photoChoicesDefinition,
                extra: (set: SetSearch) => (
                  <PhotoFilters projectId={projectId} search={applied} set={set} />
                ),
              }
            : answers
              ? {
                  periodLimit: true,
                  extra: (set: SetSearch) => (
                    <AnswerQuestionFilter projectId={projectId} search={applied} set={set} />
                  ),
                }
              : {})}
        />
      )}
      {!notConfigured && (
        <div className="flex justify-end">
          {feed ? (
            <ExportButton
              projectId={projectId}
              label={t().reports.downloadPhotos}
              icon={PhotosDownloadIcon}
              request={() => ({ kind: "zip", ...feed })}
            />
          ) : (
            <ExportButton
              projectId={projectId}
              label={t().reports.excel}
              icon={ExcelIcon}
              // Every view, a sheet each (ADR-0076 п. 3), with the filters on the screen.
              request={() => ({ kind: "excel", report_id: report.id, ...filters })}
            />
          )}
        </div>
      )}
      {feed && !notConfigured ? (
        <PhotoReportFeed projectId={projectId} query={feed} timeZone={timeZone} />
      ) : answers && !notConfigured ? (
        <AnswersView
          key={JSON.stringify(filters)}
          projectId={projectId}
          reportId={report.id}
          title={views[0]?.title ?? report.title}
          filters={filters}
        />
      ) : notConfigured ? (
        <NotConfigured projectId={projectId} missing={report.missing_params} />
      ) : (
        screenOrder(views).map((i) => (
          <ReportView
            // Another report or new filters — a new view: expanded groups of a pivot close.
            key={`${report.id}:${i}:${JSON.stringify(filters)}`}
            projectId={projectId}
            reportId={report.id}
            index={i}
            view={views[i] as ReportDefinition}
            filters={filters}
            search={applied}
            photosReportId={photosReportId}
            timeZone={timeZone}
          />
        ))
      )}
    </>
  );
}

// --- Filters -----------------------------------------------------------------------------------

type SetSearch = (patch: Partial<ReportSearch>) => void;

/** The choices of a filter: values met in the visits of the period (the last 30 days without one). */
const choicesPeriod = (filters: RunFilters) =>
  filters.period ?? {
    from: { relative: "last_30_days" as const },
    to: { relative: "last_30_days" as const },
  };

function ReportFilters({
  projectId,
  views,
  options,
  search,
  filters,
  timeZone,
  onChange,
  choiceDefinition,
  extra,
  periodLimit = false,
}: {
  projectId: string;
  views: ReportDefinition[];
  options: { period: boolean; date: boolean; fields: ScreenField[] };
  search: ReportSearch;
  filters: RunFilters;
  timeZone: string;
  onChange: (next: ReportSearch) => void;
  /** The definition listing the choices of a field (the photo report counts photos). */
  choiceDefinition?: (field: ScreenField) => ReportDefinition;
  /** Filters of one report after the common ones. */
  extra?: (set: SetSearch) => ReactNode;
  /** Custom dates at most 93 days apart («Answers», RFC-5). */
  periodLimit?: boolean;
}) {
  const preset = search.period ?? defaultPeriod(views) ?? "";
  const period = choicesPeriod(filters);
  const choices = useReportDefinitionRuns(
    projectId,
    options.fields.map((f) => ({
      definition: choiceDefinition ? choiceDefinition(f) : choicesDefinition(f, views),
      period,
    })),
    CHOICES_STALE_MS,
  );
  const set: SetSearch = (patch) => {
    const next: ReportSearch = { ...search, ...patch };
    for (const key of Object.keys(next) as (keyof ReportSearch)[]) {
      if (next[key] === undefined || next[key] === "") delete next[key];
    }
    onChange(next);
  };
  // Own state keeps a date being typed; the URL (a link, back and forward) replaces it.
  const [from, setFrom] = useState(search.from ?? "");
  const [to, setTo] = useState(search.to ?? "");
  useEffect(() => setFrom(search.from ?? ""), [search.from]);
  useEffect(() => setTo(search.to ?? ""), [search.to]);
  const custom = search.period === "custom" || preset === "custom";
  const bounds: { minFrom?: string | undefined; maxTo?: string | undefined } = periodLimit
    ? periodBounds(from || undefined, to || undefined)
    : {};
  /** A custom period the screen keeps but does not apply: longer than «Answers» takes. */
  const fits = (f: string, until: string) =>
    !periodLimit || !periodTooLong({ period: "custom", from: f, to: until });
  return (
    <section aria-label={t().reports.filters} className="flex flex-wrap items-end gap-4">
      {options.period && (
        <div className="grid gap-1">
          <Label htmlFor="report-period">{t().reports.period}</Label>
          <select
            id="report-period"
            className={SELECT}
            value={preset}
            onChange={(e) => {
              const value = e.target.value as PeriodPreset | "custom";
              if (value === "custom") {
                const today = todayIn(timeZone);
                setFrom(from || today);
                setTo(to || today);
                set({ period: "custom", from: from || today, to: to || today });
              } else set({ period: value, from: undefined, to: undefined });
            }}
          >
            {Object.entries(PERIOD_PRESETS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
            <option value="custom">{t().reports.customDates}</option>
          </select>
        </div>
      )}
      {options.period && custom && (
        <>
          <div className="grid gap-1">
            <Label htmlFor="report-from">{t().reports.from}</Label>
            <Input
              id="report-from"
              type="date"
              className="w-40"
              value={from}
              max={to || undefined}
              min={bounds.minFrom}
              onChange={(e) => {
                setFrom(e.target.value);
                if (e.target.value && to && e.target.value <= to && fits(e.target.value, to))
                  set({ period: "custom", from: e.target.value, to });
              }}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="report-to">{t().reports.to}</Label>
            <Input
              id="report-to"
              type="date"
              className="w-40"
              value={to}
              min={from || undefined}
              max={bounds.maxTo}
              onChange={(e) => {
                setTo(e.target.value);
                if (e.target.value && from && from <= e.target.value && fits(from, e.target.value))
                  set({ period: "custom", from, to: e.target.value });
              }}
            />
          </div>
          {periodLimit && (
            <p
              className={`self-center text-xs ${from && to && !fits(from, to) ? "text-destructive" : "text-muted-foreground"}`}
            >
              {periodHint()}
            </p>
          )}
        </>
      )}
      {options.date && (
        <div className="grid gap-1">
          <Label htmlFor="report-date">{t().reports.date}</Label>
          <Input
            id="report-date"
            type="date"
            className="w-40"
            value={search.date ?? ""}
            onChange={(e) => set({ date: e.target.value || undefined })}
          />
        </div>
      )}
      {options.fields.map((field, i) => (
        <FieldFilter
          key={field}
          field={field}
          value={search[field]}
          result={choices[i]?.data}
          onChange={(value) => set({ [field]: value })}
        />
      ))}
      {extra?.(set)}
      {Object.keys(search).length > 0 && (
        <Button variant="outline" size="sm" onClick={() => onChange({})}>
          <ClearFiltersIcon className="size-4" />
          {t().reports.resetFilters}
        </Button>
      )}
    </section>
  );
}

function FieldFilter({
  field,
  value,
  result,
  onChange,
}: {
  field: ScreenField;
  value: string | undefined;
  result: ReportResult | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const column = result?.columns[0];
  const values = (result?.rows ?? [])
    .map((r) => r[0] ?? null)
    .filter((v): v is string => typeof v === "string" && v !== "");
  const text = (v: string) =>
    column ? dimensionText(column, v, result?.labels ?? {}) : (result?.labels[v] ?? v);
  return (
    <ChoiceFilter
      id={`report-filter-${field}`}
      label={SCREEN_FIELDS[field].label}
      value={value}
      choices={values.map((v) => ({ value: v, text: text(v) }))}
      onChange={onChange}
    />
  );
}

function ChoiceFilter({
  id,
  label,
  value,
  choices,
  onChange,
}: {
  id: string;
  label: string;
  value: string | undefined;
  choices: { value: string; text: string }[];
  onChange: (value: string | undefined) => void;
}) {
  // A value from a link that the period no longer has stays selectable.
  const all =
    value !== undefined && !choices.some((c) => c.value === value)
      ? [{ value, text: value }, ...choices]
      : choices;
  return (
    <div className="grid gap-1">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        className={`${SELECT} max-w-56`}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
      >
        <option value="">{t().reports.all}</option>
        {all.map((c) => (
          <option key={c.value} value={c.value}>
            {c.text}
          </option>
        ))}
      </select>
    </div>
  );
}

// --- Photo report ------------------------------------------------------------------------------

/**
 * The question of the photo report (S5-5): photo questions of every published version (an old one
 * is marked).
 */
function PhotoFilters({
  projectId,
  search,
  set,
}: {
  projectId: string;
  search: ReportSearch;
  set: SetSearch;
}) {
  const fields = useReportFields(projectId);
  const questions = (fields.data?.fields ?? [])
    .filter((f) => f.type === "photo" && f.id.startsWith("q."))
    .map((f) => ({
      value: f.id.slice("q.".length),
      text: f.archived ? t().reports.notInTemplate(f.label) : f.label,
    }));
  return (
    <ChoiceFilter
      id="report-filter-question"
      label={t().reports.question}
      value={search.question}
      choices={questions}
      onChange={(question) => set({ question })}
    />
  );
}

/**
 * The question of «Answers»: every question of the catalog (В8), an old one marked; photo
 * questions too — their rows count the photos.
 */
function AnswerQuestionFilter({
  projectId,
  search,
  set,
}: {
  projectId: string;
  search: ReportSearch;
  set: SetSearch;
}) {
  const fields = useReportFields(projectId);
  const questions = (fields.data?.fields ?? [])
    .filter((f) => f.id.startsWith("q."))
    .map((f) => ({
      value: f.id.slice("q.".length),
      text: f.archived ? t().reports.notInTemplate(f.label) : f.label,
    }))
    .sort((a, b) => a.text.localeCompare(b.text));
  return (
    <ChoiceFilter
      id="report-filter-question"
      label={t().reports.question}
      value={search.question}
      choices={questions}
      onChange={(question) => set({ question })}
    />
  );
}

/** «Answers» with the screen's filters: pages of 500 rows (ADR-0087 п. 5). */
function AnswersView({
  projectId,
  reportId,
  title,
  filters,
}: {
  projectId: string;
  reportId: string;
  title: string;
  filters: RunFilters;
}) {
  const api = useApi();
  const user = useSyncExternalStore(
    (listener) => api.session.subscribe(listener),
    () => api.session.get()?.user,
  );
  const pages = useReportPages(projectId, reportId, { view: 0, ...filters });
  return (
    <section aria-label={title} className="grid gap-2">
      <RunState
        projectId={projectId}
        isPending={pages.isPending}
        error={pages.error}
        onRetry={() => void pages.refetch()}
      />
      {pages.data && (
        <AnswersTable
          title={title}
          pages={pages.data.pages}
          hasNextPage={pages.hasNextPage}
          isFetchingNextPage={pages.isFetchingNextPage}
          onNextPage={() => void pages.fetchNextPage()}
          projectId={projectId}
          canOpenVisit={user ? canViewVisits(user, projectId) : false}
        />
      )}
    </section>
  );
}

/** The feed of the photo report with the screen's filters. */
function PhotoReportFeed({
  projectId,
  query,
  timeZone,
}: {
  projectId: string;
  query: PhotoQuery;
  timeZone: string;
}) {
  const api = useApi();
  const user = useSyncExternalStore(
    (listener) => api.session.subscribe(listener),
    () => api.session.get()?.user,
  );
  return (
    <PhotoFeed
      // New filters — a new feed from its first page.
      key={JSON.stringify(query)}
      projectId={projectId}
      query={query}
      timeZone={timeZone}
      canOpenVisit={user ? canViewVisits(user, projectId) : false}
    />
  );
}

// --- States ------------------------------------------------------------------------------------

function NotConfigured({ projectId, missing }: { projectId: string; missing: ReportParam[] }) {
  const api = useApi();
  const user = useSyncExternalStore(
    (listener) => api.session.subscribe(listener),
    () => api.session.get()?.user,
  );
  const names = missing.map((p) => REPORT_PARAM_LABELS[p].toLowerCase()).join(", ");
  return (
    <div role="status" className="grid gap-2 rounded-md border p-4 text-sm">
      <p className="font-medium">{t().reports.notSetUpYet}</p>
      {user && canManageReportSettings(user, projectId) ? (
        <p>
          <Rich
            text={t().reports.chooseIn}
            values={{
              names,
              settings: (
                <Link
                  to="/projects/$projectId/settings"
                  params={{ projectId }}
                  className="underline"
                >
                  {t().reports.projectSettings}
                </Link>
              ),
            }}
          />
        </p>
      ) : (
        <p>{t().reports.adminHasTo(names)}</p>
      )}
    </div>
  );
}

/** What a refused run says on the screen. */
function refusalText(refusal: RunRefusal): string {
  switch (refusal.kind) {
    case "not_configured":
      return t().reports.notSetUpYet;
    case "too_heavy":
      return t().reports.tooHeavy;
    case "busy":
      return t().reports.busy;
    case "error":
      return t().reports.couldNotRun(refusal.message);
  }
}

/** Loading, a refused run (not set up, too heavy, busy) or an error of one view. */
function RunState({
  projectId,
  isPending,
  error,
  onRetry,
}: {
  projectId: string;
  isPending: boolean;
  error: Error | null;
  onRetry: () => void;
}) {
  if (isPending) return <p className="text-sm text-muted-foreground">{t().reports.running}</p>;
  if (!error) return null;
  const refusal = runRefusal(error);
  if (refusal.kind === "not_configured")
    return <NotConfigured projectId={projectId} missing={refusal.missing} />;
  const message = refusalText(refusal);
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
      <span>{message}</span>
      {refusal.kind === "busy" && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RefreshIcon className="size-4" />
          {t().reports.tryAgain}
        </Button>
      )}
    </div>
  );
}

function Truncated({ result }: { result: ReportResult | undefined }) {
  if (!result?.truncated) return null;
  return (
    <p className="text-xs text-muted-foreground">{t().reports.truncated(result.rows.length)}</p>
  );
}

// --- Views -------------------------------------------------------------------------------------

interface ViewProps {
  projectId: string;
  reportId: string;
  index: number;
  view: ReportDefinition;
  filters: RunFilters;
  /** The screen's filters, for links to the photo report. */
  search: ReportSearch;
  photosReportId: string | undefined;
  timeZone: string;
}

function ReportView(props: ViewProps) {
  const { view } = props;
  if (expandable(view)) return <PivotTreeView {...props} view={view} />;
  return <StoredView {...props} />;
}

/** A view run as stored, with the screen's filters: KPI, table, a one-level pivot, chart. */
function StoredView({
  projectId,
  reportId,
  index,
  view,
  filters,
  search,
  photosReportId,
  timeZone,
}: ViewProps) {
  const run = useReportRun(projectId, reportId, { view: index, ...filters });
  const result = run.data;
  const layout = useMemo(() => {
    if (!result || (view.view !== "table" && view.view !== "pivot")) return undefined;
    const rowDims =
      view.view === "pivot"
        ? view.rows.length
        : result.columns.filter((c) => c.kind === "dimension").length;
    return pivotLayout(result, rowDims);
  }, [result, view]);
  // Stable while the filters are the same, so the grid keeps its columns between renders.
  const searchKey = JSON.stringify(search);
  const photos = useMemo((): PhotoLink | undefined => {
    if (photosReportId === undefined || layout === undefined) return undefined;
    const screen = JSON.parse(searchKey) as ReportSearch;
    return {
      projectId,
      reportId: photosReportId,
      search: (line) => photoReportSearch(layout, line, screen),
    };
  }, [projectId, photosReportId, layout, searchKey]);
  return (
    <section aria-label={view.title} className="grid gap-2">
      {view.view !== "kpi" && <h2 className="text-xl font-semibold">{view.title}</h2>}
      <RunState
        projectId={projectId}
        isPending={run.isPending}
        error={run.error}
        onRetry={() => void run.refetch()}
      />
      {result && view.view === "kpi" && (
        <Kpi title={view.title} result={result} timeZone={timeZone} />
      )}
      {result && view.view === "chart" && (
        <ChartView result={result} kind={view.chart} timeZone={timeZone} title={view.title} />
      )}
      {result && layout && (
        <ResultGrid
          title={view.title}
          layout={layout}
          timeZone={timeZone}
          photos={photos}
          lines={layout.lines.map((line) => ({
            id: JSON.stringify(line.path),
            level: 0,
            line,
            label: "",
            labels: result.labels,
          }))}
        />
      )}
      <Truncated result={result} />
    </section>
  );
}

function Kpi({
  title,
  result,
  timeZone,
}: {
  title: string;
  result: ReportResult;
  timeZone: string;
}) {
  const column = result.columns[0];
  const value = result.rows[0]?.[0] ?? null;
  return (
    <div className="grid gap-1 rounded-md border p-4">
      <span className="text-sm text-muted-foreground">{title}</span>
      <output className="text-2xl font-semibold" aria-label={title}>
        {column ? metricText(column, value, timeZone) : "—"}
      </output>
    </div>
  );
}

function ChartView({
  result,
  kind,
  timeZone,
  title,
}: {
  result: ReportResult;
  kind: Extract<ReportDefinition, { view: "chart" }>["chart"];
  timeZone: string;
  title: string;
}) {
  const data = useMemo(() => chartData(result), [result]);
  if (data.categories.length === 0)
    return <EmptyState icon={ReportsIcon}>{t().reports.noData}</EmptyState>;
  return <ReportChart data={data} kind={kind} timeZone={timeZone} label={title} />;
}

const pathId = (path: readonly ReportValue[]) => JSON.stringify(path);

/**
 * A pivot of several row dimensions: the first level, then each opened group asks the server for
 * the next level inside it (RFC-5: expanding a group is a new query with one more level of rows).
 */
function PivotTreeView({
  projectId,
  view,
  filters,
  timeZone,
}: ViewProps & { view: Extract<ReportDefinition, { view: "pivot" }> }) {
  const [opened, setOpened] = useState<ReportValue[][]>([]);
  const groups: ReportValue[][] = [[], ...opened];
  const runs = useReportDefinitionRuns(
    projectId,
    groups.map((path) => ({ definition: levelDefinition(view, path.length, path), ...filters })),
  );
  const byPath = new Map(groups.map((path, i) => [pathId(path), runs[i]]));
  const top = runs[0];
  const last = view.rows.length - 1;
  const lines: GridLine[] = [];
  const add = (path: ReportValue[]) => {
    const run = byPath.get(pathId(path));
    const result = run?.data;
    if (!result) {
      lines.push({
        id: `${pathId(path)}:state`,
        level: path.length,
        label: run?.error ? refusalText(runRefusal(run.error)) : t().common.loading,
        placeholder: true,
        retry: run?.error ? () => void run.refetch() : undefined,
      });
      return;
    }
    const layout = pivotLayout(result, path.length + 1);
    const column = layout.dims[path.length];
    for (const line of layout.lines) {
      const own = line.path.slice(0, path.length + 1);
      const value = own[path.length] ?? null;
      // A date group does not open: the screen's period replaces every condition on the date
      // (ADR-0065 п. 6), and a week or a month is not one day (ADR-0070 п. 3).
      const canOpen = path.length < last && expandableValue(value) && column?.type !== "date";
      const isOpen = canOpen && opened.some((p) => pathId(p) === pathId(own));
      lines.push({
        id: pathId(own),
        level: path.length,
        line,
        label: column ? dimensionText(column, value, result.labels) : "",
        labels: result.labels,
        open: canOpen ? isOpen : undefined,
      });
      if (isOpen) add(own);
    }
    if (path.length > 0 && result.truncated)
      lines.push({
        id: `${pathId(path)}:truncated`,
        level: path.length,
        label: t().reports.groupTruncated(layout.lines.length),
        placeholder: true,
      });
  };
  if (top?.data) add([]);
  const toggle = useCallback((path: ReportValue[]) => {
    const id = pathId(path);
    // Closing a group closes the groups inside it too.
    setOpened((now) =>
      now.some((p) => pathId(p) === id)
        ? now.filter((p) => pathId(p.slice(0, path.length)) !== id)
        : [...now, path],
    );
  }, []);
  const layout = useMemo(() => (top?.data ? pivotLayout(top.data, 1) : undefined), [top?.data]);
  // «SKU › Chain › Region»: a level's label comes from the first query that has it.
  const levelLabels: string[] = [];
  runs.forEach((run, n) => {
    run.data?.columns
      .filter((c) => c.kind === "dimension")
      .slice(0, (groups[n]?.length ?? 0) + 1)
      .forEach((c, i) => {
        levelLabels[i] ??= c.label;
      });
  });
  const header = levelLabels.filter(Boolean).join(" › ");
  return (
    <section aria-label={view.title} className="grid gap-2">
      <h2 className="text-xl font-semibold">{view.title}</h2>
      <RunState
        projectId={projectId}
        isPending={top?.isPending ?? true}
        error={top?.error ?? null}
        onRetry={() => void top?.refetch()}
      />
      {layout && (
        <ResultGrid
          title={view.title}
          layout={layout}
          timeZone={timeZone}
          lines={lines}
          tree={{ header, onToggle: toggle }}
        />
      )}
      <Truncated result={top?.data} />
    </section>
  );
}

// --- The grid ----------------------------------------------------------------------------------

interface GridLine {
  id: string;
  /** Level of a tree line (0 — the first row dimension). */
  level: number;
  line?: PivotLine;
  /** The value of the line's own level in a tree. */
  label: string;
  labels?: Record<string, string>;
  /** A group of a tree that opens: `true` — open, `false` — closed. */
  open?: boolean | undefined;
  /** «Loading…», a refusal or «only the first rows» under an opened group. */
  placeholder?: boolean;
  /** Runs a refused level again. */
  retry?: (() => void) | undefined;
}

function GroupCell({
  data,
  onToggle,
}: ICellRendererParams<GridLine> & { onToggle: (path: ReportValue[]) => void }) {
  if (!data) return null;
  const pad = { paddingLeft: `${data.level * 1.25}rem` };
  if (data.open === undefined || !data.line)
    return (
      <span style={pad} className={data.placeholder ? "text-muted-foreground" : undefined}>
        <span className="inline-block w-6" />
        {data.label}
        {data.retry && (
          <button type="button" className="ml-2 underline" onClick={data.retry}>
            {t().reports.tryAgain}
          </button>
        )}
      </span>
    );
  const path = data.line.path.slice(0, data.level + 1);
  return (
    <span style={pad}>
      <button
        type="button"
        className="inline-block w-6 text-muted-foreground"
        aria-expanded={data.open}
        aria-label={data.open ? t().reports.collapse(data.label) : t().reports.expand(data.label)}
        onClick={() => onToggle(path)}
      >
        {data.open ? "▾" : "▸"}
      </button>
      {data.label}
    </span>
  );
}

interface PhotoLink {
  projectId: string;
  reportId: string;
  search: (line: PivotLine) => ReportSearch | undefined;
}

function PhotosCell({ data, value, link }: ICellRendererParams<GridLine> & { link: PhotoLink }) {
  const text = String(value ?? "");
  const search = data?.line ? link.search(data.line) : undefined;
  if (!search || text === "0" || text === "—") return text;
  return (
    <Link
      to="/projects/$projectId/reports/$reportId"
      params={{ projectId: link.projectId, reportId: link.reportId }}
      search={search}
      className="underline"
      aria-label={t().reports.photosLink(text)}
    >
      {text}
    </Link>
  );
}

/**
 * Rows of a table or a pivot in AG Grid: dimension columns (or one group column of a tree), metric
 * columns — under a header per value of the column dimension in a pivot. The server sorts.
 */
function ResultGrid({
  title,
  layout,
  timeZone,
  lines,
  tree,
  photos,
}: {
  title: string;
  layout: PivotLayout;
  timeZone: string;
  lines: GridLine[];
  tree?: { header: string; onToggle: (path: ReportValue[]) => void };
  /** The number of photos of a line opens the photo report filtered to it. */
  photos?: PhotoLink | undefined;
}) {
  const onToggle = tree?.onToggle;
  const header = tree?.header;
  const columns = useMemo(() => {
    const dims: ColDef<GridLine>[] = onToggle
      ? [
          {
            headerName: header ?? "",
            colId: "group",
            minWidth: 260,
            flex: 2,
            cellRenderer: GroupCell,
            cellRendererParams: { onToggle },
          },
        ]
      : layout.dims.map((column, i) => ({
          headerName: column.label,
          colId: `d${i}`,
          minWidth: 160,
          flex: 1,
          valueGetter: ({ data }) =>
            data?.line ? dimensionText(column, data.line.path[i] ?? null, data.labels ?? {}) : "",
        }));
    const metric = (
      m: PivotLayout["metrics"][number],
      n: number,
      group: string | null,
    ): ColDef<GridLine> => ({
      headerName: m.column.label,
      colId: `m${n}:${group ?? ""}`,
      minWidth: 110,
      flex: 1,
      type: "rightAligned",
      valueGetter: ({ data }) =>
        data?.line
          ? metricText(m.column, data.line.cells[cellKey(group, n)] ?? null, timeZone)
          : "",
      ...(photos && m.column.field === "sys.photos"
        ? { cellRenderer: PhotosCell, cellRendererParams: { link: photos } }
        : {}),
    });
    const metrics: (ColDef<GridLine> | ColGroupDef<GridLine>)[] = layout.across
      ? layout.groups.map((g) => ({
          headerName: g.label,
          groupId: `g:${g.value ?? ""}`,
          children: layout.metrics.map((m, n) => metric(m, n, g.value)),
        }))
      : layout.metrics.map((m, n) => metric(m, n, null));
    return [...dims, ...metrics];
  }, [layout, timeZone, header, onToggle, photos]);
  if (lines.length === 0) return <EmptyState icon={ReportsIcon}>{t().reports.noData}</EmptyState>;
  return (
    <section aria-label={t().reports.rowsOf(title)}>
      <AgGridReact<GridLine>
        theme={gridTheme}
        localeText={gridLocaleText()}
        rowData={lines}
        columnDefs={columns}
        defaultColDef={DEFAULT_COL_DEF}
        getRowId={({ data }) => data.id}
        domLayout="autoHeight"
        suppressCellFocus
        // As the visits list: every row and column in the DOM (jsdom has no layout); a level of a
        // report has at most its `limit` rows.
        suppressColumnVirtualisation
        suppressRowVirtualisation
      />
    </section>
  );
}
