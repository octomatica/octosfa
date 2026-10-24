-- Task P.2 (#42, ADR-0116 п. 3, 4, 8): push tokens and notification settings on `device`, the queue
-- `push_outbox`. New nullable columns and a column with a default, a new table: no data is changed.
-- Rolling back is dropping the table, the type `push_kind` and the five columns; the API of the
-- previous release reads none of them.
CREATE TYPE "public"."push_kind" AS ENUM('task.assigned', 'chat.message', 'chat.announcement', 'sync');--> statement-breakpoint
CREATE TABLE "push_outbox" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "push_outbox_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" "push_kind" NOT NULL,
	"entity_id" uuid,
	"recipients" uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_outbox_entity" CHECK (("push_outbox"."kind" = 'sync') = ("push_outbox"."entity_id" IS NULL)),
	CONSTRAINT "push_outbox_recipients" CHECK (cardinality("push_outbox"."recipients") >= 1 AND array_position("push_outbox"."recipients", NULL) IS NULL)
);
--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "push_token" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "push_platform" "app_platform";--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "push_locale" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "push_token_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "push_prefs" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "push_outbox" ADD CONSTRAINT "push_outbox_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "push_outbox_created_idx" ON "push_outbox" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "push_outbox_project_idx" ON "push_outbox" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "device_push_token_unique" ON "device" USING btree ("push_token") WHERE "device"."push_token" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_push_token_fields" CHECK (("device"."push_token" IS NULL) = ("device"."push_platform" IS NULL) AND ("device"."push_token" IS NULL) = ("device"."push_locale" IS NULL) AND ("device"."push_token" IS NULL) = ("device"."push_token_updated_at" IS NULL));--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_push_locale" CHECK ("device"."push_locale" IN ('en', 'ru'));--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_push_token_length" CHECK (length("device"."push_token") BETWEEN 1 AND 4096);--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_push_prefs_object" CHECK (jsonb_typeof("device"."push_prefs") = 'object');--> statement-breakpoint

-- `device` is an `auth` table: only sfa_platform (the `auth` module) writes the push columns.
GRANT UPDATE ("push_token", "push_platform", "push_locale", "push_token_updated_at", "push_prefs")
  ON "device" TO sfa_platform;--> statement-breakpoint

-- Project-level like every table with client data (ADR-0001). Writers of events add rows in their
-- transaction (task P.4), the worker reads and deletes them (task P.3) — both as sfa_app with the
-- project context. Rows are not changed. sfa_platform gets nothing.
ALTER TABLE "push_outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "push_outbox" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "push_outbox" TO sfa_app;--> statement-breakpoint
CREATE POLICY push_outbox_app ON "push_outbox" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());
