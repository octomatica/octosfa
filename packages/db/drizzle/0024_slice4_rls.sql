-- Slice 4 (task 4.1, ADR-0050): grants, row-level security and `change_seq` of the new tables and
-- the task grant on photos. Sensitive: RLS policies and grants. No data is written. Rolling back is
-- revoking these grants and dropping the tables and columns of 0023_slice4_tables.sql, which no code
-- reads yet.
--
-- Both new tables are project-level (ADR-0001 «Уровни контекста»): a row is visible and writable
-- only when both tenant_id and project_id match the transaction context. The supervisor's subtree
-- is checked in code (ADR-0008, Г1). sfa_platform gets nothing.

-- change_seq (RFC-1 «Синхронизация вниз»), under the project lock of ADR-0019 п. 1 (0011): tasks
-- reach devices through the `tasks` stream (task 4.6). The sync state stays on the server.
CREATE TRIGGER visit_task_change_seq BEFORE INSERT OR UPDATE ON "visit_task"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint

ALTER TABLE "visit_task" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "visit_task" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_sync_state" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_sync_state" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- Tasks are never deleted (a cancellation is a status). Their author, assignee and outlet never
-- change (ADR-0049 п. 2): only the text, the due date, the photo flag, the status with its fields
-- and the example photo do.
GRANT SELECT, INSERT ON "visit_task" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("description", "due_date", "photo_required", "status", "done_at", "done_visit_id", "done_visit_local_date", "cancelled_at", "example_photo_id", "example_photo_storage_key", "example_photo_size_bytes", "example_photo_sha256", "example_photo_uploaded_at", "updated_at") ON "visit_task" TO sfa_app;--> statement-breakpoint
CREATE POLICY visit_task_app ON "visit_task" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- One row per user and project, upserted by every pull (task 4.8).
GRANT SELECT, INSERT, UPDATE ON "user_sync_state" TO sfa_app;--> statement-breakpoint
CREATE POLICY user_sync_state_app ON "user_sync_state" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- A correction (ADR-0040 п. 3) moves a photo between answers, now also into a task result.
GRANT UPDATE ("task_id") ON "photo" TO sfa_app;
