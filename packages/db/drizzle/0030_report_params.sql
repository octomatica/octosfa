-- Task 5.5 (ADR-0066 п. 2): the questions and the SKU attribute of the standard reports, chosen in
-- the project settings «Reports». Adds a column with a default; existing rows get `{}` (nothing
-- chosen yet). Rolling back is dropping the column.
ALTER TABLE "project" ADD COLUMN "report_params" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_report_params_object" CHECK (jsonb_typeof("project"."report_params") = 'object');