// Routes of the admin and their guards by role (code-based TanStack Router). Each guard asks
// `redirectFor` (lib/access.ts) whether the route is the user's; the API still checks every call.

import * as Sentry from "@sentry/react";
import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  lazyRouteComponent,
  Outlet,
  type RouterHistory,
  redirect,
} from "@tanstack/react-router";
import { useT } from "./i18n";
import { type Area, listPath, redirectFor } from "./lib/access";
import type { Api } from "./lib/api";
import { isDay } from "./lib/day-map";
import { isOrderSection, type OrderSection } from "./lib/orders";
import { parseReportSearch } from "./lib/reports";
import { AccessLogPage } from "./pages/access-log-page";
import { AppLayout } from "./pages/app-layout";
import { ChatsPage } from "./pages/chats-page";
import { LoginPage } from "./pages/login-page";
import { MyProjectsPage } from "./pages/my-projects-page";
import { NewOutletPage } from "./pages/new-outlet-page";
import { NewTaskPage } from "./pages/new-task-page";
import { OrderDirectoriesPage } from "./pages/order-directories-page";
import { OutletPage } from "./pages/outlet-page";
import { OutletsPage } from "./pages/outlets-page";
import { ProductListsPage } from "./pages/product-lists-page";
import { ProductsPage } from "./pages/products-page";
import { ProjectSettingsPage } from "./pages/project-settings-page";
import { TaskPage } from "./pages/task-page";
import { TasksPage } from "./pages/tasks-page";
import { TenantProjectsPage } from "./pages/tenant-projects-page";
import { TenantsPage } from "./pages/tenants-page";
import { UserPage } from "./pages/user-page";
import { UsersPage } from "./pages/users-page";
import { VisitPlanPage } from "./pages/visit-plan-page";
import { VisitTemplatePage } from "./pages/visit-template-page";

export interface RouterContext {
  api: Api;
  queryClient: QueryClient;
}

/** `beforeLoad` of a route of `area`: sends the user elsewhere if the route is not theirs. */
const guard =
  (area: Area) =>
  ({ context }: { context: RouterContext }) => {
    const to = redirectFor(area, context.api.session.get()?.user);
    if (to) throw redirect({ to: to as "/", replace: true });
  };

function NotFound() {
  const t = useT().notFound;
  return (
    <main className="grid gap-2 p-6">
      <h1 className="text-2xl font-semibold">{t.title}</h1>
      <Link to="/" className="text-sm underline">
        {t.home}
      </Link>
    </main>
  );
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFound,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  beforeLoad: guard("guest"),
  component: LoginPage,
});

/** Layout of the signed-in screens. */
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: guard("signed_in"),
  component: AppLayout,
});

/** What OctoSFA can do (issue 398, ADR-0125): loaded on demand, the admin does not carry it. */
const ShowcasePage = lazyRouteComponent(() => import("./pages/showcase-page"), "ShowcasePage");

/** `/`: the showcase for a guest; the signed in go on to their list of projects, as before. */
const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: ({ context }) => {
    const user = context.api.session.get()?.user;
    if (user) throw redirect({ to: listPath(user) as "/", replace: true });
  },
  component: ShowcasePage,
});

/** The same showcase for everyone, signed in or not: «What OctoSFA can do» of the user menu. */
const showcaseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/features",
  component: ShowcasePage,
});

const tenantsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/tenants",
  beforeLoad: guard("platform_admin"),
  component: TenantsPage,
});

/** Journal of Platform admin access to client data (task 7.3, slice 7 В5): Platform admin only. */
const accessLogRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/access-log",
  beforeLoad: guard("platform_admin"),
  component: AccessLogPage,
});

/**
 * Releases of the mobile app (task 7.7, ADR-0069 п. 12–15): Platform admin, Project admin and the
 * observer read, Platform admin adds and edits. Loaded on demand with the Markdown of the notes.
 */
const appVersionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/app-versions",
  beforeLoad: guard("app_versions"),
  component: lazyRouteComponent(() => import("./pages/app-versions-page"), "AppVersionsPage"),
});

const tenantProjectsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/tenants/$tenantId",
  beforeLoad: guard("platform_admin"),
  component: TenantProjectsPage,
});

const projectsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects",
  component: MyProjectsPage,
});

/**
 * The home page of a project (task 5.10, ADR-0073): who sees its reports; the API checks access.
 * Loaded on demand with ECharts.
 */
const projectHomeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId",
  component: lazyRouteComponent(() => import("./pages/project-home-page"), "ProjectHomePage"),
});

/** Outlets of a project: Platform admin and the Project admin (the API refuses everyone else). */
const outletsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/outlets",
  component: OutletsPage,
});

/** A new outlet by hand (task 3.5): as the outlets. */
const newOutletRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/outlets/new",
  component: NewOutletPage,
});

/** The card of an outlet with its assortment (task 2.5), its edit and deactivation (3.5). */
const outletRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/outlets/$outletId",
  component: OutletPage,
});

/** SKU and SKU lists of a project (task 2.5): Platform admin and the Project admin, as outlets. */
const productsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/products",
  component: ProductsPage,
});

const productListsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/product-lists",
  component: ProductListsPage,
});

/** Directories of field orders (task O.9): Platform admin and the Project admin, as SKU. */
const orderDirectoriesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/order-directories",
  validateSearch: (search: Record<string, unknown>): { section?: OrderSection } =>
    isOrderSection(search.section) ? { section: search.section } : {},
  component: OrderDirectoriesPage,
});

/** Settings of a project for devices (task 2.6): Platform admin and the Project admin. */
const projectSettingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/settings",
  component: ProjectSettingsPage,
});

/** Visit plan of a project (task 3.2): Platform admin and the Project admin, as outlets. */
const visitPlanRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/plan",
  component: VisitPlanPage,
});

/** Users of a project (task 4.4): Platform admin and the Project admin (the API refuses others). */
const usersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/users",
  component: UsersPage,
});

/** The card of a user with their devices (task 4.4). */
const userRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/users/$userId",
  component: UserPage,
});

/**
 * Tasks of a project (task 4.9): Platform admin and the Project admin — every task, a supervisor —
 * those they set and those of their team; the API checks access.
 */
const tasksRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/tasks",
  component: TasksPage,
});

/** New tasks; `?outlet=` — the outlet whose card the admin came from. */
const newTaskRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/tasks/new",
  validateSearch: (search: Record<string, unknown>): { outlet?: string } =>
    typeof search.outlet === "string" ? { outlet: search.outlet } : {},
  component: NewTaskPage,
});

const taskRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/tasks/$taskId",
  component: TaskPage,
});

/**
 * Chats of a project (task M.8, ADR-0100 п. 9): the Project admin and a supervisor while the
 * messenger is on; the API checks access. `?chat=` — the open chat, `?card=task:<id>` — a card from
 * «Send to chat» waiting for the next message.
 */
const chatsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/chats",
  validateSearch: (search: Record<string, unknown>): { chat?: string; card?: string } => ({
    ...(typeof search.chat === "string" ? { chat: search.chat } : {}),
    ...(typeof search.card === "string" ? { card: search.card } : {}),
  }),
  component: ChatsPage,
});

/** Visit template of a project (task 1.4): anyone who sees the project; the API checks access. */
const visitTemplateRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/template",
  component: VisitTemplatePage,
});

/**
 * Visit builder (task 2.9): Platform admin and the Project admin. Loaded on demand with dnd-kit;
 * the screen is wide (RFC-4: from 1280 px).
 */
const visitBuilderRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/builder",
  staticData: { wide: true },
  component: lazyRouteComponent(() => import("./pages/visit-builder-page"), "VisitBuilderPage"),
});

/**
 * Visits of a project (task 1.11): Platform admin and Project admin, a supervisor — of their
 * subtree (task 4.5); the API checks access.
 * Loaded on demand: AG Grid would more than double the bundle of every other screen.
 */
const visitsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/visits",
  component: lazyRouteComponent(() => import("./pages/visits-page"), "VisitsPage"),
});

/** Refused uploads of a project (task 4.5): who sees the visits; the API checks access. */
const visitRejectionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/rejections",
  component: lazyRouteComponent(() => import("./pages/rejections-page"), "RejectionsPage"),
});

/**
 * Orders of a project (task O.10, RFC-7 «Админка», ADR-0136): Platform admin and the Project admin,
 * a supervisor — of their subtree, the client observer — read only; the API checks access. Loaded
 * on demand (AG Grid).
 */
const ordersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/orders",
  component: lazyRouteComponent(() => import("./pages/orders-page"), "OrdersPage"),
});

/** The card of an order (task O.10): who sees the orders; the API checks access. */
const orderRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/orders/$orderId",
  component: lazyRouteComponent(() => import("./pages/order-page"), "OrderPage"),
});

const visitRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/visits/$visitId",
  component: lazyRouteComponent(() => import("./pages/visit-page"), "VisitPage"),
});

/**
 * «Day map» (task L.6, ADR-0124 п. 12): the Project admin and a supervisor while the location log is
 * on; the API checks access. `?user=` and `?date=` — the staff member and the day of the project.
 * Loaded on demand with Leaflet.
 */
const dayMapRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/day-map",
  validateSearch: (search: Record<string, unknown>): { user?: string; date?: string } => ({
    ...(typeof search.user === "string" ? { user: search.user } : {}),
    ...(isDay(search.date) ? { date: search.date } : {}),
  }),
  component: lazyRouteComponent(() => import("./pages/day-map-page"), "DayMapPage"),
});

/**
 * Reports of a project (task 5.7): Platform admin, Project admin, a supervisor — of their team; the
 * API checks access. Loaded on demand with AG Grid and ECharts.
 */
const reportsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/reports",
  component: lazyRouteComponent(() => import("./pages/reports-page"), "ReportsPage"),
});

/** One report; its filters are in the URL (RFC-5 «Сохранение и доступ»). */
const reportRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/reports/$reportId",
  validateSearch: parseReportSearch,
  component: lazyRouteComponent(() => import("./pages/report-page"), "ReportPage"),
});

/**
 * Help and FAQ (task 7.11): everyone signed in, the articles of their roles; `?article=` — the open
 * one. Loaded on demand with react-markdown.
 */
const helpRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/help",
  validateSearch: (search: Record<string, unknown>): { article?: string } =>
    typeof search.article === "string" ? { article: search.article } : {},
  component: lazyRouteComponent(() => import("./pages/help-page"), "HelpPage"),
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  indexRoute,
  showcaseRoute,
  appRoute.addChildren([
    tenantsRoute,
    accessLogRoute,
    appVersionsRoute,
    tenantProjectsRoute,
    projectsRoute,
    projectHomeRoute,
    outletsRoute,
    newOutletRoute,
    outletRoute,
    productsRoute,
    productListsRoute,
    orderDirectoriesRoute,
    projectSettingsRoute,
    visitPlanRoute,
    usersRoute,
    userRoute,
    tasksRoute,
    newTaskRoute,
    taskRoute,
    chatsRoute,
    visitTemplateRoute,
    visitBuilderRoute,
    visitsRoute,
    visitRoute,
    visitRejectionsRoute,
    ordersRoute,
    orderRoute,
    dayMapRoute,
    reportsRoute,
    reportRoute,
    helpRoute,
  ]),
]);

export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  return createRouter({
    routeTree,
    context,
    // A screen that fails to render shows the router's error screen; the error goes to Sentry
    // (a no-op while reporting is off).
    defaultOnCatch: (error) => {
      Sentry.captureException(error);
    },
    ...(history ? { history } : {}),
  });
}

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    /** The screen uses the whole width of the window (the visit builder). */
    wide?: boolean;
  }
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
