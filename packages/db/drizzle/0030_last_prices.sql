-- Task 5.12 (ADR-0068): stream `last_prices` — the mart `rpt.last_price` written by the worker and
-- synchronised to devices, the project flag `price_hint` and an index of `fact_answer` by outlet.
-- Sensitive: RLS policy, grants and the synchronisation protocol. New objects and a column with a
-- default only, no data is changed. Rolling back is dropping `rpt.last_price`,
-- `fact_answer_outlet_date_idx` and `project.price_hint`; the API of the previous release reads
-- none of them.

CREATE TABLE "rpt"."last_price" (
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"refreshed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"outlet_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"question_key" text NOT NULL,
	"value" numeric NOT NULL,
	"visit_date" date NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"change_seq" bigint DEFAULT nextval('change_seq') NOT NULL,
	CONSTRAINT "last_price_pk" PRIMARY KEY("project_id","outlet_id","product_id","question_key")
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "price_hint" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rpt"."last_price" ADD CONSTRAINT "last_price_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "last_price_project_change_seq_idx" ON "rpt"."last_price" USING btree ("project_id","change_seq");--> statement-breakpoint
CREATE INDEX "fact_answer_outlet_date_idx" ON "rpt"."fact_answer" USING btree ("outlet_id","visit_date");--> statement-breakpoint

-- change_seq (RFC-1 «Синхронизация вниз»), under the project lock of ADR-0019 п. 1 (0011): last
-- prices reach devices through stream `last_prices`. The worker writes a row only when it changes.
CREATE TRIGGER last_price_change_seq BEFORE INSERT OR UPDATE ON "rpt"."last_price"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint

-- Project-level like every mart (0028): the worker writes, pull reads, both as sfa_app with the
-- project context. Rows are never deleted (`active = false`), so no DELETE. sfa_platform gets nothing.
ALTER TABLE "rpt"."last_price" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rpt"."last_price" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "rpt"."last_price" TO sfa_app;--> statement-breakpoint
CREATE POLICY last_price_app ON "rpt"."last_price" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());
