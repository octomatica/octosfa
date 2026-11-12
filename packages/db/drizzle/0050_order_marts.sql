-- Task O.16 (ADR-0140): the marts of orders `rpt.fact_order` and `rpt.fact_order_line` and the
-- event kind `order_accepted` of `rpt_outbox`. New objects only, no data is changed: the worker
-- fills the marts from `sales_order` when it starts (orders accepted before this release) and on
-- each event. Grants and RLS are those of every mart (0028): project level, sfa_app reads and
-- writes with the project context, sfa_platform gets nothing. Rolling back is dropping the two
-- tables; the enum value stays (Postgres cannot drop one) and the API of the previous release
-- never writes it.
ALTER TYPE "public"."rpt_event_kind" ADD VALUE 'order_accepted';--> statement-breakpoint
CREATE TABLE "rpt"."fact_order" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_date" date NOT NULL,
	"number" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"supervisor_id" uuid,
	"outlet_id" uuid NOT NULL,
	"visit_id" uuid,
	"accepted_at" timestamp with time zone NOT NULL,
	"currency" text NOT NULL,
	"line_count" integer NOT NULL,
	"total_quantity" integer NOT NULL,
	"total_sum" numeric(18, 4) NOT NULL,
	"total_vat" numeric(18, 4) NOT NULL,
	"total_weight_kg" numeric(12, 3) NOT NULL,
	"prices_changed" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rpt"."fact_order_line" (
	"order_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"order_date" date NOT NULL,
	"number" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"supervisor_id" uuid,
	"outlet_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"line_sum" numeric(18, 4) NOT NULL,
	"vat" numeric(18, 4) NOT NULL,
	"weight_kg" numeric(12, 3) NOT NULL,
	CONSTRAINT "fact_order_line_pk" PRIMARY KEY("order_id","position")
);
--> statement-breakpoint
ALTER TABLE "rpt"."fact_order" ADD CONSTRAINT "fact_order_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rpt"."fact_order_line" ADD CONSTRAINT "fact_order_line_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fact_order_project_date_idx" ON "rpt"."fact_order" USING btree ("project_id","order_date");--> statement-breakpoint
CREATE INDEX "fact_order_project_user_date_idx" ON "rpt"."fact_order" USING btree ("project_id","user_id","order_date");--> statement-breakpoint
CREATE INDEX "fact_order_project_outlet_date_idx" ON "rpt"."fact_order" USING btree ("project_id","outlet_id","order_date");--> statement-breakpoint
CREATE INDEX "fact_order_line_project_date_idx" ON "rpt"."fact_order_line" USING btree ("project_id","order_date");--> statement-breakpoint
CREATE INDEX "fact_order_line_project_product_date_idx" ON "rpt"."fact_order_line" USING btree ("project_id","product_id","order_date");--> statement-breakpoint

-- Project-level like every mart (0028): the worker writes, the compiler reads, both as sfa_app.
ALTER TABLE "rpt"."fact_order" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rpt"."fact_order" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "rpt"."fact_order" TO sfa_app;--> statement-breakpoint
CREATE POLICY fact_order_app ON "rpt"."fact_order" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
ALTER TABLE "rpt"."fact_order_line" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rpt"."fact_order_line" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "rpt"."fact_order_line" TO sfa_app;--> statement-breakpoint
CREATE POLICY fact_order_line_app ON "rpt"."fact_order_line" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());
