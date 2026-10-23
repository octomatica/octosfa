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
          <TableHead>{p.sections}</TableHead>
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
                  aria-label={p.homeOf(project.name)}
                  className="underline"
                >
                  {project.name}
                </Link>
              ) : (
                project.name
              )}
            </TableCell>
            {withRoles && <TableCell>{roles?.map((r) => ROLE_LABELS[r]).join(", ")}</TableCell>}
            <TableCell>{t.projectStatus[project.status]}</TableCell>
            <TableCell>{project.timezone}</TableCell>
            <TableCell className="space-x-3">
              {reports && (
                <Link
                  to="/projects/$projectId/reports"
                  params={{ projectId: project.id }}
                  aria-label={p.reportsOf(project.name)}
                  className="underline"
                >
                  {p.reports}
                </Link>
              )}
              {(team ?? true) && (
                <Link
                  to="/projects/$projectId/template"
                  params={{ projectId: project.id }}
                  className="underline"
                  aria-label={p.visitTemplateOf(project.name)}
                >
                  {p.visitTemplate}
                </Link>
              )}
              {manage && (
                <Link
                  to="/projects/$projectId/outlets"
                  params={{ projectId: project.id }}
                  aria-label={p.outletsOf(project.name)}
                  className="underline"
                >
                  {p.outlets}
                </Link>
              )}
              {manage && (
                <Link
                  to="/projects/$projectId/products"
                  params={{ projectId: project.id }}
                  aria-label={p.productsOf(project.name)}
                  className="underline"
                >
                  {p.products}
                </Link>
              )}
              {manage && (
                <Link
                  to="/projects/$projectId/product-lists"
                  params={{ projectId: project.id }}
                  aria-label={p.productListsOf(project.name)}
                  className="underline"
                >
                  {p.productLists}
                </Link>
              )}
              {manage && (
                <Link
                  to="/projects/$projectId/settings"
                  params={{ projectId: project.id }}
                  aria-label={p.settingsOf(project.name)}
                  className="underline"
                >
                  {p.settings}
                </Link>
              )}
              {plan && (
                <Link
                  to="/projects/$projectId/plan"
                  params={{ projectId: project.id }}
                  aria-label={p.visitPlanOf(project.name)}
                  className="underline"
                >
                  {p.visitPlan}
                </Link>
              )}
              {users && (
                <Link
                  to="/projects/$projectId/users"
                  params={{ projectId: project.id }}
                  aria-label={p.usersOf(project.name)}
                  className="underline"
                >
                  {p.users}
                </Link>
              )}
              {visits && (
                <Link
                  to="/projects/$projectId/visits"
                  params={{ projectId: project.id }}
                  aria-label={p.visitsOf(project.name)}
                  className="underline"
                >
                  {p.visits}
                </Link>
              )}
              {team && (
                <Link
                  to="/projects/$projectId/tasks"
                  params={{ projectId: project.id }}
                  aria-label={p.tasksOf(project.name)}
                  className="underline"
                >
                  {p.tasks}
                </Link>
              )}
              {team && (
                <Link
                  to="/projects/$projectId/rejections"
                  params={{ projectId: project.id }}
                  aria-label={p.rejectedOf(project.name)}
                  className="underline"
                >
                  {p.rejected}
                </Link>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
