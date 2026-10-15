/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the API (`https://api.sfa.octomatica.io`). Unset in a build: the same origin. */
  readonly VITE_API_BASE_URL?: string;
}
