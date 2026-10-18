import type { components } from "@sfa/api-client";
import { Link, useParams } from "@tanstack/react-router";
import {
  ClientSideRowModelModule,
  type ColDef,
  type ICellRendererParams,
  ModuleRegistry,
  themeQuartz,
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useProjects, useVisitAuthors, useVisits, type VisitQuery } from "@/features/queries";
import { localTime, location, NO_COORDINATES } from "@/lib/visit-format";
import { LoadState, PageTitle } from "./app-layout";

type VisitSummary = components["schemas"]["VisitSummary"];

// Only what this grid uses: rows held in the browser, page by page from the API (Community).
ModuleRegistry.registerModules([ClientSideRowModelModule]);

const STATUS_LABELS: Record<VisitSummary["status"], string> = {
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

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
      aria-label={`Open visit at ${data.outlet.external_code} on ${data.local_date}`}
    >
      {data.outlet.external_code} · {data.outlet.name}
    </Link>
  );
}

/** Columns of the list; the server orders the rows (newest first), so the grid does not sort. */
export function visitColumns(projectId: string): ColDef<VisitSummary>[] {
  return [
    { headerName: "Date", field: "local_date", width: 120 },
    {
      headerName: "Start",
      colId: "start",
      width: 90,
      valueGetter: ({ data }) => (data ? localTime(data.started_at, data.outlet.timezone) : ""),
    },
    {
      headerName: "End",
      colId: "end",
      width: 90,
      valueGetter: ({ data }) =>
        data?.finished_at ? localTime(data.finished_at, data.outlet.timezone) : "",
    },
    {
      headerName: "Outlet",
      colId: "outlet",
      flex: 2,
      minWidth: 220,
      cellRenderer: OutletCell,
      cellRendererParams: { projectId },
    },
    {
      headerName: "Employee",
      colId: "author",
      flex: 1,
      minWidth: 160,
      valueGetter: ({ data }) => data?.author.name,
    },
    {
      headerName: "Coordinates",
      colId: "coordinates",
      width: 150,
      valueGetter: ({ data }) => (data?.start ? location(data.start) : NO_COORDINATES),
    },
    {
      headerName: "Status",
      colId: "status",
      width: 120,
      valueGetter: ({ data }) => (data ? STATUS_LABELS[data.status] : ""),
    },
  ];
}

const EMPTY: VisitQuery = { from: "", to: "", userId: "" };

/**
 * Platform admin, Project admin: visits of a project, filtered by the outlet's local date
 * (ADR-0003) and the employee, page by page (task 1.11, S1-A1).
 */
export function VisitsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/visits" });
  const project = useProjects([projectId])[0]?.data;
  const [filter, setFilter] = useState<VisitQuery>(EMPTY);
  const visits = useVisits(projectId, filter);
  const authors = useVisitAuthors(projectId);
  const rows = useMemo(() => visits.data?.pages.flatMap((p) => p.visits) ?? [], [visits.data]);
  const columns = useMemo(() => visitColumns(projectId), [projectId]);
  const filtered = filter.from !== "" || filter.to !== "" || filter.userId !== "";

  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        ← Projects
      </Link>
      <PageTitle>Visits{project ? `: ${project.name}` : ""}</PageTitle>

      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="visits-from">From</Label>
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
          <Label htmlFor="visits-to">To</Label>
          <Input
            id="visits-to"
            type="date"
            className="w-40"
            value={filter.to}
            min={filter.from || undefined}
            onChange={(e) => setFilter({ ...filter, to: e.target.value })}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="visits-author">Employee</Label>
          <select
            id="visits-author"
            className="h-9 rounded-md border bg-transparent px-2 text-sm"
            value={filter.userId}
            onChange={(e) => setFilter({ ...filter, userId: e.target.value })}
          >
            <option value="">All employees</option>
            {authors.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        {filtered && (
          <Button variant="outline" size="sm" onClick={() => setFilter(EMPTY)}>
            Clear filters
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Dates and times are local to each outlet.</p>

      <LoadState isPending={visits.isPending} error={visits.error} />
      {visits.data && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {filtered ? "No visits match." : "No visits yet."}
        </p>
      )}
      {rows.length > 0 && (
        <section aria-label="Visits" className="grid gap-3">
          <AgGridReact<VisitSummary>
            theme={themeQuartz}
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
            <span>
              {rows.length} visit{rows.length === 1 ? "" : "s"}
              {visits.hasNextPage ? " shown" : ""}
            </span>
            {visits.hasNextPage && (
              <Button
                size="sm"
                variant="outline"
                disabled={visits.isFetchingNextPage}
                onClick={() => void visits.fetchNextPage()}
              >
                {visits.isFetchingNextPage ? "Loading…" : "Load more"}
              </Button>
            )}
          </div>
        </section>
      )}
    </>
  );
}
