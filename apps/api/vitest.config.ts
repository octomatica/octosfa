import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // main.test.ts starts a Postgres container (Testcontainers).
    testTimeout: 30_000,
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // server.ts is the process entry point (signals, exit code); main.test.ts runs it as a
      // child process, which v8 coverage of the test run does not see.
      exclude: ["src/**/*.test.ts", "src/server.ts"],
      reporter: ["text", "lcov"],
    },
  },
});
