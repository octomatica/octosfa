-- ADR-0003 (addendum): client names are unique ignoring case. Same index name as the old
-- constraint, so the API maps the violation the same way. Fails if the table already holds names
-- that differ only in case: none exist before staging (task 0.9).
ALTER TABLE "tenant" DROP CONSTRAINT "tenant_name_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_name_unique" ON "tenant" USING btree (lower("name"));