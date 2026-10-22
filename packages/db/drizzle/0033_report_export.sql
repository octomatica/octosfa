-- Task 5.9 (ADR-0074): exports of reports to Excel and of photos to ZIP — table `report_export`,
-- its RLS and grants, and the function the worker finds its jobs with. Sensitive: RLS policy,
-- grants and a SECURITY DEFINER function. New objects only, no data is changed. Rolling back is
-- dropping `report_export_pending`, `report_export` and the types `report_export_kind`,
-- `report_export_status`; the API of the previous release reads none of them.

CREATE TYPE "public"."report_export_kind" AS ENUM('excel', 'zip');--> statement-breakpoint
CREATE TYPE "public"."report_export_status" AS ENUM('queued', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TABLE "report_export" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"kind" "report_export_kind" NOT NULL,
	"report_id" uuid,
	"title" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"job" jsonb NOT NULL,
	"status" "report_export_status" DEFAULT 'queued' NOT NULL,
	"done_count" integer DEFAULT 0 NOT NULL,
	"total_count" integer,
	"storage_key" text,
	"size_bytes" bigint,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"downloaded_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "report_export_excel_report" CHECK (("report_export"."kind" = 'excel') = ("report_export"."report_id" IS NOT NULL)),
	CONSTRAINT "report_export_done_file" CHECK (("report_export"."status" = 'done') = ("report_export"."storage_key" IS NOT NULL AND "report_export"."size_bytes" IS NOT NULL)),
	CONSTRAINT "report_export_failed_error" CHECK (("report_export"."status" = 'failed') = ("report_export"."error" IS NOT NULL)),
	CONSTRAINT "report_export_counts" CHECK ("report_export"."done_count" >= 0 AND "report_export"."attempts" >= 0),
	CONSTRAINT "report_export_job_object" CHECK (jsonb_typeof("report_export"."job") = 'object'),
	CONSTRAINT "report_export_expires" CHECK ("report_export"."expires_at" > "report_export"."created_at")
);
--> statement-breakpoint
ALTER TABLE "report_export" ADD CONSTRAINT "report_export_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_export" ADD CONSTRAINT "report_export_report_id_report_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."report"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_export" ADD CONSTRAINT "report_export_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "report_export_owner_idx" ON "report_export" USING btree ("project_id","created_by","created_at");--> statement-breakpoint
CREATE INDEX "report_export_pending_idx" ON "report_export" USING btree ("status","updated_at") WHERE "report_export"."status" IN ('queued', 'running');--> statement-breakpoint

-- Project-level like every table with client data (ADR-0001). The API creates exports and marks
-- the first download, the worker writes status, progress and the file — both as sfa_app with the
-- project context. Only these columns change: who asked, what and the query stay as written. Rows
-- are not deleted (the file goes by the bucket's lifecycle rule, ADR-0074 п. 6). sfa_platform gets
-- nothing.
ALTER TABLE "report_export" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "report_export" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT ON "report_export" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("status", "done_count", "total_count", "storage_key", "size_bytes", "error",
              "attempts", "updated_at", "started_at", "finished_at", "downloaded_at")
  ON "report_export" TO sfa_app;--> statement-breakpoint
CREATE POLICY report_export_app ON "report_export" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- Exports the worker has to run (ADR-0074 п. 3), oldest first: queued ones, and running ones whose
-- heartbeat is older than `stale_seconds` (the process or its Valkey job was lost). Expired ones
-- are left alone. Like rpt_outbox_pending_projects (0029): ids only, the worker then reads the
-- row with the context of its project.
CREATE FUNCTION report_export_pending(max_exports integer, stale_seconds integer)
  RETURNS TABLE (tenant_id uuid, project_id uuid, id uuid)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT e.tenant_id, e.project_id, e.id
      FROM report_export e
     WHERE e.status IN ('queued', 'running')
       AND (e.status = 'queued' OR e.updated_at < now() - make_interval(secs => stale_seconds))
       AND e.expires_at > now()
     ORDER BY e.created_at, e.id
     LIMIT max_exports
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION report_export_pending(integer, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION report_export_pending(integer, integer) TO sfa_app;
