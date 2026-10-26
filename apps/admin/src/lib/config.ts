/**
 * Origin of the API. A build takes VITE_API_BASE_URL (unset: the page's own origin); the dev
 * server defaults to the local API of `pnpm --filter @sfa/api start`.
 */
export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.DEV ? "http://localhost:3000" : "");

/**
 * Sentry of the admin (task 0.11), fixed at build time like the API address. No VITE_SENTRY_DSN:
 * reporting is off (local, tests, e2e).
 */
export const ERROR_REPORTING = import.meta.env.VITE_SENTRY_DSN
  ? {
      dsn: import.meta.env.VITE_SENTRY_DSN,
      environment: import.meta.env.VITE_SENTRY_ENVIRONMENT ?? "local",
      release: import.meta.env.VITE_SENTRY_RELEASE,
    }
  : undefined;

/**
 * Tiles of «Day map» (task L.6, ADR-0124 п. 13): Stadia Maps, authorized by the domain of the admin
 * (no key in the bundle; `localhost` passes without one). `VITE_MAP_TILES=none` builds without them
 * (e2e): the map is a grey plate with its marks and the list, and makes no request to Stadia.
 */
export const MAP_TILES: MapTiles | undefined =
  import.meta.env.VITE_MAP_TILES === "none" ? undefined : "stadia";

export type MapTiles = "stadia";
