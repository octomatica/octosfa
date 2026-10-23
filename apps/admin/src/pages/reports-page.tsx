import { Link, useParams } from "@tanstack/react-router";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useProjects, useReports } from "@/features/queries";
import { useT } from "@/i18n";
import { REPORT_PARAM_LABELS } from "@/lib/reports";
import { LoadState, PageTitle } from "./app-layout";

/**
 * Platform admin, Project admin, supervisor: the reports of a project — the 7 standard ones in
 * their order (task 5.7, RFC-5 «Стандартные отчёты», ADR-0066). A report without its question
 * says which one to choose in the settings.
 */
export function ReportsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/reports" });
  const project = useProjects([projectId])[0]?.data;
  const reports = useReports(projectId);
  const m = useT().reports;
  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        {m.back}
      </Link>
      <PageTitle>{m.title(project?.name)}</PageTitle>
      <LoadState isPending={reports.isPending} error={reports.error} />
      {reports.data && (
        <Table aria-label={m.table}>
          <TableHeader>
            <TableRow>
              <TableHead>{m.report}</TableHead>
              <TableHead>{m.visibleToClient}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reports.data.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link
                    to="/projects/$projectId/reports/$reportId"
                    params={{ projectId, reportId: r.id }}
                    className="font-medium underline"
                  >
                    {r.title}
                  </Link>
                  {r.missing_params.length > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      {m.notSetUp(
                        r.missing_params
                          .map((p) => REPORT_PARAM_LABELS[p].toLowerCase())
                          .join(", "),
                      )}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {r.visible_to_client ? m.yes : m.no}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
