import { useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { AccessLogIcon, DownloadIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAccessLog, useAccessLogAdmins, useAccessLogCsv, useTenants } from "@/features/queries";
import { useT } from "@/i18n";
import { intlLocale } from "@/i18n/format";
import {
  accessLogQuery,
  actorText,
  csvFileName,
  NO_FILTERS,
  operationText,
  periodIsValid,
  projectText,
  tenantText,
} from "@/lib/access-log";
import { LoadState, PageTitle } from "./app-layout";

const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";

const timeText = (iso: string) =>
  new Intl.DateTimeFormat(intlLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));

/** Saves a downloaded file in the browser. */
function saveFile(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/**
 * Platform admin: who of us opened or changed data of which client and when (task 7.3, slice 7
 * В5, ADR-0085). Filters by admin, client and period; «Export CSV» is the statement for a client.
 * Clients do not see this page in the MVP.
 */
export function AccessLogPage() {
  const [filters, setFilters] = useState(NO_FILTERS);
  const valid = periodIsValid(filters);
  const query = useMemo(() => accessLogQuery(filters), [filters]);
  const log = useAccessLog(query);
  const admins = useAccessLogAdmins();
  const tenants = useTenants();
  const csv = useAccessLogCsv();
  const rows = useMemo(() => log.data?.pages.flatMap((p) => p.items) ?? [], [log.data]);
  const set = (change: Partial<typeof filters>) => setFilters((f) => ({ ...f, ...change }));
  const texts = useT();
  const m = texts.accessLog;

  const exportCsv = async () => {
    const blob = await csv.mutateAsync(query);
    const tenant = tenants.data?.find((x) => x.id === filters.tenantId)?.name;
    saveFile(csvFileName(filters, tenant), blob);
  };

  return (
    <>
      <PageTitle>{m.title}</PageTitle>
      <p className="text-sm text-muted-foreground">{m.intro}</p>

      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="access-log-admin">{m.admin}</Label>
          <select
            id="access-log-admin"
            className={SELECT}
            value={filters.userId}
            onChange={(e) => set({ userId: e.target.value })}
          >
            <option value="">{m.allAdmins}</option>
            {admins.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.email})
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="access-log-client">{m.client}</Label>
          <select
            id="access-log-client"
            className={SELECT}
            value={filters.tenantId}
            onChange={(e) => set({ tenantId: e.target.value })}
          >
            <option value="">{m.allClients}</option>
            {tenants.data?.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1">
          <Label htmlFor="access-log-from">{m.from}</Label>
          <Input
            id="access-log-from"
            type="date"
            value={filters.from}
            onChange={(e) => set({ from: e.target.value })}
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor="access-log-to">{m.to}</Label>
          <Input
            id="access-log-to"
            type="date"
            value={filters.to}
            onChange={(e) => set({ to: e.target.value })}
          />
        </div>
        <Button
          variant="outline"
          disabled={!valid || csv.isPending}
          onClick={() => void exportCsv().catch(() => undefined)}
        >
          <DownloadIcon className="size-4" />
          {csv.isPending ? m.preparing : m.exportCsv}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{m.timeZone}</p>
      {csv.error && (
        <p role="alert" className="text-sm text-destructive">
          {m.couldNotExport(csv.error.message)}
        </p>
      )}
      {!valid && (
        <p role="alert" className="text-sm text-destructive">
          {m.badPeriod}
        </p>
      )}

      {valid && <LoadState isPending={log.isPending} error={log.error} />}
      {valid && log.data && rows.length === 0 && (
        <EmptyState icon={AccessLogIcon}>{m.none}</EmptyState>
      )}
      {valid && rows.length > 0 && (
        <section aria-label={m.title} className="grid gap-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{m.columns.time}</TableHead>
                <TableHead>{m.columns.admin}</TableHead>
                <TableHead>{m.columns.client}</TableHead>
                <TableHead>{m.columns.project}</TableHead>
                <TableHead>{m.columns.operation}</TableHead>
                <TableHead>{m.columns.status}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap">{timeText(e.at)}</TableCell>
                  <TableCell>{actorText(e)}</TableCell>
                  <TableCell>{tenantText(e)}</TableCell>
                  <TableCell>{projectText(e)}</TableCell>
                  <TableCell className="font-mono text-xs">{operationText(e)}</TableCell>
                  <TableCell>{e.status ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center gap-3 text-sm">
            <span>{m.count(rows.length, log.hasNextPage)}</span>
            {log.hasNextPage && (
              <Button
                size="sm"
                variant="outline"
                disabled={log.isFetchingNextPage}
                onClick={() => void log.fetchNextPage()}
              >
                {log.isFetchingNextPage ? texts.common.loading : m.loadMore}
              </Button>
            )}
          </div>
        </section>
      )}
    </>
  );
}
