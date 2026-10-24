import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { helpFrontmatter } from "./help-frontmatter.ts";

export default defineConfig({
  plugins: [react(), helpFrontmatter()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["src/test-setup.ts"],
    // Heavy screen tests take ~1.5 s locally but hit 15 s on the shared CI runner while API and
    // worker Testcontainers suites run next to them (task 5.9 CI runs).
    testTimeout: 30_000,
    // Half the cores: the API and worker suites of the same `ts` job need the rest.
    maxWorkers: "50%",
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/test-setup.ts", "src/main.tsx"],
      reporter: ["text", "lcov"],
    },
  },
});
