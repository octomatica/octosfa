import { defineConfig } from "drizzle-kit";

// `generate` only diffs src/schema.ts against drizzle/meta snapshots; it needs no database.
// Roles, grants and RLS are hand-written migrations: `pnpm db:generate --custom --name <name>`.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./drizzle",
});
