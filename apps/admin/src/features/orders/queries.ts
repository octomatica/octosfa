// Server state of «Orders» in the admin (task O.9, RFC-7 «Админка», ADR-0135): the order settings
// of the project, its API key and the directories of orders — lists and imports (ADR-0130).
import type { components } from "@sfa/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "@/lib/api-context";
import { unwrap } from "@/lib/errors";
import type { OrderDirectory } from "@/lib/orders";

export const orderKeys = {
  settings: (projectId: string) => ["projects", projectId, "order-settings"] as const,
  apiKey: (projectId: string) => ["projects", projectId, "api-key"] as const,
  connector: (projectId: string) => ["projects", projectId, "order-connector"] as const,
  directories: (projectId: string) => ["projects", projectId, "order-directories"] as const,
  list: (projectId: string, name: string, params: object = {}) =>
    ["projects", projectId, "order-directories", name, params] as const,
};

export type OrderSettings = components["schemas"]["OrderSettings"];
export type UpdateOrderSettings = components["schemas"]["UpdateOrderSettingsRequestInput"];

export function useOrderSettings(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.settings(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/order-settings", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/** Saves the order settings; the answer replaces the cached ones. */
export function useUpdateOrderSettings(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateOrderSettings) =>
      unwrap(
        await client.PATCH("/api/admin/v1/projects/{projectId}/order-settings", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: (settings) => queryClient.setQueryData(orderKeys.settings(projectId), settings),
  });
}

export function useApiKey(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.apiKey(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/api-key", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/**
 * Issues a key (the live one is revoked). The key itself is only in the answer of this call: the
 * card shows it once and keeps it nowhere else; the cache gets the key without it.
 */
export function useIssueApiKey(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/api-key", {
          params: { path: { projectId } },
        }),
      ),
    onSuccess: ({ key: _, ...info }) =>
      queryClient.setQueryData(orderKeys.apiKey(projectId), { api_key: info }),
  });
}

export function useRevokeApiKey(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await client.DELETE("/api/admin/v1/projects/{projectId}/api-key", {
        params: { path: { projectId } },
      });
      // 204 has no body; 404 — no live key any more (revoked in another tab): the same outcome.
      if (!res.response.ok && res.response.status !== 404) unwrap(res);
    },
    onSuccess: () => queryClient.setQueryData(orderKeys.apiKey(projectId), { api_key: null }),
  });
}

export type OrderConnector = components["schemas"]["OrderConnectorSettings"];
export type SetOrderConnector = components["schemas"]["SetOrderConnectorInput"];

/** The connector of the orders of the project (task O.8, ADR-0134): without the secret. */
export function useOrderConnector(projectId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.connector(projectId),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/order-connector", {
          params: { path: { projectId } },
        }),
      ),
  });
}

/**
 * Sets the connector. The first switch to the webhook answers its secret once: the caller shows it,
 * the cache gets the settings without it.
 */
export function useSetOrderConnector(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: SetOrderConnector) =>
      unwrap(
        await client.PUT("/api/admin/v1/projects/{projectId}/order-connector", {
          params: { path: { projectId } },
          body,
        }),
      ),
    onSuccess: ({ secret: _, ...settings }) =>
      queryClient.setQueryData(orderKeys.connector(projectId), settings),
  });
}

/** A new webhook secret (the old one stops signing): in the answer only, the cache gets its prefix. */
export function useIssueWebhookSecret(projectId: string) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(
        await client.POST("/api/admin/v1/projects/{projectId}/order-connector/webhook-secret", {
          params: { path: { projectId } },
        }),
      ),
    onSuccess: ({ secret: _, ...info }) =>
      queryClient.setQueryData<OrderConnector>(orderKeys.connector(projectId), (old) =>
        old ? { ...old, webhook_secret: info } : old,
      ),
  });
}

export function useImportOrderDirectory(projectId: string, directory: OrderDirectory) {
  const { client } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { format: "csv" | "xlsx"; content_base64: string }) =>
      unwrap(
        await client.POST(
          "/api/admin/v1/projects/{projectId}/order-directories/{directory}/import",
          { params: { path: { projectId, directory } }, body },
        ),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: orderKeys.directories(projectId) }),
  });
}

/** Search, status and page of a list; `active` empty — both. */
export interface ListQuery {
  search?: string;
  active?: "" | "true" | "false";
  offset?: number;
  limit?: number;
}

const query = ({ search, active, offset, limit }: ListQuery) => ({
  ...(search?.trim() ? { search: search.trim() } : {}),
  ...(active ? { active } : {}),
  ...(offset !== undefined ? { offset } : {}),
  ...(limit !== undefined ? { limit } : {}),
});

const allQuery = (q: ListQuery) => {
  const { offset: _o, limit: _l, ...rest } = query(q);
  return rest;
};

export function useProductGroups(projectId: string, q: ListQuery = {}) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "product-groups", q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/order-directories/product-groups", {
          params: { path: { projectId }, query: allQuery(q) },
        }),
      ),
  });
}

export function useGroupProducts(projectId: string, groupId: string, q: ListQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "group-products", { groupId, ...q }),
    queryFn: async () =>
      unwrap(
        await client.GET(
          "/api/admin/v1/projects/{projectId}/order-directories/product-groups/{groupId}/products",
          { params: { path: { projectId, groupId }, query: query(q) } },
        ),
      ),
  });
}

export function usePriceLists(projectId: string, q: ListQuery = {}) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "price-lists", q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/order-directories/price-lists", {
          params: { path: { projectId }, query: allQuery(q) },
        }),
      ),
  });
}

export function usePrices(projectId: string, priceListId: string, q: ListQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "prices", { priceListId, ...q }),
    queryFn: async () =>
      unwrap(
        await client.GET(
          "/api/admin/v1/projects/{projectId}/order-directories/price-lists/{priceListId}/prices",
          { params: { path: { projectId, priceListId }, query: query(q) } },
        ),
      ),
  });
}

export function useWarehouses(projectId: string, q: ListQuery = {}) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "warehouses", q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/order-directories/warehouses", {
          params: { path: { projectId }, query: allQuery(q) },
        }),
      ),
  });
}

export function useStock(projectId: string, warehouseId: string, q: ListQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "stock", { warehouseId, ...q }),
    queryFn: async () =>
      unwrap(
        await client.GET(
          "/api/admin/v1/projects/{projectId}/order-directories/warehouses/{warehouseId}/stock",
          { params: { path: { projectId, warehouseId }, query: query(q) } },
        ),
      ),
  });
}

export function useCounterparties(projectId: string, q: ListQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "counterparties", q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/order-directories/counterparties", {
          params: { path: { projectId }, query: query(q) },
        }),
      ),
  });
}

export function useContracts(projectId: string, q: ListQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "contracts", q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/order-directories/contracts", {
          params: { path: { projectId }, query: query(q) },
        }),
      ),
  });
}

export function useContractRules(projectId: string, contractId: string) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "contract-rules", { contractId }),
    queryFn: async () =>
      unwrap(
        await client.GET(
          "/api/admin/v1/projects/{projectId}/order-directories/contracts/{contractId}/price-rules",
          { params: { path: { projectId, contractId } } },
        ),
      ),
  });
}

export function usePromos(projectId: string, q: ListQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "promos", q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/order-directories/promos", {
          params: { path: { projectId }, query: query(q) },
        }),
      ),
  });
}

export function usePromoOutlets(projectId: string, promoId: string, q: ListQuery) {
  const { client } = useApi();
  return useQuery({
    queryKey: orderKeys.list(projectId, "promo-outlets", { promoId, ...q }),
    queryFn: async () =>
      unwrap(
        await client.GET(
          "/api/admin/v1/projects/{projectId}/order-directories/promos/{promoId}/outlets",
          { params: { path: { projectId, promoId }, query: query(q) } },
        ),
      ),
  });
}

export function useClosedDays(projectId: string, q: ListQuery & { from?: string }) {
  const { client } = useApi();
  const { search: _, ...rest } = q;
  return useQuery({
    queryKey: orderKeys.list(projectId, "closed-days", q),
    queryFn: async () =>
      unwrap(
        await client.GET("/api/admin/v1/projects/{projectId}/order-directories/closed-days", {
          params: {
            path: { projectId },
            query: { ...query(rest), ...(q.from ? { from: q.from } : {}) },
          },
        }),
      ),
  });
}
