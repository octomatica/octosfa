import { Link, useParams } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { NoMatchIcon, RejectedIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useProjects, useVisitAuthors, useVisitRejections } from "@/features/queries";
import { useT } from "@/i18n";
import { detailsText, outletText, reasonText } from "@/lib/rejections";
import { localDateTime } from "@/lib/visit-format";
import { LoadState, PageTitle } from "./app-layout";

const SELECT = "h-9 rounded-md border bg-transparent px-2 text-sm";

/**
 * Refused visit uploads of a project (task 4.5, RFC-1 «Ошибки», ADR-0040 п. 9): what the server
 * did not accept and why, newest first. Platform admin and Project admin see the whole project, a
 * supervisor — their team (the API narrows the rows and the employee filter).
 */
export function RejectionsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/rejections" });
  const project = useProjects([projectId])[0]?.data;
  const [userId, setUserId] = useState("");
  const rejections = useVisitRejections(projectId, userId);
  const authors = useVisitAuthors(projectId);
  const rows = useMemo(
    () => rejections.data?.pages.flatMap((p) => p.rejections) ?? [],
    [rejections.data],
  );
  // Reception is a server time: shown in the project's zone (an outlet may be unknown).
  const timeZone = project?.timezone ?? "UTC";
  const m = useT().rejections;
  const loadingText = useT().common.loading;

  return (
    <>
      <PageTitle>{m.title(project?.name)}</PageTitle>
      <p className="text-sm text-muted-foreground">{m.intro}</p>

      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="rejections-author">{m.employee}</Label>
          <select
            id="rejections-author"
            className={SELECT}
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
          >
            <option value="">{m.allEmployees}</option>
            {authors.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{m.timeZone}</p>

      <LoadState isPending={rejections.isPending} error={rejections.error} />
      {rejections.data && rows.length === 0 && (
        <EmptyState icon={userId ? NoMatchIcon : RejectedIcon}>
          {userId ? m.noneOfEmployee : m.none}
        </EmptyState>
      )}
      {rows.length > 0 && (
        <section aria-label={m.table} className="grid gap-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{m.columns.received}</TableHead>
                <TableHead>{m.columns.employee}</TableHead>
                <TableHead>{m.columns.outlet}</TableHead>
                <TableHead>{m.columns.reason}</TableHead>
                <TableHead>{m.columns.details}</TableHead>
                <TableHead>{m.columns.visit}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap">
                    {localDateTime(r.received_at, timeZone)}
                  </TableCell>
                  <TableCell>{r.author.name}</TableCell>
                  <TableCell>{outletText(r)}</TableCell>
                  <TableCell>{reasonText(r.code)}</TableCell>
                  <TableCell className="max-w-md whitespace-normal break-words text-xs">
                    {detailsText(r)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {r.visit_accepted ? (
                      <Link
                        to="/projects/$projectId/visits/$visitId"
                        params={{ projectId, visitId: r.visit_id }}
                        className="underline"
                      >
                        {r.revision !== null && r.revision > 1
                          ? m.correction(r.revision)
                          : m.openVisit}
                      </Link>
                    ) : (
                      m.notAccepted
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center gap-3 text-sm">
            <span>{m.count(rows.length, rejections.hasNextPage)}</span>
            {rejections.hasNextPage && (
              <Button
                size="sm"
                variant="outline"
                disabled={rejections.isFetchingNextPage}
                onClick={() => void rejections.fetchNextPage()}
              >
                {rejections.isFetchingNextPage ? loadingText : m.loadMore}
              </Button>
            )}
          </div>
        </section>
      )}
    </>
  );
}
