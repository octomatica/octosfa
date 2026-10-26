// E2E of the admin (RFC-3 «Качество»): the built admin against the API and Postgres of
// e2e/global-setup.ts. Run: `pnpm --filter @sfa/admin e2e` (needs Docker).
import { defineConfig, devices } from "@playwright/test";
import { ADMIN_PORT, ADMIN_URL, API_URL, MINIO_PORT } from "./e2e/env";

/** A Chromium other than Playwright's own (e.g. a preinstalled one); unset — Playwright's. */
const executablePath = process.env.E2E_CHROMIUM_PATH;

export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  // One stack, shared state (the clients created by S0-1): one worker, no retries.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: ADMIN_URL,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    // Specs read English texts: the interface follows the browser's language (ADR-0094).
    locale: "en-US",
    launchOptions: {
      // Photo links are signed for MinIO as the API sees it (`minio:9000`): the browser reaches it
      // on the host port of the run.
      args: [`--host-resolver-rules=MAP minio 127.0.0.1:${MINIO_PORT}`],
      ...(executablePath ? { executablePath } : {}),
    },
  },
  webServer: {
    // The production build, pointed at the API of the run (cross-origin, as in environments).
    command: `pnpm build && pnpm preview --port ${ADMIN_PORT}`,
    // No map tiles: «Day map» makes no request to Stadia Maps from CI (ADR-0124 п. 13).
    env: { VITE_API_BASE_URL: API_URL, VITE_MAP_TILES: "none" },
    url: ADMIN_URL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
