// Server state of the admin screens (TanStack Query). Every call goes through @sfa/api-client.
import type { components } from "@sfa/api-client";
import type { ReportDefinition } from "@sfa/config";
import {
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { chatKeys } from "@/features/chats/queries";
import type { AccessLogQuery } from "@/lib/access-log";
import { useApi } from "@/lib/api-context";
import { unwrap } from "@/lib/errors";
import { PHOTO_PAGE_SIZE, type PhotoQuery } from "@/lib/photo-report";

export const queryKeys = {
  tenants: ["tenants"] as const,
  tenantProjects: (tenantId: string) => ["tenants", tenantId, "projects"] as const,
  project: (projectId: string) => ["projects", projectId] as const,
  configVersions: (projectId: string) => ["projects", projectId, "config-versions"] as const,
  configDraft: (projectId: string) => ["projects", projectId, "config-draft"] as const,
  settings: (projectId: string) => ["projects", projectId, "settings"] as const,
  cancelReasons: (projectId: string) => ["projects", projectId, "cancel-reasons"] as const,
  photoRetention: (projectId: string) => ["projects", projectId, "photo-retention"] as const,
  messengerSettings: (projectId: string) => ["projects", projectId, "messenger-settings"] as const,
  locationSettings: (projectId: string) => ["projects", projectId, "location-settings"] as const,
  locationDay: (projectId: string, userId: string, date: string) =>
    ["projects", projectId, "location-points", userId, date] as const,
};

export function useTenants() {
  const { client } = useApi();
  return useQuery({
    queryKey: queryKeys.tenants,
    queryFn: async () => unwrap(await client.GET("/api/admin/v1/tenants")),
  });
}

export function useCreateTenant() {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      unwrap(await client.POST("/api/admin/v1/tenants", { body: { name } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.tenants }),
  });
}

/** Projects of a client; `enabled: false` — not asked (the project menu of a non-Platform admin). */
export function useTenantProjects(tenantId: string, enabled = true) {
  const { client } = useApi();
  return useQuery({
    enabled: enabled && tenantId !== "",
    queryKey: queryKeys.tenantProjects(tenantId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/tenants/{tenantId}/projects", {
          params: { path: { tenantId } },
        }),
      ),
  });
}

export function useCreateProject(tenantId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { name: string; timezone: string }) =>
      unwrap(
        await client.POST("/api/admin/v1/tenants/{tenantId}/projects", {
          params: { path: { tenantId } },
          body,
        }),
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.tenantProjects(tenantId) }),
  });
}

/** The projects of the given ids, each by `GET /projects/{id}` (own projects of a member). */
export function useProjects(projectIds: readonly string[]) {
  const { client } = useApi();
  return useQueries({
    queries: projectIds.map((projectId) => ({
      queryKey: queryKeys.project(projectId),
      queryFn: async () =>
        unwrap(
          await client.GET("/api/admin/v1/projects/{projectId}", {
            params: { path: { projectId } },
          }),
        ),
    })),
  });
}

/** Published visit-config versions of a project and the current one (task 1.4). */
export function useConfigVersions(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: queryKeys.configVersions(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/config-versions", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** One version with its document (export); called on demand, not cached. */
export function useFetchConfigVersion(projectId: string) {
  const { client } = useApi();
  return async (version: number) =>
    unwrap(
      await client.GET("/api/admin/v1/projects/{projectId}/config-versions/{version}", {
        params: { path: { projectId, version } },
      }),
    );
}

/**
 * Documents of the given published versions (the builder locks keys they have, RFC-2). A version
 * never changes: read once per page.
 */
export function useConfigVersionDocuments(projectId: string, versions: readonly number[]) {
  const { client } = useApi();
  return useQueries({
    queries: versions.map((version) => ({
      queryKey: ["projects", projectId, "config-version-document", version] as const,
      queryFn: async () =>
        unwrap(
          await client.GET("/api/admin/v1/projects/{projectId}/config-versions/{version}", {
            params: { path: { projectId, version } },
          }),
        ).document,
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });
}

/** The visit-config draft of a project (task 2.8, ADR-0028): Platform admin and Project admin. */
export function useConfigDraft(projectId: string, enabled: boolean) {
  const { client } = useApi();
  return useQuery({
    queryKey: queryKeys.configDraft(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/config-draft", {
          params: { path: { projectId } },
        }),
      ),
    enabled,
  });
}

/**
 * Upload into the draft, revert and publish (ADR-0028). Each sends the revision the draft was read
 * with; afterwards the draft and the versions are read again, also after a conflict.
 */
export function useDraftActions(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  const params = { path: { projectId } };
  const reload = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.configDraft(projectId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.configVersions(projectId) }),
    ]);
  const settled = { onSettled: reload };
  const save = useMutation({
    mutationFn: async (body: { revision: number; document: Record<string, unknown> }) =>
      unwrap(await client.PUT("/api/admin/v1/projects/{projectId}/config-draft", { params, body })),
    ...settled,
  });
  const revert = useMutation({
    mutationFn: async (revision: number) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/config-draft/revert", {
          params,
          body: { revision },
        }),
      ),
    ...settled,
  });
  const publish = useMutation({
    mutationFn: async (revision: number) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/config-draft/publish", {
          params,
          body: { revision },
        }),
      ),
    // A new version can drop templates of plan rules: «No visit form» follows (ADR-0039 п. 3).
    onSettled: () =>
      Promise.all([reload(), queryClient.invalidateQueries({ queryKey: planKeys.all(projectId) })]),
  });
  return { save, revert, publish };
}

/**
 * Autosave of the builder (task 2.9): the draft at `revision` (ADR-0028 п. 1). The saved draft goes
 * into the cache as it is; nothing is read again on every keystroke.
 */
export function useAutosaveDraft(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { revision: number; document: Record<string, unknown> }) =>
      unwrap(
        await client.PUT("/api/admin/v1/projects/{projectId}/config-draft", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: (draft) => queryClient.setQueryData(queryKeys.configDraft(projectId), draft),
  });
}

// ---------------------------------------------------------------------------------------------
// Outlets of a project and their field workers (task 1.5).

export interface OutletQuery {
  search: string;
  unassigned: boolean;
  offset: number;
  limit: number;
}

const outletKeys = {
  all: (projectId: string) => ["projects", projectId, "outlets"] as const,
  /** Outlets and assignees of the task form (ADR-0057): assignments and members change them. */
  taskChoices: (projectId: string) => ["projects", projectId, "task-outlets"] as const,
  taskAssignees: (projectId: string) => ["projects", projectId, "task-assignees"] as const,
  page: (projectId: string, q: OutletQuery) => ["projects", projectId, "outlets", q] as const,
  fieldWorkers: (projectId: string) => ["projects", projectId, "field-workers"] as const,
};

export function useOutlets(projectId: string, q: OutletQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: outletKeys.page(projectId, q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/outlets", {
          params: {
            path: { projectId },
            query: {
              ...(q.search.trim() ? { search: q.search.trim() } : {}),
              ...(q.unassigned ? { unassigned: "true" as const } : {}),
              offset: q.offset,
              limit: q.limit,
            },
          },
        }),
      ),
    placeholderData: (previous) => previous,
  });
}

export function useFieldWorkers(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: outletKeys.fieldWorkers(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/field-workers", {
          params: { path: { projectId } },
        }),
      ),
  });
}

export function useImportOutlets(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { format: "csv" | "xlsx"; content_base64: string }) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/outlets/import", {
          params: { path: { projectId } },
          body,
        }),
      ),
    // Outlet cards too: their fields, field workers and the assortment of matrices change.
    onSuccess: () =>
      Promise.all(
        [outletKeys.all, outletKeys.taskChoices, productKeys.outlets].map((key) =>
          queryClient.invalidateQueries({ queryKey: key(projectId) }),
        ),
      ),
  });
}

type CreateOutletRequest = components["schemas"]["CreateOutletRequestInput"];
type UpdateOutletRequest = components["schemas"]["UpdateOutletRequestInput"];

/** A new outlet of the form (task 3.5): the list and the cards are read again. */
export function useCreateOutlet(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateOutletRequest) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/outlets", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: () => outletChanged(queryClient, projectId),
  });
}

/** Change, deactivate or return an outlet (task 3.5). */
export function useUpdateOutlet(projectId: string, outletId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateOutletRequest) =>
      unwrap(
        await client.PATCH("/api/admin/v1/projects/{projectId}/outlets/{outletId}", {
          params: { path: { projectId, outletId } },
          body,
        }),
      ),
    onSuccess: (outlet) => {
      queryClient.setQueryData(productKeys.outlet(projectId, outletId), outlet);
      return outletChanged(queryClient, projectId);
    },
  });
}

/** Fields, attributes and activity of an outlet change the list and the assortment of matrices. */
const outletChanged = (queryClient: QueryClient, projectId: string) =>
  Promise.all(
    [outletKeys.all, outletKeys.taskChoices, productKeys.outlets].map((key) =>
      queryClient.invalidateQueries({ queryKey: key(projectId) }),
    ),
  );

/** Assign a field worker to outlets (`userId`), or remove every assignment of them (`null`). */
export function useAssignment(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, outletIds }: { userId: string | null; outletIds: string[] }) =>
      unwrap(
        userId
          ? await client.POST("/api/admin/v1/projects/{projectId}/assignments", {
              params: { path: { projectId } },
              body: { user_id: userId, outlet_ids: outletIds },
            })
          : await client.POST("/api/admin/v1/projects/{projectId}/assignments/remove", {
              params: { path: { projectId } },
              body: { outlet_ids: outletIds },
            }),
      ),
    // Outlet cards too: their fields, field workers and the assortment of matrices change.
    onSuccess: () =>
      Promise.all(
        [outletKeys.all, outletKeys.taskChoices, productKeys.outlets].map((key) =>
          queryClient.invalidateQueries({ queryKey: key(projectId) }),
        ),
      ),
  });
}

// ---------------------------------------------------------------------------------------------
// Visits of a project and the card of a visit (task 1.11).

export interface VisitQuery {
  /** Local dates of the outlet, `YYYY-MM-DD`, inclusive; empty — no bound. */
  from: string;
  to: string;
  /** Author; empty — everyone. */
  userId: string;
  /** Empty — any status. */
  status: "" | components["schemas"]["VisitSummary"]["status"];
  /** `planned` — only visits of the plan, `unplanned` — only the others, empty — all. */
  plan: "" | "planned" | "unplanned";
}

export const VISITS_PAGE_SIZE = 50;

/**
 * Photo links of the card are presigned for 15 minutes (API): the card is read again before they
 * expire, so an open card keeps showing its photos.
 */
export const VISIT_REFRESH_MS = 10 * 60 * 1000;

const visitKeys = {
  list: (projectId: string, q: VisitQuery) => ["projects", projectId, "visits", q] as const,
  one: (projectId: string, visitId: string) => ["projects", projectId, "visit", visitId] as const,
  authors: (projectId: string) => ["projects", projectId, "visit-authors"] as const,
  rejections: (projectId: string, userId: string) =>
    ["projects", projectId, "visit-rejections", userId] as const,
};

/** Pages of the visit list; the next page continues from the cursor of the previous one. */
export function useVisits(projectId: string, q: VisitQuery, enabled = true) {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: visitKeys.list(projectId, q),
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/visits", {
          params: {
            path: { projectId },
            query: {
              ...(q.from ? { from: q.from } : {}),
              ...(q.to ? { to: q.to } : {}),
              ...(q.userId ? { user_id: q.userId } : {}),
              ...(q.status ? { status: q.status } : {}),
              ...(q.plan ? { planned: q.plan === "planned" ? "true" : "false" } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
              limit: VISITS_PAGE_SIZE,
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

/** The author filter; `enabled: false` — names are hidden from the observer (ADR-0074 п. 4). */
export function useVisitAuthors(projectId: string, enabled = true) {
  const { client } = useApi();
  return useQuery({
    queryKey: visitKeys.authors(projectId),
    enabled,
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/visit-authors", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** `card`: behind a chat card (ADR-0108 п. 5) — read only when enabled, no refresh, no repeat. */
export function useVisit(projectId: string, visitId: string, card?: { enabled: boolean }) {
  const { client } = useApi();
  return useQuery({
    enabled: card?.enabled ?? true,
    ...(card ? { retry: false } : {}),
    queryKey: visitKeys.one(projectId, visitId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/visits/{visitId}", {
          params: { path: { projectId, visitId } },
        }),
      ),
    refetchInterval: card ? false : VISIT_REFRESH_MS,
  });
}

/**
 * Pages of the refused uploads of a project (task 4.5, ADR-0040 п. 9), newest first; `userId` —
 * one employee, empty — everyone the user sees.
 */
export function useVisitRejections(projectId: string, userId: string) {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: visitKeys.rejections(projectId, userId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/visit-rejections", {
          params: {
            path: { projectId },
            query: {
              ...(userId ? { user_id: userId } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
              limit: VISITS_PAGE_SIZE,
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

// ---------------------------------------------------------------------------------------------
// SKU, SKU lists and the assortment of an outlet (task 2.5, ADR-0030).

export interface ProductQuery {
  search: string;
  /** Empty — every brand. */
  brand: string;
  /** Empty — every category. */
  category: string;
  offset: number;
  limit: number;
}

const productKeys = {
  all: (projectId: string) => ["projects", projectId, "products"] as const,
  page: (projectId: string, q: ProductQuery) => ["projects", projectId, "products", q] as const,
  lists: (projectId: string) => ["projects", projectId, "product-lists"] as const,
  entries: (projectId: string, listId: string, offset: number, limit: number) =>
    ["projects", projectId, "product-lists", listId, { offset, limit }] as const,
  /** The card of an outlet and its assortment. */
  outlets: (projectId: string) => ["projects", projectId, "outlet"] as const,
  outlet: (projectId: string, outletId: string) =>
    ["projects", projectId, "outlet", outletId] as const,
  assortment: (projectId: string, outletId: string) =>
    ["projects", projectId, "outlet", outletId, "assortment"] as const,
};

export function useProducts(projectId: string, q: ProductQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: productKeys.page(projectId, q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/products", {
          params: {
            path: { projectId },
            query: {
              ...(q.search.trim() ? { search: q.search.trim() } : {}),
              ...(q.brand ? { brand: q.brand } : {}),
              ...(q.category ? { category: q.category } : {}),
              offset: q.offset,
              limit: q.limit,
            },
          },
        }),
      ),
    placeholderData: (previous) => previous,
  });
}

/** SKU changes the assortment of matrices: the lists and the outlet cards are read again. */
export function useImportProducts(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { format: "csv" | "xlsx"; content_base64: string }) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/products/import", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: () =>
      Promise.all(
        [productKeys.all, productKeys.lists, productKeys.outlets].map((key) =>
          queryClient.invalidateQueries({ queryKey: key(projectId) }),
        ),
      ),
  });
}

export function useProductLists(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: productKeys.lists(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/product-lists", {
          params: { path: { projectId } },
        }),
      ),
  });
}

export function useCreateProductList(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { key: string; name: string; kind: "static" | "matrix" }) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/product-lists", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: productKeys.lists(projectId) }),
  });
}

/** SKU of a static list or rules of a matrix, one page. */
export function useProductListEntries(
  projectId: string,
  listId: string,
  offset: number,
  limit: number,
) {
  const { client } = useApi();
  return useQuery({
    queryKey: productKeys.entries(projectId, listId, offset, limit),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/product-lists/{listId}/entries", {
          params: { path: { projectId, listId }, query: { offset, limit } },
        }),
      ),
    placeholderData: (previous) => previous,
  });
}

/** A new file replaces the list: its size, entries and the outlet cards are read again. */
export function useImportProductList(projectId: string, listId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { format: "csv" | "xlsx"; content_base64: string }) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/product-lists/{listId}/import", {
          params: { path: { projectId, listId } },
          body,
        }),
      ),
    onSuccess: () =>
      Promise.all(
        [productKeys.lists, productKeys.outlets].map((key) =>
          queryClient.invalidateQueries({ queryKey: key(projectId) }),
        ),
      ),
  });
}

/** `card`: behind a chat card (ADR-0108 п. 5) — read only when enabled, no refresh, no repeat. */
export function useOutlet(projectId: string, outletId: string, card?: { enabled: boolean }) {
  const { client } = useApi();
  return useQuery({
    enabled: card?.enabled ?? true,
    ...(card ? { retry: false } : {}),
    queryKey: productKeys.outlet(projectId, outletId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/outlets/{outletId}", {
          params: { path: { projectId, outletId } },
        }),
      ),
  });
}

/** SKU of the outlet in every active list. */
export function useOutletAssortment(projectId: string, outletId: string, enabled = true) {
  const { client } = useApi();
  return useQuery({
    enabled,
    queryKey: productKeys.assortment(projectId, outletId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/outlets/{outletId}/assortment", {
          params: { path: { projectId, outletId } },
        }),
      ),
  });
}

/** Settings of a project for devices (task 2.6, ADR-0031 п. 8). */
export function useProjectSettings(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: queryKeys.settings(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/settings", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** Changes the given settings; the answer — all of them — replaces the cached ones. */
export function useUpdateProjectSettings(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["UpdateProjectSettingsRequestInput"]) =>
      unwrap(
        await client.PATCH("/api/admin/v1/projects/{projectId}/settings", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: (settings) => queryClient.setQueryData(queryKeys.settings(projectId), settings),
  });
}

/**
 * Photo retention of a project with its next deletion (task 7.4, ADR-0086): Platform admin and the
 * Project admin only — others get 403, so `enabled` keeps them from asking.
 */
export function usePhotoRetention(projectId: string, enabled = true) {
  const { client } = useApi();
  return useQuery({
    queryKey: queryKeys.photoRetention(projectId),
    enabled,
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/photo-retention", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** What a new term would delete; nothing is saved (В3: the confirmation of a shorter term). */
export function usePreviewPhotoRetention(projectId: string) {
  const { client } = useApi();
  return useMutation({
    mutationFn: async (months: number) =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/photo-retention/preview", {
          params: { path: { projectId }, query: { months } },
        }),
      ),
  });
}

/** Sets the term; the answer replaces the cached retention. */
export function useUpdatePhotoRetention(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (months: number) =>
      unwrap(
        await client.PUT("/api/admin/v1/projects/{projectId}/photo-retention", {
          params: { path: { projectId } },
          body: { months },
        }),
      ),
    onSuccess: (retention) =>
      queryClient.setQueryData(queryKeys.photoRetention(projectId), retention),
  });
}

/**
 * The switch, the terms and the flags of the messenger (tasks M.6, M.9, ADR-0104, ADR-0111):
 * Platform admin and the Project admin only.
 */
export function useMessengerSettings(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: queryKeys.messengerSettings(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/messenger-settings", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** What new terms of the messenger would delete; nothing is saved (a shorter term is confirmed). */
export function usePreviewMessengerSettings(projectId: string) {
  const { client } = useApi();
  return useMutation({
    mutationFn: async (terms: { retention_months: number; media_retention_months: number }) =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/messenger-settings/preview", {
          params: { path: { projectId }, query: terms },
        }),
      ),
  });
}

/**
 * Saves the messenger settings; the answer replaces the cached ones. The switch is also a field of
 * the project settings (the menu item «Chats»), and the flags change the chat lists: both are read
 * again.
 */
export function useUpdateMessengerSettings(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["UpdateMessengerSettingsRequestInput"]) =>
      unwrap(
        await client.PUT("/api/admin/v1/projects/{projectId}/messenger-settings", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: (settings) => {
      queryClient.setQueryData(queryKeys.messengerSettings(projectId), settings);
      void queryClient.invalidateQueries({ queryKey: queryKeys.settings(projectId) });
      void queryClient.invalidateQueries({ queryKey: chatKeys.list(projectId) });
    },
  });
}

/** The switch and the term of the location log (task L.6, ADR-0124 п. 9); admins only. */
export function useLocationSettings(projectId: string, enabled = true) {
  const { client } = useApi();
  return useQuery({
    queryKey: queryKeys.locationSettings(projectId),
    enabled,
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/location-settings", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/**
 * Saves the location log settings; the answer replaces the cached ones. The switch is also a field
 * of the project (the menu item «Day map»): the project is read again, and the day map with it.
 */
export function useUpdateLocationSettings(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["UpdateLocationSettingsRequestInput"]) =>
      unwrap(
        await client.PATCH("/api/admin/v1/projects/{projectId}/location-settings", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: (settings) => {
      queryClient.setQueryData(queryKeys.locationSettings(projectId), settings);
      void queryClient.invalidateQueries({ queryKey: queryKeys.project(projectId), exact: true });
      void queryClient.invalidateQueries({ queryKey: ["projects", projectId, "location-points"] });
    },
  });
}

/**
 * «Day map»: points of a staff member on a day of the project (ADR-0124 п. 12); `enabled` — a person
 * and a day are chosen. A refusal is not retried: 403 and 404 do not change by asking again.
 */
export function useLocationDay(projectId: string, userId: string, date: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: queryKeys.locationDay(projectId, userId, date),
    enabled: userId !== "" && date !== "",
    retry: false,
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/location-points", {
          params: { path: { projectId }, query: { user_id: userId, date } },
        }),
      ),
  });
}

/** Cancellation reasons of a project, deactivated ones too (task 3.6, ADR-0043). */
export function useCancelReasons(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: queryKeys.cancelReasons(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/cancel-reasons", {
          params: { path: { projectId } },
        }),
      ),
  });
}

export function useCreateCancelReason(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["CreateCancelReasonRequestInput"]) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/cancel-reasons", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.cancelReasons(projectId) }),
  });
}

/** Renames, deactivates or returns a reason. */
export function useUpdateCancelReason(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      reasonId,
      ...body
    }: components["schemas"]["UpdateCancelReasonRequestInput"] & { reasonId: string }) =>
      unwrap(
        await client.PATCH("/api/admin/v1/projects/{projectId}/cancel-reasons/{reasonId}", {
          params: { path: { projectId, reasonId } },
          body,
        }),
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.cancelReasons(projectId) }),
  });
}

// ---------------------------------------------------------------------------------------------
// Outlets and SKU of a project for the condition editor and the preview of the builder (task 2.10).

/** Rows read for the builder: the attribute names and test outlets of a usual project. */
export const BUILDER_ROWS = 1000;
const PAGE = 200;

/** Up to `BUILDER_ROWS` rows of a paged list, page by page. */
async function firstRows<T>(page: (offset: number) => Promise<{ total: number; rows: T[] }>) {
  const rows: T[] = [];
  for (let offset = 0; offset < BUILDER_ROWS; offset += PAGE) {
    const next = await page(offset);
    rows.push(...next.rows);
    if (rows.length >= next.total || next.rows.length < PAGE) break;
  }
  return rows;
}

/** Outlets of the project (test outlets of the preview, outlet attributes). */
export function useBuilderOutlets(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: [...outletKeys.all(projectId), "builder"] as const,
    queryFn: () =>
      firstRows(async (offset) => {
        const page = unwrap(
          await client.GET("/api/admin/v1/projects/{projectId}/outlets", {
            params: { path: { projectId }, query: { offset, limit: PAGE } },
          }),
        );
        return { total: page.total, rows: page.outlets };
      }),
  });
}

/** SKU of the project (SKU attributes and their values). */
export function useBuilderProducts(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: [...productKeys.all(projectId), "builder"] as const,
    queryFn: () =>
      firstRows(async (offset) => {
        const page = unwrap(
          await client.GET("/api/admin/v1/projects/{projectId}/products", {
            params: { path: { projectId }, query: { offset, limit: PAGE } },
          }),
        );
        return { total: page.total, rows: page.products };
      }),
  });
}

// ---------------------------------------------------------------------------------------------
// The visit plan of a project: rules, their import and the plan of a day (task 3.2, ADR-0039).

export interface PlanRuleQuery {
  /** Empty — every employee. */
  userId: string;
  /** Empty — every outlet. */
  outletId: string;
  /** Deactivated rules too. */
  withInactive: boolean;
  offset: number;
  limit: number;
}

const planKeys = {
  all: (projectId: string) => ["projects", projectId, "plan"] as const,
  rules: (projectId: string, q: PlanRuleQuery) =>
    ["projects", projectId, "plan", "rules", q] as const,
  day: (projectId: string, date: string, userId: string) =>
    ["projects", projectId, "plan", "day", { date, userId }] as const,
};

export function usePlanRules(projectId: string, q: PlanRuleQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: planKeys.rules(projectId, q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/plan-rules", {
          params: {
            path: { projectId },
            query: {
              ...(q.userId ? { user_id: q.userId } : {}),
              ...(q.outletId ? { outlet_id: q.outletId } : {}),
              ...(q.withInactive ? {} : { active: "true" as const }),
              offset: q.offset,
              limit: q.limit,
            },
          },
        }),
      ),
    placeholderData: (previous) => previous,
  });
}

/** Planned visits of a day; after today + 7 — a preview from the rules. */
export function usePlanDay(projectId: string, date: string, userId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: planKeys.day(projectId, date, userId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/plan", {
          params: { path: { projectId }, query: { date, ...(userId ? { user_id: userId } : {}) } },
        }),
      ),
    enabled: date !== "",
    placeholderData: (previous) => previous,
  });
}

/**
 * A rule changes the plan and assigns its outlet (ADR-0039 п. 4): the rules, the plan and the
 * outlets (their field workers) are read again.
 */
const planChanged = (queryClient: QueryClient, projectId: string) =>
  Promise.all(
    [planKeys.all, outletKeys.all, outletKeys.taskChoices, productKeys.outlets].map((key) =>
      queryClient.invalidateQueries({ queryKey: key(projectId) }),
    ),
  );

type CreatePlanRuleRequest = components["schemas"]["CreatePlanRuleRequestInput"];
type UpdatePlanRuleRequest = components["schemas"]["UpdatePlanRuleRequestInput"];

export function useCreatePlanRule(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreatePlanRuleRequest) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/plan-rules", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: () => planChanged(queryClient, projectId),
  });
}

/** Change, deactivate or return a rule. */
export function useUpdatePlanRule(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ruleId, body }: { ruleId: string; body: UpdatePlanRuleRequest }) =>
      unwrap(
        await client.PATCH("/api/admin/v1/projects/{projectId}/plan-rules/{ruleId}", {
          params: { path: { projectId, ruleId } },
          body,
        }),
      ),
    onSuccess: () => planChanged(queryClient, projectId),
  });
}

export function useImportPlanRules(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { format: "csv" | "xlsx"; content_base64: string }) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/plan-rules/import", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: () => planChanged(queryClient, projectId),
  });
}

// ---------------------------------------------------------------------------------------------
// Users of a project, their passwords and devices (task 4.4, ADR-0051, ADR-0052).

const userKeys = {
  all: (projectId: string) => ["projects", projectId, "users"] as const,
  devices: (projectId: string, userId: string) =>
    ["projects", projectId, "users", userId, "devices"] as const,
};

/** Every member of the project, by name (filters apply on the screen, `filterUsers`). */
export function useProjectUsers(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: userKeys.all(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/users", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** Members, roles and supervisors change the field workers of outlets and of the plan too. */
const usersChanged = (queryClient: QueryClient, projectId: string) =>
  Promise.all(
    [userKeys.all, outletKeys.fieldWorkers, outletKeys.taskChoices, outletKeys.taskAssignees].map(
      (key) => queryClient.invalidateQueries({ queryKey: key(projectId) }),
    ),
  );

type CreateUserRequest = components["schemas"]["CreateUserRequestInput"];
type UpdateUserRequest = components["schemas"]["UpdateUserRequestInput"];

export function useCreateUser(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateUserRequest) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/users", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: () => usersChanged(queryClient, projectId),
  });
}

export function useUpdateUser(projectId: string, userId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateUserRequest) =>
      unwrap(
        await client.PATCH("/api/admin/v1/projects/{projectId}/users/{userId}", {
          params: { path: { projectId, userId } },
          body,
        }),
      ),
    onSuccess: () => usersChanged(queryClient, projectId),
  });
}

/** A new generated password; the response is the only place it is shown (ADR-0051 п. 3). */
export function useResetPassword(projectId: string, userId: string) {
  const { client } = useApi();
  return useMutation({
    mutationFn: async () =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/users/{userId}/reset-password", {
          params: { path: { projectId, userId } },
        }),
      ),
  });
}

/** Deactivate (`true`) or reactivate (`false`) a user (ADR-0038). */
export function useSetDeactivated(projectId: string, userId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deactivate: boolean) => {
      const params = { params: { path: { projectId, userId } } };
      return unwrap(
        deactivate
          ? await client.POST(
              "/api/admin/v1/projects/{projectId}/users/{userId}/deactivate",
              params,
            )
          : await client.POST(
              "/api/admin/v1/projects/{projectId}/users/{userId}/reactivate",
              params,
            ),
      );
    },
    onSuccess: () => usersChanged(queryClient, projectId),
  });
}

/** Remove a Project admin or observer from the project (ADR-0051 п. 10). */
export function useRemoveMember(projectId: string, userId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const result = await client.DELETE("/api/admin/v1/projects/{projectId}/users/{userId}", {
        params: { path: { projectId, userId } },
      });
      if (!result.response.ok) unwrap(result);
    },
    onSuccess: () => usersChanged(queryClient, projectId),
  });
}

export function useUserDevices(projectId: string, userId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: userKeys.devices(projectId, userId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/users/{userId}/devices", {
          params: { path: { projectId, userId } },
        }),
      ),
  });
}

export function useRevokeDevice(projectId: string, userId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deviceId: string) =>
      unwrap(
        await client.POST(
          "/api/admin/v1/projects/{projectId}/users/{userId}/devices/{deviceId}/revoke",
          { params: { path: { projectId, userId, deviceId } } },
        ),
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: userKeys.devices(projectId, userId) }),
  });
}

export function useImportUsers(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { format: "csv" | "xlsx"; content_base64: string }) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/users/import", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: () => usersChanged(queryClient, projectId),
  });
}

// ---------------------------------------------------------------------------------------------
// Tasks of a project (task 4.9, ADR-0054, ADR-0057).

export interface TaskQuery {
  /** Empty — any status. */
  status: "" | components["schemas"]["TaskStatus"];
  /** Empty — every assignee. */
  assigneeId: string;
  /** Empty — every outlet. */
  outletId: string;
  /** Due dates, inclusive; empty — open. */
  dueFrom: string;
  dueTo: string;
}

export const TASKS_PAGE_SIZE = 50;

const taskKeys = {
  all: (projectId: string) => ["projects", projectId, "tasks"] as const,
  list: (projectId: string, q: TaskQuery) => ["projects", projectId, "tasks", "list", q] as const,
  one: (projectId: string, taskId: string) => ["projects", projectId, "tasks", taskId] as const,
  assignees: (projectId: string) => ["projects", projectId, "task-assignees"] as const,
  outlets: (projectId: string, search: string, outletId: string) =>
    ["projects", projectId, "task-outlets", { search, outletId }] as const,
};

/** Pages of the tasks the user sees, latest due date first. */
export function useTasks(projectId: string, q: TaskQuery) {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: taskKeys.list(projectId, q),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/tasks", {
          params: {
            path: { projectId },
            query: {
              ...(q.status ? { status: q.status } : {}),
              ...(q.assigneeId ? { assignee_id: q.assigneeId } : {}),
              ...(q.outletId ? { outlet_id: q.outletId } : {}),
              ...(q.dueFrom ? { due_from: q.dueFrom } : {}),
              ...(q.dueTo ? { due_to: q.dueTo } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
              limit: TASKS_PAGE_SIZE,
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

/**
 * The card of a task with its results; read again before its photo links expire. `card`: behind a
 * chat card (ADR-0108 п. 5) — read only when enabled, no refresh, no repeat.
 */
export function useTask(projectId: string, taskId: string, card?: { enabled: boolean }) {
  const { client } = useApi();
  return useQuery({
    enabled: card?.enabled ?? true,
    ...(card ? { retry: false } : {}),
    queryKey: taskKeys.one(projectId, taskId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/tasks/{taskId}", {
          params: { path: { projectId, taskId } },
        }),
      ),
    refetchInterval: card ? false : VISIT_REFRESH_MS,
  });
}

/** Who the user may set tasks to (ADR-0057 п. 1): also the assignee filter of the list. */
export function useTaskAssignees(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: taskKeys.assignees(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/task-assignees", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** Outlets a task can be set at (ADR-0057 п. 2): by search, or one by id; `enabled` — ask at all. */
export function useTaskOutlets(
  projectId: string,
  q: { search: string; outletId?: string | undefined },
  enabled = true,
) {
  const { client } = useApi();
  const search = q.search.trim();
  const outletId = q.outletId ?? "";
  return useQuery({
    queryKey: taskKeys.outlets(projectId, search, outletId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/task-outlets", {
          params: {
            path: { projectId },
            query: {
              ...(search ? { search } : {}),
              ...(outletId ? { outlet_id: outletId } : {}),
              limit: OUTLET_CHOICES_LIMIT,
            },
          },
        }),
      ),
    enabled,
    placeholderData: (previous) => previous,
  });
}

/** Outlets offered by one search of the task form. */
export const OUTLET_CHOICES_LIMIT = 20;

type TaskCreateRequest = components["schemas"]["TaskCreateInput"];
type TaskEditRequest = components["schemas"]["AdminTaskEditInput"];

export function useCreateTasks(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: TaskCreateRequest) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/tasks", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: taskKeys.all(projectId) }),
  });
}

/** A change of the text or the due date, or the cancellation; answers the card. */
export function useUpdateTask(projectId: string, taskId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: TaskEditRequest) =>
      unwrap(
        await client.PATCH("/api/admin/v1/projects/{projectId}/tasks/{taskId}", {
          params: { path: { projectId, taskId } },
          body,
        }),
      ),
    onSuccess: async (card) => {
      queryClient.setQueryData(taskKeys.one(projectId, taskId), card);
      await queryClient.invalidateQueries({ queryKey: taskKeys.all(projectId) });
    },
  });
}

/**
 * The home page of a project (task 5.10, ADR-0073): one request for the tiles, charts and «Needs
 * attention». Kept for a minute: the page is opened often, the numbers move with the worker.
 */
export function useProjectHome(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: ["projects", projectId, "home"],
    staleTime: 60_000,
    retry: false,
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/home", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** Reports of a project, the standard ones by their order (task 5.7, ADR-0066). */
export function useReports(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: ["projects", projectId, "reports"],
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/reports", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/**
 * Runs one view of a stored report with the screen's filters. A refused run is not retried: a
 * heavy query takes up to 15 s, and «too heavy» or «not configured» does not change by itself.
 */
export function useReportRun(
  projectId: string,
  reportId: string,
  body: components["schemas"]["ReportRunInput"],
  enabled = true,
) {
  const { client } = useApi();
  return useQuery({
    queryKey: ["projects", projectId, "reports", reportId, "run", body],
    enabled,
    retry: false,
    queryFn: async () =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/reports/{reportId}/run", {
          params: { path: { projectId, reportId } },
          body,
        }),
      ),
  });
}

/**
 * «Answers» page by page (task 7.13, ADR-0087 п. 5): 500 rows each, the next one from the cursor of
 * the last.
 */
export function useReportPages(
  projectId: string,
  reportId: string,
  body: Omit<components["schemas"]["ReportRunInput"], "cursor">,
) {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: ["projects", projectId, "reports", reportId, "pages", body],
    initialPageParam: undefined as string | undefined,
    retry: false,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/reports/{reportId}/run", {
          params: { path: { projectId, reportId } },
          body: { ...body, ...(pageParam ? { cursor: pageParam } : {}) },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

/** Runs definitions from the screen (a level of a pivot, choices of a filter); nothing is saved. */
export function useReportDefinitionRuns(
  projectId: string,
  bodies: readonly (Omit<components["schemas"]["ReportDefinitionRunInput"], "definition"> & {
    definition: ReportDefinition;
  })[],
  staleTime = 0,
) {
  const { client } = useApi();
  return useQueries({
    queries: bodies.map((body) => ({
      queryKey: ["projects", projectId, "report-runs", body],
      retry: false,
      staleTime,
      queryFn: async () =>
        unwrap(
          await client.POST("/api/admin/v1/projects/{projectId}/report-runs", {
            params: { path: { projectId } },
            body: body as unknown as components["schemas"]["ReportDefinitionRunInput"],
          }),
        ),
    })),
  });
}

/** The settings «Reports»: questions of the standard reports (ADR-0066 п. 2). */
export function useReportSettings(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: ["projects", projectId, "report-settings"],
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/report-settings", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** Saves the questions; the reports follow them at their next list, so the list is refetched. */
export function useUpdateReportSettings(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["UpdateReportSettingsRequestInput"]) =>
      unwrap(
        await client.PATCH("/api/admin/v1/projects/{projectId}/report-settings", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: (settings) => {
      queryClient.setQueryData(["projects", projectId, "report-settings"], settings);
      return queryClient.invalidateQueries({ queryKey: ["projects", projectId, "reports"] });
    },
  });
}

/**
 * Pages of the photo report (task 5.8, ADR-0067 п. 5); the next page continues from the cursor.
 * Links to photos live 15 minutes: the loaded pages are read again every 10.
 */
export function usePhotoReport(projectId: string, q: PhotoQuery) {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: ["projects", projectId, "photo-report", q] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/photo-report", {
          params: {
            path: { projectId },
            query: { ...q, ...(pageParam ? { cursor: pageParam } : {}), limit: PHOTO_PAGE_SIZE },
          },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: VISIT_REFRESH_MS,
    // The interval does not tick in a hidden tab: back to it, links older than 10 minutes renew.
    staleTime: VISIT_REFRESH_MS,
    refetchOnWindowFocus: true,
  });
}

/** The field catalog of reports (questions of every published version, ADR-0065). */
export function useReportFields(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: ["projects", projectId, "report-fields"],
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/report-fields", {
          params: { path: { projectId } },
        }),
      ),
    staleTime: 5 * 60_000,
  });
}

// --- Exports (task 5.9, ADR-0076) ---------------------------------------------------------------

/** Exports of the user in a project: they change by the worker, so the list is polled. */
const exportsKey = (projectId: string) => ["projects", projectId, "exports"] as const;

/** While an export is being prepared its state is read every second, otherwise every minute. */
export const EXPORT_POLL_MS = 1_000;
const EXPORTS_IDLE_MS = 60_000;

const preparing = (e: { status: string }) => e.status === "queued" || e.status === "running";

/** The user's own exports of the project in the last 7 days (the header's «Exports»). */
export function useExports(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: exportsKey(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/exports", {
          params: { path: { projectId } },
        }),
      ),
    refetchInterval: (query) =>
      (query.state.data ?? []).some(preparing) ? EXPORT_POLL_MS * 3 : EXPORTS_IDLE_MS,
  });
}

/** One export, polled while it is queued or running. */
export function useExport(projectId: string, exportId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: [...exportsKey(projectId), exportId],
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/exports/{exportId}", {
          params: { path: { projectId, exportId } },
        }),
      ),
    // A refused or failed request stops the polling (404, 403, no network): the window says so.
    refetchInterval: (query) =>
      query.state.status === "error"
        ? false
        : query.state.data === undefined || preparing(query.state.data)
          ? EXPORT_POLL_MS
          : false,
  });
}

/** Starts an export; the list of the header shows it at once. */
export function useCreateExport(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["CreateExportRequest"]) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/exports", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: (created) => {
      queryClient.setQueryData([...exportsKey(projectId), created.id], created);
      return queryClient.invalidateQueries({ queryKey: exportsKey(projectId), exact: true });
    },
  });
}

/** A download link of a finished export (24 hours); the first one marks it downloaded. */
export function useDownloadExport(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (exportId: string) =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/exports/{exportId}/download", {
          params: { path: { projectId, exportId } },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: exportsKey(projectId) }),
  });
}

// ---------------------------------------------------------------------------------------------
// Access log of Platform admin (task 7.3, ADR-0085, slice 7 В5).

const accessLogKeys = {
  page: (q: AccessLogQuery) => ["access-log", q] as const,
  admins: ["access-log", "admins"] as const,
};

/** Pages of the journal, newest first, for the filters. */
export function useAccessLog(q: AccessLogQuery) {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: accessLogKeys.page(q),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await client.GET("/api/admin/v1/access-log", {
          params: { query: { ...q, ...(pageParam ? { after: pageParam } : {}) } },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

/** Platform admins for the filter. */
export function useAccessLogAdmins() {
  const { client } = useApi();
  return useQuery({
    queryKey: accessLogKeys.admins,
    queryFn: async () => unwrap(await client.GET("/api/admin/v1/access-log/admins")),
  });
}

/** The CSV statement of the filters, as a file. */
export function useAccessLogCsv() {
  const { client } = useApi();
  return useMutation({
    mutationFn: async (q: AccessLogQuery): Promise<Blob> =>
      unwrap(
        await client.GET("/api/admin/v1/access-log/export", {
          params: { query: q },
          parseAs: "blob",
        }),
      ) as Blob,
  });
}

const appReleasesKey = ["app-releases"] as const;

/** Releases of the mobile app with devices in use (task 7.7, ADR-0081). */
export function useAppReleases() {
  const { client } = useApi();
  return useQuery({
    queryKey: appReleasesKey,
    queryFn: async () => unwrap(await client.GET("/api/admin/v1/app-releases")),
  });
}

/** Platform admin: add a release. */
export function useCreateAppRelease() {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["CreateAppReleaseRequestInput"]) =>
      unwrap(await client.POST("/api/admin/v1/app-releases", { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: appReleasesKey }),
  });
}

/** Platform admin: change a release; marking the minimum takes it off the previous one. */
export function useUpdateAppRelease() {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      releaseId,
      body,
    }: {
      releaseId: string;
      body: components["schemas"]["UpdateAppReleaseRequestInput"];
    }) =>
      unwrap(
        await client.PATCH("/api/admin/v1/app-releases/{releaseId}", {
          params: { path: { releaseId } },
          body,
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: appReleasesKey }),
  });
}
