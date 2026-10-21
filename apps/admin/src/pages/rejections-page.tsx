import { Link, useParams } from "@tanstack/react-router";
import { useMemo, useState } from "react";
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

  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        ← Projects
      </Link>
      <PageTitle>Rejected uploads{project ? `: ${project.name}` : ""}</PageTitle>
      <p className="text-sm text-muted-foreground">
        Visit uploads the server refused, newest first, with the reason.
      </p>

      <div className="flex flex-wrap items-end gap-4">
        <div className="grid gap-1">
          <Label htmlFor="rejections-author">Employee</Label>
          <select
            id="rejections-author"
            className={SELECT}
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
          >
            <option value="">All employees</option>
            {authors.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Times are in the project's time zone.</p>

      <LoadState isPending={rejections.isPending} error={rejections.error} />
      {rejections.data && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {userId ? "No rejected uploads of this employee." : "No rejected uploads."}
        </p>
      )}
      {rows.length > 0 && (
        <section aria-label="Rejected uploads" className="grid gap-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Received</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Outlet</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Details</TableHead>
                <TableHead>Visit</TableHead>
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
                          ? `Correction ${r.revision} · open visit`
                          : "Open visit"}
                      </Link>
                    ) : (
                      "Not accepted"
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center gap-3 text-sm">
            <span>
              {rows.length} rejected upload{rows.length === 1 ? "" : "s"}
              {rejections.hasNextPage ? " shown" : ""}
            </span>
            {rejections.hasNextPage && (
              <Button
                size="sm"
                variant="outline"
                disabled={rejections.isFetchingNextPage}
                onClick={() => void rejections.fetchNextPage()}
              >
                {rejections.isFetchingNextPage ? "Loading…" : "Load more"}
              </Button>
            )}
          </div>
        </section>
      )}
    </>
  );
}
