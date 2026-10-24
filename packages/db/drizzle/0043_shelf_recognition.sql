-- Shelf recognition (RFC-6, ADR-0113): the project's monthly photo limit, recognition rules and the
-- results of photo questions in visits, their RLS and grants. Sensitive: RLS policies and grants.
-- New objects and a column with a default only, no data is changed; the limit is 0 (off) for every
-- project. Rolling back is dropping `shelf_recognition`, `recognition_rule`, the type
-- `shelf_recognition_status` and the column `project.recognition_monthly_photo_limit`; the API of
-- the previous release reads none of them.

CREATE TYPE "public"."shelf_recognition_status" AS ENUM('queued', 'ok', 'partial', 'bad_photo', 'failed', 'over_limit');--> statement-breakpoint
CREATE TABLE "recognition_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"question_keys" text[] NOT NULL,
	"category" text,
	"competitor_brands" text[] DEFAULT '{}'::text[] NOT NULL,
	"active_from" date NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recognition_rule_tenant_project_id_unique" UNIQUE("tenant_id","project_id","id"),
	CONSTRAINT "recognition_rule_question_keys" CHECK (cardinality("recognition_rule"."question_keys") BETWEEN 1 AND 20 AND array_position("recognition_rule"."question_keys", NULL) IS NULL),
	CONSTRAINT "recognition_rule_competitors" CHECK (cardinality("recognition_rule"."competitor_brands") <= 50),
	CONSTRAINT "recognition_rule_category" CHECK ("recognition_rule"."category" IS NULL OR length("recognition_rule"."category") BETWEEN 1 AND 200),
	CONSTRAINT "recognition_rule_version" CHECK ("recognition_rule"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "shelf_recognition" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"visit_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"question_key" text NOT NULL,
	"rule_id" uuid NOT NULL,
	"rule_version" integer NOT NULL,
	"status" "shelf_recognition_status" NOT NULL,
	"request" jsonb NOT NULL,
	"skipped_photos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"charged_photos" integer DEFAULT 0 NOT NULL,
	"result" jsonb,
	"provider" text,
	"model" text,
	"prompt_version" text,
	"provider_ticket" text,
	"poll_after" timestamp with time zone,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "shelf_recognition_visit_question_unique" UNIQUE("visit_id","question_key"),
	CONSTRAINT "shelf_recognition_result_counted" CHECK (("shelf_recognition"."result" IS NOT NULL) = ("shelf_recognition"."status" IN ('ok', 'partial', 'bad_photo'))),
	CONSTRAINT "shelf_recognition_failed_error" CHECK (("shelf_recognition"."status" = 'failed') = ("shelf_recognition"."error" IS NOT NULL)),
	CONSTRAINT "shelf_recognition_finished" CHECK (("shelf_recognition"."status" = 'queued') = ("shelf_recognition"."finished_at" IS NULL)),
	CONSTRAINT "shelf_recognition_ticket_queued" CHECK ("shelf_recognition"."provider_ticket" IS NULL OR "shelf_recognition"."status" = 'queued'),
	CONSTRAINT "shelf_recognition_counts" CHECK ("shelf_recognition"."charged_photos" >= 0 AND "shelf_recognition"."attempts" >= 0),
	CONSTRAINT "shelf_recognition_request_object" CHECK (jsonb_typeof("shelf_recognition"."request") = 'object'),
	CONSTRAINT "shelf_recognition_skipped_array" CHECK (jsonb_typeof("shelf_recognition"."skipped_photos") = 'array')
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "recognition_monthly_photo_limit" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "recognition_rule" ADD CONSTRAINT "recognition_rule_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shelf_recognition" ADD CONSTRAINT "shelf_recognition_visit_fk" FOREIGN KEY ("tenant_id","project_id","visit_id","local_date") REFERENCES "public"."visit"("tenant_id","project_id","id","local_date") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shelf_recognition" ADD CONSTRAINT "shelf_recognition_rule_fk" FOREIGN KEY ("tenant_id","project_id","rule_id") REFERENCES "public"."recognition_rule"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shelf_recognition_project_created_idx" ON "shelf_recognition" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "shelf_recognition_queued_idx" ON "shelf_recognition" USING btree ("project_id","updated_at") WHERE "shelf_recognition"."status" = 'queued';--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_recognition_limit_range" CHECK ("project"."recognition_monthly_photo_limit" BETWEEN 0 AND 10000000);--> statement-breakpoint

-- Project-level like every table with client data (ADR-0001). Rules are written by the API of the
-- project settings (next task) and read by the worker; they are deactivated, never deleted. Results
-- are written only by the worker, as sfa_app with the project context: what was asked, for which
-- visit and by which rule stays as written; rows are deleted only with the project's data
-- (ADR-0091). sfa_platform gets nothing: the limit is a column of `project` it already reads.
ALTER TABLE "recognition_rule" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "recognition_rule" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "recognition_rule" TO sfa_app;--> statement-breakpoint
CREATE POLICY recognition_rule_app ON "recognition_rule" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "shelf_recognition" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shelf_recognition" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT ON "shelf_recognition" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("status", "skipped_photos", "charged_photos", "result", "provider", "model",
              "prompt_version", "provider_ticket", "poll_after", "error", "attempts", "updated_at",
              "finished_at")
  ON "shelf_recognition" TO sfa_app;--> statement-breakpoint
CREATE POLICY shelf_recognition_app ON "shelf_recognition" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());
