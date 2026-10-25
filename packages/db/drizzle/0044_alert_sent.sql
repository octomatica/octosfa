-- ADR-0122 (ADR-0092 п. 3): `alert_sent` — when the alerts job of the worker last sent each crossed
-- threshold of a project, so a worker restart does not send it again before its 6-hour window ends.
-- A new table: no data is changed. Rolling back is dropping the table; the worker of the previous
-- release does not read it.
CREATE TABLE "alert_sent" (
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"threshold" text NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	CONSTRAINT "alert_sent_pk" PRIMARY KEY("project_id","threshold"),
	CONSTRAINT "alert_sent_threshold" CHECK ("alert_sent"."threshold" ~ '^[a-z_]{1,64}$')
);
--> statement-breakpoint
ALTER TABLE "alert_sent" ADD CONSTRAINT "alert_sent_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint

-- Project-level like every table with client data (ADR-0001). The worker reads, upserts and
-- deletes rows as sfa_app with the project context; only `sent_at` of a row changes. sfa_platform
-- gets nothing.
ALTER TABLE "alert_sent" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "alert_sent" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "alert_sent" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("sent_at") ON "alert_sent" TO sfa_app;--> statement-breakpoint
CREATE POLICY alert_sent_app ON "alert_sent" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());
