// The side menu of a project (issue 322, RFC-4 «Навигация админки»): its sections in groups, each
// shown to the roles that open it. The API still checks every call; the menu only hides what it
// refuses.
import type { ComponentType } from "react";
import {
  ChatsIcon,
  DayMapIcon,
  HomeIcon,
  OrderDirectoriesIcon,
  OrdersIcon,
  OutletsIcon,
  PlanIcon,
  ProductListsIcon,
  ProductsIcon,
  RejectedIcon,
  ReportsIcon,
  SettingsIcon,
  TasksIcon,
  TemplateIcon,
  UsersIcon,
  VisitsIcon,
} from "@/components/icons";
import { t } from "@/i18n";
import {
  canManagePlan,
  canManageUsers,
  canUseChats,
  canViewReports,
  canViewTeamWork,
  canViewVisits,
} from "./access";
import type { SessionUser } from "./session";

export type ProjectSectionPath =
  | "/projects/$projectId"
  | "/projects/$projectId/reports"
  | "/projects/$projectId/visits"
  | "/projects/$projectId/orders"
  | "/projects/$projectId/tasks"
  | "/projects/$projectId/chats"
  | "/projects/$projectId/rejections"
  | "/projects/$projectId/day-map"
  | "/projects/$projectId/plan"
  | "/projects/$projectId/outlets"
  | "/projects/$projectId/products"
  | "/projects/$projectId/product-lists"
  | "/projects/$projectId/order-directories"
  | "/projects/$projectId/template"
  | "/projects/$projectId/users"
  | "/projects/$projectId/settings";

export interface ProjectSection {
  to: ProjectSectionPath;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** Other screens of the section that are not under its path (the builder under the template). */
  also?: readonly string[];
  /** A counter next to the label: unread messages of «Chats». */
  badge?: number;
}

export interface ProjectSectionGroup {
  label: string;
  sections: ProjectSection[];
}

const when = (shown: boolean, section: ProjectSection) => (shown ? [section] : []);

/**
 * Groups of the menu with the sections the user opens in the project; empty groups are left out.
 * `chats` — the messenger answered for the user (it is on and their role takes part), with the
 * unread count; none — no «Chats». `dayMap` — the location log of the project is on and the user's
 * role sees it (`canViewDayMap`). `orders` — orders of the project are on and the user's role opens
 * them (`showsOrdersItem`, ADR-0136 п. 7).
 */
export function projectSections(
  user: SessionUser,
  projectId: string,
  chats?: { unread: number },
  dayMap = false,
  orders = false,
): ProjectSectionGroup[] {
  const m = t().projectNav;
  const reports = canViewReports(user, projectId);
  const team = canViewTeamWork(user, projectId);
  const manage = canManagePlan(user, projectId);
  const groups: ProjectSectionGroup[] = [
    {
      label: m.groups.overview,
      sections: [
        ...when(reports, { to: "/projects/$projectId", label: m.home, icon: HomeIcon }),
        ...when(reports, {
          to: "/projects/$projectId/reports",
          label: m.reports,
          icon: ReportsIcon,
        }),
      ],
    },
    {
      label: m.groups.field,
      sections: [
        ...when(canViewVisits(user, projectId), {
          to: "/projects/$projectId/visits",
          label: m.visits,
          icon: VisitsIcon,
        }),
        ...when(orders, {
          to: "/projects/$projectId/orders",
          label: m.orders,
          icon: OrdersIcon,
        }),
        ...when(team, { to: "/projects/$projectId/tasks", label: m.tasks, icon: TasksIcon }),
        ...when(chats !== undefined && canUseChats(user, projectId), {
          to: "/projects/$projectId/chats",
          label: m.chats,
          icon: ChatsIcon,
          badge: chats?.unread ?? 0,
        }),
        ...when(team, {
          to: "/projects/$projectId/rejections",
          label: m.rejected,
          icon: RejectedIcon,
        }),
        ...when(dayMap, {
          to: "/projects/$projectId/day-map",
          label: m.dayMap,
          icon: DayMapIcon,
        }),
      ],
    },
    {
      label: m.groups.setup,
      sections: [
        ...when(manage, { to: "/projects/$projectId/plan", label: m.visitPlan, icon: PlanIcon }),
        ...when(manage, {
          to: "/projects/$projectId/outlets",
          label: m.outlets,
          icon: OutletsIcon,
        }),
        ...when(manage, {
          to: "/projects/$projectId/products",
          label: m.products,
          icon: ProductsIcon,
        }),
        ...when(manage, {
          to: "/projects/$projectId/product-lists",
          label: m.productLists,
          icon: ProductListsIcon,
        }),
        ...when(manage, {
          to: "/projects/$projectId/order-directories",
          label: m.orderDirectories,
          icon: OrderDirectoriesIcon,
        }),
        ...when(team, {
          to: "/projects/$projectId/template",
          label: m.visitTemplate,
          icon: TemplateIcon,
          also: ["/projects/$projectId/builder"],
        }),
        ...when(canManageUsers(user, projectId), {
          to: "/projects/$projectId/users",
          label: m.users,
          icon: UsersIcon,
        }),
        ...when(manage, {
          to: "/projects/$projectId/settings",
          label: m.settings,
          icon: SettingsIcon,
        }),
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
