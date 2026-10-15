// Server state of the admin screens (TanStack Query). Every call goes through @sfa/api-client.
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "@/lib/api-context";
import { unwrap } from "@/lib/errors";

export const queryKeys = {
  tenants: ["tenants"] as const,
  tenantProjects: (tenantId: string) => ["tenants", tenantId, "projects"] as const,
  project: (projectId: string) => ["projects", projectId] as const,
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
