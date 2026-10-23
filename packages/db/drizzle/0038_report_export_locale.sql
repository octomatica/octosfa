-- Task R.5 (ADR-0094 п. 8): the language of an export, set by the API from its request; the worker
-- writes its own texts of the file in it. A new column only: existing rows get `en`, as they were
-- written. sfa_app inserts it (table grant), never updates it. Rolling back is dropping the column.
ALTER TABLE "report_export" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "report_export" ADD CONSTRAINT "report_export_locale" CHECK ("report_export"."locale" IN ('en', 'ru'));