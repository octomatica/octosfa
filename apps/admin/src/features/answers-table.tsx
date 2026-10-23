// The table of «Answers» (task 7.13, ADR-0087): a row per answer, the value as in the visit card,
// photos as a link to the visit; the next 500 rows load when the table is scrolled to its end.
import { Link } from "@tanstack/react-router";
import {
  type BodyScrollEvent,
  ClientSideRowModelModule,
  type ColDef,
  type ICellRendererParams,
  ModuleRegistry,
  themeQuartz,
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { answersColumnIndex, answerValueText } from "@/lib/answers";
import {
  dimensionText,
  type ReportColumn,
  type ReportResult,
  type ReportValue,
} from "@/lib/reports";
import { gridLocaleText } from "@/theme/ag-grid";

ModuleRegistry.registerModules([ClientSideRowModelModule]);

/** Rows before the end of the loaded ones at which the next page is asked for. */
const PREFETCH_ROWS = 50;
const DEFAULT_COL_DEF = { sortable: false, suppressMovable: true };

interface Line {
  id: string;
  row: ReportValue[];
}

interface Links {
  projectId: string;
  /** The user opens visit cards (the observer and admins do; ADR-0074 п. 1). */
  canOpenVisit: boolean;
}

function ValueCell({
  data,
  value,
  links,
  visitAt,
  typeAt,
}: ICellRendererParams<Line, string> & { links: Links; visitAt: number; typeAt: number }) {
  const visitId = data?.row[visitAt];
  if (data?.row[typeAt] !== "photo" || typeof visitId !== "string" || !links.canOpenVisit) {
    return value ?? "";
  }
  return (
    <Link
      to="/projects/$projectId/visits/$visitId"
      params={{ projectId: links.projectId, visitId }}
      className="underline"
      aria-label={t().reports.openVisitOf(value ?? "")}
    >
      {value}
    </Link>
  );
}

export function AnswersTable({
  title,
  pages,
  hasNextPage,
  isFetchingNextPage,
  onNextPage,
  projectId,
  canOpenVisit,
}: {
  title: string;
  pages: ReportResult[];
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onNextPage: () => void;
  projectId: string;
  canOpenVisit: boolean;
}) {
  const first = pages[0];
  const labels = useMemo(() => Object.assign({}, ...pages.map((p) => p.labels)), [pages]);
  const lines = useMemo(
    () => pages.flatMap((p, n) => p.rows.map((row, i): Line => ({ id: `${n}:${i}`, row }))),
    [pages],
  );
  const columns = useMemo(() => {
    if (!first) return [];
    const at = answersColumnIndex(first);
    const links = { projectId, canOpenVisit };
    return first.columns.flatMap((column: ReportColumn, i): ColDef<Line>[] => {
      if (column.hidden) return [];
      if (i === at.value) {
        return [
          {
            headerName: column.label,
            colId: `c${i}`,
            minWidth: 180,
            flex: 2,
            valueGetter: ({ data }) =>
              data ? answerValueText(data.row[i] ?? null, data.row[at.type] ?? null, column) : "",
            cellRenderer: ValueCell,
            cellRendererParams: { links, visitAt: at.visit, typeAt: at.type },
          },
        ];
      }
      return [
        {
          headerName: column.label,
          colId: `c${i}`,
          minWidth: i === at.question ? 200 : 120,
          flex: i === at.question ? 2 : 1,
          valueGetter: ({ data }) => {
            const v = data?.row[i] ?? null;
            // A question outside a per-SKU block has no SKU: a dash, not «Not set».
            if (i === at.product && v === null) return "—";
            return data ? dimensionText(column, v, labels) : "";
          },
        },
      ];
    });
  }, [first, labels, projectId, canOpenVisit]);
  const onBodyScroll = useCallback(
    (event: BodyScrollEvent<Line>) => {
      if (!hasNextPage || isFetchingNextPage) return;
      if (event.api.getLastDisplayedRowIndex() >= lines.length - PREFETCH_ROWS) onNextPage();
    },
    [hasNextPage, isFetchingNextPage, lines.length, onNextPage],
  );
  if (!first) return null;
  if (lines.length === 0)
    return <p className="text-sm text-muted-foreground">{t().reports.noAnswers}</p>;
  return (
    <div className="grid gap-2">
      <section className="h-[600px] w-full" aria-label={t().reports.tableOf(title)}>
        <AgGridReact<Line>
          theme={themeQuartz}
          localeText={gridLocaleText()}
          rowData={lines}
          columnDefs={columns}
          defaultColDef={DEFAULT_COL_DEF}
          getRowId={({ data }) => data.id}
          onBodyScroll={onBodyScroll}
          suppressCellFocus
        />
      </section>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span>
          {lines.length} {lines.length === 1 ? "row" : "rows"}
          {hasNextPage ? ", more below" : ""}
        </span>
        {hasNextPage && (
          <Button size="sm" variant="outline" disabled={isFetchingNextPage} onClick={onNextPage}>
            {isFetchingNextPage ? t().common.loading : t().reports.loadMore}
          </Button>
        )}
      </div>
    </div>
  );
}
