-- Slice 5 (task 5.1, ADR-0062): the queue of mart events `rpt_outbox`, reports, and the marts of
-- schema `rpt`. Generated from src/schema.ts; `fact_answer` and `fact_photo` are partitioned by
-- month of `visit_date` (RFC-5 «Партиционирование»), which drizzle does not model, so PARTITION BY
-- is added by hand. Partitions, grants and RLS are in 0028_slice5_rls.sql. New tables only, no data
-- is changed.
CREATE SCHEMA "rpt";
--> statement-breakpoint
CREATE TYPE "public"."rpt_event_kind" AS ENUM('visit_accepted', 'photo_completed', 'plan_changed', 'task_changed', 'outlet_changed', 'product_changed', 'member_changed');--> statement-breakpoint
CREATE TABLE "rpt"."dim_outlet" (
	"outlet_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"external_code" text NOT NULL,
	"name" text NOT NULL,
	"address" text,
	"city" text,
	"region" text,
	"chain" text,
	"channel" text,
	"timezone" text NOT NULL,
	"latitude" double precision,
	"longitude" double precision,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"active" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rpt"."dim_product" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"external_code" text NOT NULL,
	"name" text NOT NULL,
	"brand" text,
	"category" text,
	"attributes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"active" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rpt"."dim_user" (
	"user_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"role" "membership_role" NOT NULL,
	"supervisor_id" uuid,
	"deactivated_at" timestamp with time zone,
	"is_member" boolean DEFAULT true NOT NULL,
	CONSTRAINT "dim_user_pk" PRIMARY KEY("project_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "rpt"."fact_answer" (
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"visit_id" uuid NOT NULL,
	"visit_date" date NOT NULL,
	"user_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"product_id" uuid,
	"question_key" text NOT NULL,
	"val_bool" boolean,
	"val_num" numeric,
	"val_text" text,
	"val_date_from" date,
	"val_date_to" date,
	"val_option" text
) PARTITION BY RANGE ("visit_date");
--> statement-breakpoint
CREATE TABLE "rpt"."fact_photo" (
	"photo_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"visit_id" uuid NOT NULL,
	"visit_date" date NOT NULL,
	"user_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"question_key" text,
	"task_id" uuid,
	"product_id" uuid,
	"source" "photo_source" NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	"old_photo" boolean DEFAULT false NOT NULL,
	"storage_key" text NOT NULL,
	"uploaded_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "fact_photo_pk" PRIMARY KEY("visit_date","photo_id"),
	CONSTRAINT "fact_photo_question_or_task" CHECK (num_nonnulls(question_key, task_id) = 1)
) PARTITION BY RANGE ("visit_date");
--> statement-breakpoint
CREATE TABLE "rpt"."fact_plan" (
	"plan_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"plan_date" date NOT NULL,
	"user_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"visit_id" uuid,
	"visit_status" "visit_status",
	CONSTRAINT "fact_plan_visit_status" CHECK (("rpt"."fact_plan"."visit_id" IS NULL) = ("rpt"."fact_plan"."visit_status" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "rpt"."fact_task" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"author_id" uuid NOT NULL,
	"assignee_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"created_date" date NOT NULL,
	"due_date" date NOT NULL,
	"status" "task_status" NOT NULL,
	"photo_required" boolean NOT NULL,
	"done_at" timestamp with time zone,
	"done_visit_id" uuid,
	"done_visit_date" date,
	"cancelled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "rpt"."fact_visit" (
	"visit_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"visit_date" date NOT NULL,
	"user_id" uuid NOT NULL,
	"supervisor_id" uuid,
	"outlet_id" uuid NOT NULL,
	"config_version" integer NOT NULL,
	"template_key" text NOT NULL,
	"visit_plan_id" uuid,
	"planned" boolean GENERATED ALWAYS AS (visit_plan_id IS NOT NULL) STORED NOT NULL,
	"status" "visit_status" NOT NULL,
	"cancel_reason_key" text,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"duration_seconds" integer,
	"distance_m" integer,
	"outside_geofence" boolean,
	"revision" integer NOT NULL,
	"corrected_at" timestamp with time zone,
	"corrected" boolean GENERATED ALWAYS AS (corrected_at IS NOT NULL) STORED NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	CONSTRAINT "fact_visit_status_stored" CHECK ("rpt"."fact_visit"."status" IN ('completed', 'cancelled')),
	CONSTRAINT "fact_visit_cancelled_has_reason" CHECK (("rpt"."fact_visit"."status" = 'cancelled') = ("rpt"."fact_visit"."cancel_reason_key" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"template_key" text,
	"views" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_project_template_unique" UNIQUE("project_id","template_key"),
	CONSTRAINT "report_views_array" CHECK (jsonb_typeof("report"."views") = 'array' AND jsonb_array_length("report"."views") BETWEEN 1 AND 3),
	CONSTRAINT "report_template_key_format" CHECK ("report"."template_key" ~ '^[a-z][a-z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE "rpt_outbox" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "rpt_outbox_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" "rpt_event_kind" NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rpt_outbox_payload_object" CHECK (jsonb_typeof("rpt_outbox"."payload") = 'object'),
	CONSTRAINT "rpt_outbox_attempts_not_negative" CHECK ("rpt_outbox"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "rpt"."dim_outlet" ADD CONSTRAINT "dim_outlet_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rpt"."dim_product" ADD CONSTRAINT "dim_product_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rpt"."dim_user" ADD CONSTRAINT "dim_user_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rpt"."fact_answer" ADD CONSTRAINT "fact_answer_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rpt"."fact_photo" ADD CONSTRAINT "fact_photo_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rpt"."fact_plan" ADD CONSTRAINT "fact_plan_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rpt"."fact_task" ADD CONSTRAINT "fact_task_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rpt"."fact_visit" ADD CONSTRAINT "fact_visit_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rpt_outbox" ADD CONSTRAINT "rpt_outbox_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dim_outlet_project_idx" ON "rpt"."dim_outlet" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "dim_outlet_attributes_idx" ON "rpt"."dim_outlet" USING gin ("attributes");--> statement-breakpoint
CREATE INDEX "dim_product_project_idx" ON "rpt"."dim_product" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "dim_product_attributes_idx" ON "rpt"."dim_product" USING gin ("attributes");--> statement-breakpoint
CREATE INDEX "dim_user_project_supervisor_idx" ON "rpt"."dim_user" USING btree ("project_id","supervisor_id");--> statement-breakpoint
CREATE INDEX "fact_answer_project_question_date_idx" ON "rpt"."fact_answer" USING btree ("project_id","question_key","visit_date");--> statement-breakpoint
CREATE INDEX "fact_answer_project_product_date_idx" ON "rpt"."fact_answer" USING btree ("project_id","product_id","visit_date");--> statement-breakpoint
CREATE INDEX "fact_answer_visit_idx" ON "rpt"."fact_answer" USING btree ("visit_id");--> statement-breakpoint
CREATE INDEX "fact_photo_project_date_idx" ON "rpt"."fact_photo" USING btree ("project_id","visit_date");--> statement-breakpoint
CREATE INDEX "fact_photo_visit_idx" ON "rpt"."fact_photo" USING btree ("visit_id");--> statement-breakpoint
CREATE INDEX "fact_plan_project_date_idx" ON "rpt"."fact_plan" USING btree ("project_id","plan_date");--> statement-breakpoint
CREATE INDEX "fact_plan_project_user_date_idx" ON "rpt"."fact_plan" USING btree ("project_id","user_id","plan_date");--> statement-breakpoint
CREATE INDEX "fact_plan_visit_idx" ON "rpt"."fact_plan" USING btree ("visit_id");--> statement-breakpoint
CREATE INDEX "fact_task_project_created_idx" ON "rpt"."fact_task" USING btree ("project_id","created_date");--> statement-breakpoint
CREATE INDEX "fact_task_project_due_idx" ON "rpt"."fact_task" USING btree ("project_id","due_date");--> statement-breakpoint
CREATE INDEX "fact_task_project_assignee_due_idx" ON "rpt"."fact_task" USING btree ("project_id","assignee_id","due_date");--> statement-breakpoint
CREATE INDEX "fact_visit_project_date_idx" ON "rpt"."fact_visit" USING btree ("project_id","visit_date");--> statement-breakpoint
CREATE INDEX "fact_visit_project_user_date_idx" ON "rpt"."fact_visit" USING btree ("project_id","user_id","visit_date");--> statement-breakpoint
CREATE INDEX "fact_visit_project_outlet_date_idx" ON "rpt"."fact_visit" USING btree ("project_id","outlet_id","visit_date");--> statement-breakpoint
CREATE INDEX "rpt_outbox_project_available_idx" ON "rpt_outbox" USING btree ("project_id","available_at","id");