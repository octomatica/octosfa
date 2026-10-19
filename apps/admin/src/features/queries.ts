// Server state of the admin screens (TanStack Query). Every call goes through @sfa/api-client.
import {
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useApi } from "@/lib/api-context";
import { unwrap } from "@/lib/errors";

export const queryKeys = {
  tenants: ["tenants"] as const,
  tenantProjects: (tenantId: string) => ["tenants", tenantId, "projects"] as const,
  project: (projectId: string) => ["projects", projectId] as const,
  configVersions: (projectId: string) => ["projects", projectId, "config-versions"] as const,
  configDraft: (projectId: string) => ["projects", projectId, "config-draft"] as const,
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

export function useTenantProjects(tenantId: string) {
  const { client } = useApi();
  return useQuery({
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
    ...settled,
  });
  return { save, revert, publish };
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
    onSuccess: () => queryClient.invalidateQueries({ queryKey: outletKeys.all(projectId) }),
  });
}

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
    onSuccess: () => queryClient.invalidateQueries({ queryKey: outletKeys.all(projectId) }),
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
};

/** Pages of the visit list; the next page continues from the cursor of the previous one. */
export function useVisits(projectId: string, q: VisitQuery) {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: visitKeys.list(projectId, q),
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
              ...(pageParam ? { cursor: pageParam } : {}),
              limit: VISITS_PAGE_SIZE,
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

export function useVisitAuthors(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: visitKeys.authors(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/visit-authors", {
          params: { path: { projectId } },
        }),
      ),
  });
}

export function useVisit(projectId: string, visitId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: visitKeys.one(projectId, visitId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/visits/{visitId}", {
          params: { path: { projectId, visitId } },
        }),
      ),
    refetchInterval: VISIT_REFRESH_MS,
  });
}
