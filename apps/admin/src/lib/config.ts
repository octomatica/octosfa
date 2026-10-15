/**
 * Origin of the API. A build takes VITE_API_BASE_URL (unset: the page's own origin); the dev
 * server defaults to the local API of `pnpm --filter @sfa/api start`.
 */
export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.DEV ? "http://localhost:3000" : "");
