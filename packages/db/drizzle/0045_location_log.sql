-- Task L.2 (ADR-0124 п. 3, 8, 9): the lazy location log. `location_point` — a point each time the
-- app already asked for the location; the project gets the switch «Журнал координат» (off) and the
-- term of points in days (90, 7–365). A new table and new columns with defaults only: no data is
-- changed. Rolling back is dropping the table and the two columns; the API of the previous release
-- reads none of them.
CREATE TABLE "location_point" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"lat" double precision NOT NULL,
	"lon" double precision NOT NULL,
	"accuracy_m" real NOT NULL,
	"measured_at" timestamp with time zone NOT NULL,
	"clock_skew_ms" bigint NOT NULL,
	"visit_id" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "location_point_source" CHECK ("location_point"."source" IN ('visit_start', 'visit_finish', 'photo', 'task_photo', 'day_map')),
	CONSTRAINT "location_point_coordinates_range" CHECK ("location_point"."lat" BETWEEN -90 AND 90 AND "location_point"."lon" BETWEEN -180 AND 180),
	CONSTRAINT "location_point_accuracy" CHECK ("location_point"."accuracy_m" >= 0)
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "location_log_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "location_retention_days" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "location_point" ADD CONSTRAINT "location_point_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_point" ADD CONSTRAINT "location_point_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "location_point_user_idx" ON "location_point" USING btree ("project_id","user_id","measured_at");--> statement-breakpoint
CREATE INDEX "location_point_measured_idx" ON "location_point" USING btree ("project_id","measured_at");--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_location_retention_range" CHECK ("project"."location_retention_days" BETWEEN 7 AND 365);--> statement-breakpoint

-- Project-level like every table with client data (ADR-0001). The API inserts points of the
-- signed-in staff member and reads them for «Карта дня»; the retention job and erasure delete them.
-- A point never changes: no UPDATE. sfa_platform gets nothing.
ALTER TABLE "location_point" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "location_point" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "location_point" TO sfa_app;--> statement-breakpoint
CREATE POLICY location_point_app ON "location_point" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());
