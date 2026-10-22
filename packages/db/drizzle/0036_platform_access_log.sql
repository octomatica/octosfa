-- Task 7.3 (ADR-0085): journal of Platform admin access to client data — table
-- `platform_access_log`, its RLS and grants. Sensitive: RLS policies and grants. New objects only, no
-- data is changed. Rolling back is dropping `platform_access_log`; the API of the previous release
-- does not know it.

CREATE TABLE "platform_access_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"request_key" uuid NOT NULL,
	"request_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid,
	"method" text NOT NULL,
	"route" text NOT NULL,
	"status" smallint,
	CONSTRAINT "platform_access_log_request_unique" UNIQUE NULLS NOT DISTINCT("request_key","tenant_id","project_id"),
	CONSTRAINT "platform_access_log_status" CHECK ("platform_access_log"."status" BETWEEN 100 AND 599)
);
--> statement-breakpoint
ALTER TABLE "platform_access_log" ADD CONSTRAINT "platform_access_log_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_access_log_at_idx" ON "platform_access_log" USING btree ("at","id");--> statement-breakpoint
CREATE INDEX "platform_access_log_tenant_at_idx" ON "platform_access_log" USING btree ("tenant_id","at");--> statement-breakpoint
CREATE INDEX "platform_access_log_user_at_idx" ON "platform_access_log" USING btree ("user_id","at");--> statement-breakpoint

-- Not a table of one client: a journal over all of them, so no tenant filter on reading. RLS with
-- FORCE still decides who does what (ADR-0001):
-- - sfa_app only appends, in the transaction of the access and only for the client and project of
--   that transaction's context; it reads nothing, so a bug in a module cannot read the journal;
-- - sfa_platform reads it (the Access log page of Platform admin), sets the status of the response
--   once, and deletes only rows older than 24 months (ACCESS_LOG_RETENTION_MONTHS).
-- Nothing else changes a row.
ALTER TABLE "platform_access_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "platform_access_log" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- Column grant: the time and the status are not the API's to choose (a row «from the past» would be
-- cleaned up at once, a status set in advance would never be corrected).
GRANT INSERT ("request_key", "request_id", "user_id", "tenant_id", "project_id", "method", "route")
  ON "platform_access_log" TO sfa_app;--> statement-breakpoint
CREATE POLICY platform_access_log_app_insert ON "platform_access_log" FOR INSERT TO sfa_app
  WITH CHECK (tenant_id = sfa_current_tenant_id()
              AND project_id IS NOT DISTINCT FROM sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, DELETE ON "platform_access_log" TO sfa_platform;--> statement-breakpoint
GRANT UPDATE ("status") ON "platform_access_log" TO sfa_platform;--> statement-breakpoint
CREATE POLICY platform_access_log_platform_select ON "platform_access_log" FOR SELECT TO sfa_platform
  USING (true);--> statement-breakpoint
CREATE POLICY platform_access_log_platform_status ON "platform_access_log" FOR UPDATE TO sfa_platform
  USING (status IS NULL)
  WITH CHECK (status IS NOT NULL);--> statement-breakpoint
CREATE POLICY platform_access_log_platform_retention ON "platform_access_log" FOR DELETE TO sfa_platform
  USING (at < now() - interval '24 months');
