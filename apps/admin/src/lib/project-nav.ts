// The side menu of a project (issue 322, RFC-4 «Навигация админки»): its sections in groups, each
// shown to the roles that open it. The API still checks every call; the menu only hides what it
// refuses.
import { t } from "@/i18n";
import {
  canManagePlan,
  canManageUsers,
  canViewReports,
  canViewTeamWork,
  canViewVisits,
} from "./access";
import type { SessionUser } from "./session";

export type ProjectSectionPath =
  | "/projects/$projectId"
  | "/projects/$projectId/reports"
  | "/projects/$projectId/visits"
  | "/projects/$projectId/tasks"
  | "/projects/$projectId/rejections"
  | "/projects/$projectId/plan"
  | "/projects/$projectId/outlets"
  | "/projects/$projectId/products"
  | "/projects/$projectId/product-lists"
  | "/projects/$projectId/template"
  | "/projects/$projectId/users"
  | "/projects/$projectId/settings";

export interface ProjectSection {
  to: ProjectSectionPath;
  label: string;
  /** Other screens of the section that are not under its path (the builder under the template). */
  also?: readonly string[];
}

export interface ProjectSectionGroup {
  label: string;
  sections: ProjectSection[];
}

const when = (shown: boolean, section: ProjectSection) => (shown ? [section] : []);

/** Groups of the menu with the sections the user opens in the project; empty groups are left out. */
export function projectSections(user: SessionUser, projectId: string): ProjectSectionGroup[] {
  const m = t().projectNav;
  const reports = canViewReports(user, projectId);
  const team = canViewTeamWork(user, projectId);
  const manage = canManagePlan(user, projectId);
  const groups: ProjectSectionGroup[] = [
    {
      label: m.groups.overview,
      sections: [
        ...when(reports, { to: "/projects/$projectId", label: m.home }),
        ...when(reports, { to: "/projects/$projectId/reports", label: m.reports }),
      ],
    },
    {
      label: m.groups.field,
      sections: [
        ...when(canViewVisits(user, projectId), {
          to: "/projects/$projectId/visits",
          label: m.visits,
        }),
        ...when(team, { to: "/projects/$projectId/tasks", label: m.tasks }),
        ...when(team, { to: "/projects/$projectId/rejections", label: m.rejected }),
      ],
    },
    {
      label: m.groups.setup,
      sections: [
        ...when(manage, { to: "/projects/$projectId/plan", label: m.visitPlan }),
        ...when(manage, { to: "/projects/$projectId/outlets", label: m.outlets }),
        ...when(manage, { to: "/projects/$projectId/products", label: m.products }),
        ...when(manage, { to: "/projects/$projectId/product-lists", label: m.productLists }),
        ...when(team, {
          to: "/projects/$projectId/template",
          label: m.visitTemplate,
          also: ["/projects/$projectId/builder"],
        }),
        ...when(canManageUsers(user, projectId), {
          to: "/projects/$projectId/users",
          label: m.users,
        }),
        ...when(manage, { to: "/projects/$projectId/settings", label: m.settings }),
      ],
    },
  ];
  return groups.filter((g) => g.sections.length > 0);
}

/**
 * The section that `route` (the full path of the open route, `/projects/$projectId/visits/$visitId`)
 * belongs to: its own path, a screen under it, or one of its `also`. The home page is only itself.
 */
export function isSectionActive(section: ProjectSection, route: string): boolean {
  if (route === section.to) return true;
  if (section.to === "/projects/$projectId") return false;
  return (
    route.startsWith(`${section.to}/`) ||
    (section.also ?? []).some((p) => route === p || route.startsWith(`${p}/`))
  );
}
