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
 * roles in each. A project the user configures (`manage`) also links to its outlets, SKU, SKU
 * lists and settings, one whose visits the user sees (`visits`) — to its visits, one whose team's
 * work the user sees (`team`, not the observer) — to its visit template, tasks and refused uploads,
 * one whose plan the user keeps (`plan`) — to its visit plan, one whose users the user manages
 * (`users`) — to its users, one whose reports the user sees (`reports`) — to its reports, and its
 * name to its home page (task 5.10).
 */
export function ProjectsTable({
  rows,
}: {
  rows: {
    project: Project;
    roles?: Role[];
    manage?: boolean;
    visits?: boolean;
    /** The visit template, tasks (4.9) and refused uploads (4.5); unset — as `visits`. */
    team?: boolean;
    plan?: boolean;
    users?: boolean;
    reports?: boolean;
  }[];
}) {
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
        {rows.map(({ project, roles, manage, visits, team = visits, plan, users, reports }) => (
          <TableRow key={project.id}>
            <TableCell className="font-medium">
              {reports ? (
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: project.id }}
                  aria-label={`Home of ${project.name}`}
                  className="underline"
                >
                  {project.name}
                </Link>
              ) : (
                project.name
              )}
            </TableCell>
            {withRoles && <TableCell>{roles?.map((r) => ROLE_LABELS[r]).join(", ")}</TableCell>}
            <TableCell>{project.status}</TableCell>
            <TableCell>{project.timezone}</TableCell>
            <TableCell className="space-x-3">
              {reports && (
                <Link
                  to="/projects/$projectId/reports"
                  params={{ projectId: project.id }}
                  aria-label={`Reports of ${project.name}`}
                  className="underline"
                >
                  Reports
                </Link>
              )}
              {(team ?? true) && (
                <Link
                  to="/projects/$projectId/template"
                  params={{ projectId: project.id }}
                  className="underline"
                  aria-label={`Visit template of ${project.name}`}
                >
                  Visit template
                </Link>
              )}
              {manage && (
                <Link
                  to="/projects/$projectId/outlets"
                  params={{ projectId: project.id }}
                  aria-label={`Outlets of ${project.name}`}
                  className="underline"
                >
                  Outlets
                </Link>
              )}
              {manage && (
                <Link
                  to="/projects/$projectId/products"
                  params={{ projectId: project.id }}
                  aria-label={`Products of ${project.name}`}
                  className="underline"
                >
                  Products
                </Link>
              )}
              {manage && (
                <Link
                  to="/projects/$projectId/product-lists"
                  params={{ projectId: project.id }}
                  aria-label={`Product lists of ${project.name}`}
                  className="underline"
                >
                  Product lists
                </Link>
              )}
              {manage && (
                <Link
                  to="/projects/$projectId/settings"
                  params={{ projectId: project.id }}
                  aria-label={`Settings of ${project.name}`}
                  className="underline"
                >
                  Settings
                </Link>
              )}
              {plan && (
                <Link
                  to="/projects/$projectId/plan"
                  params={{ projectId: project.id }}
                  aria-label={`Visit plan of ${project.name}`}
                  className="underline"
                >
                  Visit plan
                </Link>
              )}
              {users && (
                <Link
                  to="/projects/$projectId/users"
                  params={{ projectId: project.id }}
                  aria-label={`Users of ${project.name}`}
                  className="underline"
                >
                  Users
                </Link>
              )}
              {visits && (
                <Link
                  to="/projects/$projectId/visits"
                  params={{ projectId: project.id }}
                  aria-label={`Visits of ${project.name}`}
                  className="underline"
                >
                  Visits
                </Link>
              )}
              {team && (
                <Link
                  to="/projects/$projectId/tasks"
                  params={{ projectId: project.id }}
                  aria-label={`Tasks of ${project.name}`}
                  className="underline"
                >
                  Tasks
                </Link>
              )}
              {team && (
                <Link
                  to="/projects/$projectId/rejections"
                  params={{ projectId: project.id }}
                  aria-label={`Rejected uploads of ${project.name}`}
                  className="underline"
                >
                  Rejected uploads
                </Link>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
