import type { components } from "@sfa/api-client";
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

/** Projects with their status and time zone; with `roles` — the user's roles in each. */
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
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ project, roles }) => (
          <TableRow key={project.id}>
            <TableCell className="font-medium">{project.name}</TableCell>
            {withRoles && <TableCell>{roles?.map((r) => ROLE_LABELS[r]).join(", ")}</TableCell>}
            <TableCell>{project.status}</TableCell>
            <TableCell>{project.timezone}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
