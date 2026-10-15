-- ADR-0003 (addendum): client names unique across the system and project names unique within a
-- client, both ignoring case. Same index names as the old constraints, so the API maps violations
-- the same way. Fails if the tables already hold names that differ only in case: none exist
-- before staging (task 0.9). No data is changed.
ALTER TABLE "project" DROP CONSTRAINT "project_tenant_name_unique";--> statement-breakpoint
ALTER TABLE "tenant" DROP CONSTRAINT "tenant_name_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "project_tenant_name_unique" ON "project" USING btree ("tenant_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_name_unique" ON "tenant" USING btree (lower("name"));