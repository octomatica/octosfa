/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the API (`https://api.sfa.octomatica.io`). Unset in a build: the same origin. */
  readonly VITE_API_BASE_URL?: string;
  /** Sentry project of the admin; unset — error reporting is off. */
  readonly VITE_SENTRY_DSN?: string;
  /** `staging`, `production`; unset — `local`. */
  readonly VITE_SENTRY_ENVIRONMENT?: string;
  /** Version of the build (commit sha). */
  readonly VITE_SENTRY_RELEASE?: string;
  /** `none` — «Day map» without tiles (e2e); unset — Stadia Maps (ADR-0124 п. 13). */
  readonly VITE_MAP_TILES?: string;
}
