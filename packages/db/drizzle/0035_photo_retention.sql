-- Task 7.4 (ADR-0086): photo retention. The worker deletes the file of a photo (and of a task's
-- example photo) after `expires_at` and marks the row; rows are never deleted, so visits and reports
-- keep their counts. It also deletes old rows of service tables (exports, upload rejections).
-- Adds columns, partial indexes and checks; the only data written is `example_photo_expires_at` of
-- uploaded example photos (upload time + the project's retention, as the API computed it on the
-- fly before). Rolling back is dropping the columns, the index and the grants.
ALTER TABLE "photo" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "visit_task" ADD COLUMN "example_photo_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "visit_task" ADD COLUMN "example_photo_deleted_at" timestamp with time zone;--> statement-breakpoint
UPDATE "visit_task" t
   SET "example_photo_expires_at" = t."example_photo_uploaded_at"
       + make_interval(months => p."photo_retention_months")
  FROM "project" p
 WHERE p."id" = t."project_id" AND t."example_photo_uploaded_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "photo_retention_idx" ON "photo" USING btree ("project_id","expires_at") WHERE "expires_at" IS NOT NULL AND "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "photo_deleted_idx" ON "photo" USING btree ("project_id") WHERE "deleted_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "photo" ADD CONSTRAINT "photo_deleted_uploaded" CHECK ("deleted_at" IS NULL OR "upload_status" = 'uploaded');--> statement-breakpoint
ALTER TABLE "visit_task" ADD CONSTRAINT "visit_task_example_photo_retention" CHECK (("visit_task"."example_photo_expires_at" IS NULL OR "visit_task"."example_photo_uploaded_at" IS NOT NULL)
        AND ("visit_task"."example_photo_deleted_at" IS NULL OR "visit_task"."example_photo_expires_at" IS NOT NULL));--> statement-breakpoint
-- The worker writes as sfa_app with the project's context (ADR-0064): it marks deleted files and
-- removes service rows past their term; the API moves `expires_at` when the retention changes.
GRANT UPDATE ("deleted_at") ON "photo" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("example_photo_expires_at", "example_photo_deleted_at") ON "visit_task" TO sfa_app;--> statement-breakpoint
GRANT DELETE ON "report_export" TO sfa_app;--> statement-breakpoint
GRANT DELETE ON "visit_rejection" TO sfa_app;
