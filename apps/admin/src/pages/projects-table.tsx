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
import { useT } from "@/i18n";
import { ROLE_LABELS, type Role } from "@/lib/access";

export type Project = components["schemas"]["Project"];

/**
 * Projects with their status and time zone; with `roles` — the user's roles in each. The name opens
 * the project, whose side menu leads to the sections of the user's role (issue 322).
 */
export function ProjectsTable({ rows }: { rows: { project: Project; roles?: Role[] }[] }) {
  const t = useT();
  const p = t.projects;
  const withRoles = rows.some((r) => r.roles);
  return (
    <Table aria-label={p.title}>
      <TableHeader>
        <TableRow>
          <TableHead>{p.name}</TableHead>
          {withRoles && <TableHead>{p.yourRole}</TableHead>}
          <TableHead>{p.status}</TableHead>
          <TableHead>{p.timeZone}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ project, roles }) => (
          <TableRow key={project.id}>
            <TableCell className="font-medium">
              <Link
                to="/projects/$projectId"
                params={{ projectId: project.id }}
                className="underline"
              >
                {project.name}
              </Link>
            </TableCell>
            {withRoles && <TableCell>{roles?.map((r) => ROLE_LABELS[r]).join(", ")}</TableCell>}
            <TableCell>{t.projectStatus[project.status]}</TableCell>
            <TableCell>{project.timezone}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
