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
import { ClearFiltersIcon, ExcelIcon, NoMatchIcon, OrdersIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { type Downloader, ExportButton } from "@/features/exports";
import { type OrderSummary, orderFilter, useOrders } from "@/features/orders/queries";
import { useProjects, useVisitAuthors } from "@/features/queries";
import { t, useT } from "@/i18n";
import { isObserver, staffNamesHidden } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { EMPTY_ORDER_QUERY, moneyText, type OrderQuery, transferText } from "@/lib/orders";
import { localDateTime } from "@/lib/visit-format";
import { gridLocaleText, gridTheme } from "@/theme/ag-grid";
import { LoadState, PageTitle } from "./app-layout";

// Only what this grid uses: rows held in the browser, page by page from the API (Community).
ModuleRegistry.registerModules([ClientSideRowModelModule]);

function NumberCell({
  data,
  projectId,
}: ICellRendererParams<OrderSummary> & { projectId: string }) {
  if (!data) return null;
  return (
    <Link
      to="/projects/$projectId/orders/$orderId"
      params={{ projectId, orderId: data.id }}
      className="underline"
      aria-label={t().orders.openOrder(data.number)}
    >
      {data.number}
    </Link>
  );
}

/** A value the admin should look at: prices changed, a failed transfer. */
const WARNING = "text-warning";

/** Columns of the list; the server orders the rows (newest accepted first), the grid does not. */
export function orderColumns(projectId: string, timezone: string): ColDef<OrderSummary>[] {
  const o = t().orders;
  return [
    {
      headerName: o.number,
      colId: "number",
      width: 90,
      cellRenderer: NumberCell,
      cellRendererParams: { projectId },
    },
    {
      headerName: o.accepted,
      colId: "accepted",
      width: 170,
      valueGetter: ({ data }) => (data ? localDateTime(data.accepted_at, timezone) : ""),
    },
    { headerName: o.deliveryDate, field: "delivery_date", width: 120 },
    {
      headerName: o.outlet,
      colId: "outlet",
      flex: 2,
      minWidth: 200,
      valueGetter: ({ data }) =>
        data ? [data.outlet.external_code, data.outlet.name].filter(Boolean).join(" · ") : "",
    },
    {
      headerName: o.employee,
      colId: "author",
      flex: 1,
      minWidth: 150,
      valueGetter: ({ data }) => data?.author.name,
    },
    { headerName: o.lines, field: "line_count", width: 90 },
    {
      headerName: o.sum,
      colId: "sum",
      width: 190,
      valueGetter: ({ data }) =>
        data
          ? `${moneyText(data.total_sum, data.currency)}${data.prices_changed ? ` · ${o.pricesChanged}` : ""}`
          : "",
      cellClass: ({ data }) => (data?.prices_changed ? WARNING : undefined),
    },
    {
      headerName: o.transfer,
      colId: "transfer",
      width: 140,
      valueGetter: ({ data }) => (data ? transferText(data.transfer) : ""),
      cellClass: ({ data }) => (data?.transfer.status === "failed" ? WARNING : undefined),
    },
  ];
}

const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";

/**
 * «Orders» of a project (task O.10, RFC-7 «Админка», O-11): Platform admin and the Project admin —
 * every order, a supervisor — those of their subtree (the API narrows them), the client observer —
 * every order, read only. Filters by the day of acceptance in the project's zone, the outlet, the
 * employee and the transfer; «Excel» exports the same filters in the background (ADR-0076).
 */
export function OrdersPage({ download }: { download?: Downloader } = {}) {
  const { projectId } = useParams({ from: "/app/projects/$projectId/orders" });
  const project = useProjects([projectId])[0]?.data;
  const user = useApi().session.get()?.user;
  const hidden = staffNamesHidden(user, project);
  const [filter, setFilter] = useState<OrderQuery>(EMPTY_ORDER_QUERY);
  const orders = useOrders(projectId, filter);
  // An observer waits for the project: it says whether names are hidden.
  const observer = user !== undefined && isObserver(user, projectId);
  const authors = useVisitAuthors(projectId, !observer || (project !== undefined && !hidden));
  const rows = useMemo(() => orders.data?.pages.flatMap((p) => p.orders) ?? [], [orders.data]);
  const timezone = project?.timezone ?? "UTC";
  const columns = useMemo(() => orderColumns(projectId, timezone), [projectId, timezone]);
  const filtered = Object.values(filter).some((v) => v !== "");
  const texts = useT();
  const o = texts.orders;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageTitle>{o.title(project?.name)}</PageTitle>
        <ExportButton
          projectId={projectId}
          label={o.excel}
          icon={ExcelIcon}
          request={() => ({ kind: "orders", ...orderFilter(filter) })}
          {...(download ? { download } : {})}
        />
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="orders-from">{o.from}</Label>
          <Input
            id="orders-from"
            type="date"
            className="w-40"
            value={filter.from}
            max={filter.to || undefined}
            onChange={(e) => setFilter({ ...filter, from: e.target.value })}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="orders-to">{o.to}</Label>
          <Input
            id="orders-to"
            type="date"
            className="w-40"
            value={filter.to}
            min={filter.from || undefined}
            onChange={(e) => setFilter({ ...filter, to: e.target.value })}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="orders-outlet">{o.outletSearch}</Label>
          <Input
            id="orders-outlet"
            className="w-56"
            placeholder={o.outletPlaceholder}
            value={filter.outlet}
            onChange={(e) => setFilter({ ...filter, outlet: e.target.value })}
          />
        </div>
        {!hidden && (
          <div className="grid gap-1">
            <Label htmlFor="orders-author">{o.employee}</Label>
            <select
              id="orders-author"
              className={SELECT}
              value={filter.userId}
              onChange={(e) => setFilter({ ...filter, userId: e.target.value })}
            >
              <option value="">{o.allEmployees}</option>
              {authors.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid gap-1">
          <Label htmlFor="orders-transfer">{o.transfer}</Label>
          <select
            id="orders-transfer"
            className={SELECT}
            value={filter.transfer}
            onChange={(e) =>
              setFilter({ ...filter, transfer: e.target.value as OrderQuery["transfer"] })
            }
          >
            <option value="">{o.allTransfers}</option>
            {(["pending", "sent", "failed", "none"] as const).map((s) => (
              <option key={s} value={s}>
                {o.transferStatus[s]}
              </option>
            ))}
          </select>
        </div>
        {filtered && (
          <Button variant="outline" size="sm" onClick={() => setFilter(EMPTY_ORDER_QUERY)}>
            <ClearFiltersIcon className="size-4" />
            {o.clearFilters}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{o.projectTimes(timezone)}</p>

      <LoadState isPending={orders.isPending} error={orders.error} />
      {orders.data && rows.length === 0 && (
        <EmptyState icon={filtered ? NoMatchIcon : OrdersIcon}>
          {filtered ? o.noMatch : o.none}
        </EmptyState>
      )}
      {rows.length > 0 && (
        <section aria-label={o.table} className="grid gap-3">
          <AgGridReact<OrderSummary>
            theme={gridTheme}
            localeText={gridLocaleText()}
            rowData={rows}
            columnDefs={columns}
            defaultColDef={{ sortable: false, suppressMovable: true }}
            getRowId={({ data }) => data.id}
            domLayout="autoHeight"
            suppressCellFocus
            // As the visits: every row in the DOM (autoHeight renders them anyway; jsdom has no
            // layout), «Load more» adds 50 rows per click.
            suppressColumnVirtualisation
            suppressRowVirtualisation
          />
          <div className="flex items-center gap-3 text-sm">
            <span>{o.count(rows.length, orders.hasNextPage)}</span>
            {orders.hasNextPage && (
              <Button
                size="sm"
                variant="outline"
                disabled={orders.isFetchingNextPage}
                onClick={() => void orders.fetchNextPage()}
              >
                {orders.isFetchingNextPage ? texts.common.loading : o.loadMore}
              </Button>
            )}
          </div>
        </section>
      )}
    </>
  );
}
