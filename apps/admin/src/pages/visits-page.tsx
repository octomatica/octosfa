import type { components } from "@sfa/api-client";
import { Link, useParams } from "@tanstack/react-router";
import {
  ClientSideRowModelModule,
  type ColDef,
  type ICellRendererParams,
  ModuleRegistry,
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { ClearFiltersIcon, NoMatchIcon, VisitsIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useProjects, useVisitAuthors, useVisits, type VisitQuery } from "@/features/queries";
import { t, useT } from "@/i18n";
import { isObserver, staffNamesHidden } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import {
  durationWithFlag,
  geofenceText,
  localTime,
  location,
  noCoordinates,
  statusText,
} from "@/lib/visit-format";
import { gridLocaleText, gridTheme } from "@/theme/ag-grid";
import { LoadState, PageTitle } from "./app-layout";

type VisitSummary = components["schemas"]["VisitSummary"];

// Only what this grid uses: rows held in the browser, page by page from the API (Community).
ModuleRegistry.registerModules([ClientSideRowModelModule]);

function OutletCell({
  data,
  projectId,
}: ICellRendererParams<VisitSummary> & { projectId: string }) {
  if (!data) return null;
  return (
    <Link
      to="/projects/$projectId/visits/$visitId"
      params={{ projectId, visitId: data.id }}
      className="underline"
      aria-label={t().visits.openAt(data.outlet.external_code, data.local_date)}
    >
      {data.outlet.external_code} · {data.outlet.name}
    </Link>
  );
}

/** Columns of the list; the server orders the rows (newest first), so the grid does not sort. */
export function visitColumns(projectId: string): ColDef<VisitSummary>[] {
  const v = t().visits;
  return [
    { headerName: v.date, field: "local_date", width: 120 },
    {
      headerName: v.start,
      colId: "start",
      width: 90,
      valueGetter: ({ data }) => (data ? localTime(data.started_at, data.outlet.timezone) : ""),
    },
    {
      headerName: v.end,
      colId: "end",
      width: 90,
      valueGetter: ({ data }) =>
        data?.finished_at ? localTime(data.finished_at, data.outlet.timezone) : "",
    },
    {
      headerName: v.outlet,
      colId: "outlet",
      flex: 2,
      minWidth: 220,
      cellRenderer: OutletCell,
      cellRendererParams: { projectId },
    },
    {
      headerName: v.employee,
      colId: "author",
      flex: 1,
      minWidth: 160,
      valueGetter: ({ data }) => data?.author.name,
    },
    {
      headerName: v.plan,
      colId: "plan",
      width: 100,
      valueGetter: ({ data }) => (data ? (data.planned ? v.planned : v.unplanned) : ""),
    },
    {
      headerName: v.duration,
      colId: "duration",
      width: 150,
      valueGetter: ({ data }) => (data ? durationWithFlag(data) : ""),
      cellClass: ({ data }) => (data?.duration_flag ? WARNING : undefined),
    },
    {
      headerName: v.geofence,
      colId: "geofence",
      width: 100,
      valueGetter: ({ data }) => (data ? geofenceText(data.outside_geofence) : ""),
      cellClass: ({ data }) => (data?.outside_geofence ? WARNING : undefined),
    },
    {
      headerName: v.coordinates,
      colId: "coordinates",
      width: 150,
      valueGetter: ({ data }) => (data?.start ? location(data.start) : noCoordinates()),
    },
    {
      headerName: v.status,
      colId: "status",
      width: 170,
      valueGetter: ({ data }) => (data ? statusText(data) : ""),
    },
  ];
}

/** A value the admin should look at: a duration flag, a start outside the geofence. */
const WARNING = "text-warning";

const EMPTY: VisitQuery = { from: "", to: "", userId: "", status: "", plan: "" };

const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";

/**
 * Platform admin, Project admin, supervisor, observer: visits of a project, filtered by the outlet's
 * local date (ADR-0003), the employee, status and plan, page by page (tasks 1.11, 3.6, S1-A1,
 * S3-3…S3-5). Names hidden from the observer — no employee filter (S5-9).
 */
export function VisitsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/visits" });
  const project = useProjects([projectId])[0]?.data;
  const user = useApi().session.get()?.user;
  const hidden = staffNamesHidden(user, project);
  const [filter, setFilter] = useState<VisitQuery>(EMPTY);
  const visits = useVisits(projectId, filter);
  // An observer waits for the project: it says whether names are hidden.
  const observer = user !== undefined && isObserver(user, projectId);
  const authors = useVisitAuthors(projectId, !observer || (project !== undefined && !hidden));
  const rows = useMemo(() => visits.data?.pages.flatMap((p) => p.visits) ?? [], [visits.data]);
  const columns = useMemo(() => visitColumns(projectId), [projectId]);
  const filtered = Object.values(filter).some((v) => v !== "");
  const texts = useT();
  const v = texts.visits;

  return (
    <>
      <PageTitle>{v.title(project?.name)}</PageTitle>

      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="visits-from">{v.from}</Label>
          <Input
            id="visits-from"
            type="date"
            className="w-40"
            value={filter.from}
            max={filter.to || undefined}
            onChange={(e) => setFilter({ ...filter, from: e.target.value })}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="visits-to">{v.to}</Label>
          <Input
            id="visits-to"
            type="date"
            className="w-40"
            value={filter.to}
            min={filter.from || undefined}
            onChange={(e) => setFilter({ ...filter, to: e.target.value })}
          />
        </div>
        {!hidden && (
          <div className="grid gap-1">
            <Label htmlFor="visits-author">{v.employee}</Label>
            <select
              id="visits-author"
              className={SELECT}
              value={filter.userId}
              onChange={(e) => setFilter({ ...filter, userId: e.target.value })}
            >
              <option value="">{v.allEmployees}</option>
              {authors.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid gap-1">
          <Label htmlFor="visits-status">{v.status}</Label>
          <select
            id="visits-status"
            className={SELECT}
            value={filter.status}
            onChange={(e) =>
              setFilter({ ...filter, status: e.target.value as VisitQuery["status"] })
            }
          >
            <option value="">{v.allStatuses}</option>
            <option value="completed">{v.completed}</option>
            <option value="cancelled">{v.cancelled}</option>
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="visits-plan">{v.plan}</Label>
          <select
            id="visits-plan"
            className={SELECT}
            value={filter.plan}
            onChange={(e) => setFilter({ ...filter, plan: e.target.value as VisitQuery["plan"] })}
          >
            <option value="">{v.plannedAndNot}</option>
            <option value="planned">{v.planned}</option>
            <option value="unplanned">{v.unplanned}</option>
          </select>
        </div>
        {filtered && (
          <Button variant="outline" size="sm" onClick={() => setFilter(EMPTY)}>
            <ClearFiltersIcon className="size-4" />
            {v.clearFilters}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{v.localTimes}</p>

      <LoadState isPending={visits.isPending} error={visits.error} />
      {visits.data && rows.length === 0 && (
        <EmptyState icon={filtered ? NoMatchIcon : VisitsIcon}>
          {filtered ? v.noMatch : v.none}
        </EmptyState>
      )}
      {rows.length > 0 && (
        <section aria-label={v.table} className="grid gap-3">
          <AgGridReact<VisitSummary>
            theme={gridTheme}
            localeText={gridLocaleText()}
            rowData={rows}
            columnDefs={columns}
            defaultColDef={{ sortable: false, suppressMovable: true }}
            getRowId={({ data }) => data.id}
            domLayout="autoHeight"
            suppressCellFocus
            // Every row and column is in the DOM, on purpose: `autoHeight` renders all rows anyway
            // (the grid grows with the page instead of scrolling inside itself), and jsdom has no
            // layout, so a virtualised grid would render no rows in unit tests. «Load more» adds
            // 50 rows per click; a fixed-height virtualised grid is the way out if lists grow
            // into thousands (reporting, slice 5).
            suppressColumnVirtualisation
            suppressRowVirtualisation
          />
          <div className="flex items-center gap-3 text-sm">
            <span>{v.count(rows.length, visits.hasNextPage)}</span>
            {visits.hasNextPage && (
              <Button
                size="sm"
                variant="outline"
                disabled={visits.isFetchingNextPage}
                onClick={() => void visits.fetchNextPage()}
              >
                {visits.isFetchingNextPage ? texts.common.loading : v.loadMore}
              </Button>
            )}
          </div>
        </section>
      )}
    </>
  );
}
