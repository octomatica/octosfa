-- Slice 3 (task 3.1, ADR-0036): grants, row-level security and `change_seq` of the new tables, the
-- visit-plan link grant and the standard cancellation reasons. Sensitive: RLS policies and grants.
-- The only data written are the standard reasons of existing projects (new rows). Rolling back is
-- dropping the new tables and columns of 0017_slice3_tables.sql, which no code reads yet.
--
-- Every new table is project-level (ADR-0001 «Уровни контекста»): a row is visible and writable
-- only when both tenant_id and project_id match the transaction context. sfa_platform gets nothing
-- (ADR-0001: no access to project data tables).

-- change_seq (RFC-1 «Синхронизация вниз»), under the project lock of ADR-0019 п. 1 (0011): planned
-- visits reach devices through the `plans` stream (task 3.3). Rules and reasons stay on the server
-- (reasons go to devices whole, in `settings` of every pull).
CREATE TRIGGER visit_plan_change_seq BEFORE INSERT OR UPDATE ON "visit_plan"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint

-- Row-level security with FORCE on every new table.
ALTER TABLE "cancel_reason" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cancel_reason" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "visit_plan_rule" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "visit_plan_rule" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "visit_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "visit_plan" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- Reasons (project settings), plan rules and planned visits are deactivated, never deleted: visits
-- refer to reasons by key and to planned visits by id; rules assign outlets (ADR-0034 п. 2).
GRANT SELECT, INSERT, UPDATE ON "cancel_reason" TO sfa_app;--> statement-breakpoint
CREATE POLICY cancel_reason_app ON "cancel_reason" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "visit_plan_rule" TO sfa_app;--> statement-breakpoint
CREATE POLICY visit_plan_rule_app ON "visit_plan_rule" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "visit_plan" TO sfa_app;--> statement-breakpoint
CREATE POLICY visit_plan_app ON "visit_plan" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- The server links visits to the plan when the plan changes (ADR-0036 п. 1): only that column of a
-- received visit changes. Grants for corrections are decided by task 3.4.
GRANT UPDATE ("visit_plan_id") ON "visit" TO sfa_app;--> statement-breakpoint

-- Standard cancellation reasons (ADR-0034 п. 4) of every new project, whichever role creates it.
-- SECURITY DEFINER: runs as the schema owner, so sfa_platform needs no grant on cancel_reason.
CREATE FUNCTION sfa_add_default_cancel_reasons() RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
BEGIN
  INSERT INTO cancel_reason (tenant_id, project_id, key, name) VALUES
    (NEW.tenant_id, NEW.id, 'outlet_closed', 'Outlet closed'),
    (NEW.tenant_id, NEW.id, 'no_access', 'No access'),
    (NEW.tenant_id, NEW.id, 'started_by_mistake', 'Started by mistake');
  RETURN NULL;
END
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION sfa_add_default_cancel_reasons() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER project_default_cancel_reasons AFTER INSERT ON "project"
  FOR EACH ROW EXECUTE FUNCTION sfa_add_default_cancel_reasons();--> statement-breakpoint

-- Existing projects get the same reasons (runs as the owner, which bypasses RLS).
INSERT INTO "cancel_reason" (tenant_id, project_id, key, name)
SELECT p.tenant_id, p.id, r.key, r.name
  FROM "project" p
  CROSS JOIN (VALUES
    ('outlet_closed', 'Outlet closed'),
    ('no_access', 'No access'),
    ('started_by_mistake', 'Started by mistake')
  ) AS r (key, name)
ON CONFLICT (tenant_id, project_id, key) DO NOTHING;
