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
 * Projects with their status, time zone and links to their sections; with `roles` — the user's
 * roles in each.
 */
export function ProjectsTable({ rows }: { rows: { project: Project; roles?: Role[] }[] }) {
  const withRoles = rows.some((r) => r.roles);
  return (
    <Table aria-label="Projects">
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          {withRoles && <TableHead>Your role</TableHead>}
          <TableHead>Status</TableHead>
          <TableHead>Time zone</TableHead>
          <TableHead>Sections</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ project, roles }) => (
          <TableRow key={project.id}>
            <TableCell className="font-medium">{project.name}</TableCell>
            {withRoles && <TableCell>{roles?.map((r) => ROLE_LABELS[r]).join(", ")}</TableCell>}
            <TableCell>{project.status}</TableCell>
            <TableCell>{project.timezone}</TableCell>
            <TableCell>
              <Link
                to="/projects/$projectId/template"
                params={{ projectId: project.id }}
                className="underline"
                aria-label={`Visit template of ${project.name}`}
              >
                Visit template
              </Link>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
