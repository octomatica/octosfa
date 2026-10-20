-- Project flag «Отметить остальные: есть на полке» for devices (task 2.6, ADR-0031 п. 8), generated
-- by drizzle-kit from src/schema.ts. Addition only: a new column with a default; existing rows get
-- false, no data is changed. sfa_app already has UPDATE on "project" (0001_rls.sql).
ALTER TABLE "project" ADD COLUMN "mark_rest_on_shelf" boolean DEFAULT false NOT NULL;