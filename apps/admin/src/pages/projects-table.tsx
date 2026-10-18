import type { components } from "@sfa/api-client";
import { Link } from "@tanstack/react-router";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ROLE_LABELS, type Role } from "@/lib/access";

export type Project = components["schemas"]["Project"];

/**
 * Projects with their status and time zone; with `roles` — the user's roles in each. A project the
 * user configures (`manage`) links to its outlets.
 */
export function ProjectsTable({
  rows,
}: {
  rows: { project: Project; roles?: Role[]; manage?: boolean }[];
}) {
  const withRoles = rows.some((r) => r.roles);
  const withManage = rows.some((r) => r.manage);
  return (
    <Table aria-label="Projects">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          {withRoles && <TableHead>Your role</TableHead>}
          <TableHead>Status</TableHead>
          <TableHead>Time zone</TableHead>
          {withManage && <TableHead />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ project, roles, manage }) => (
          <TableRow key={project.id}>
            <TableCell className="font-medium">{project.name}</TableCell>
            {withRoles && <TableCell>{roles?.map((r) => ROLE_LABELS[r]).join(", ")}</TableCell>}
            <TableCell>{project.status}</TableCell>
            <TableCell>{project.timezone}</TableCell>
            {withManage && (
              <TableCell>
                {manage && (
                  <Link
                    to="/projects/$projectId/outlets"
                    params={{ projectId: project.id }}
                    aria-label={`Outlets of ${project.name}`}
                    className="text-sm underline"
                  >
                    Outlets
                  </Link>
                )}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
