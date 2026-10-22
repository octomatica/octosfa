-- Task 5.2 (ADR-0064): what the mart worker needs besides the grants of 0028. Sensitive: two
-- SECURITY DEFINER functions for sfa_app and a trigger on rpt_outbox. No data is written. Rolling
-- back is dropping the trigger and the three functions; the worker then sees no projects to process.
--
-- The worker writes the marts as sfa_app with the context of one project (Г3), but has to learn
-- which projects to work on without a context, where RLS shows it no rows. The two functions below
-- return ids only — never a payload, a name or any other column — and nothing else bypasses RLS.

-- Projects with events due now, oldest first (Г2): the worker then opens a transaction with the
-- context of each of them and claims its events FOR UPDATE SKIP LOCKED.
CREATE FUNCTION rpt_outbox_pending_projects(max_projects integer)
  RETURNS TABLE (tenant_id uuid, project_id uuid)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT o.tenant_id, o.project_id
      FROM rpt_outbox o
     WHERE o.available_at <= now()
     GROUP BY o.tenant_id, o.project_id
     ORDER BY min(o.id)
     LIMIT max_projects
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION rpt_outbox_pending_projects(integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION rpt_outbox_pending_projects(integer) TO sfa_app;--> statement-breakpoint

-- Tenant of one project, or every project (`rebuild-reports --project <id>` / `--all`, and the
-- first filling of empty marts when the worker starts): the context a rebuild runs with.
CREATE FUNCTION rpt_project_contexts(only_project uuid)
  RETURNS TABLE (tenant_id uuid, project_id uuid)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT p.tenant_id, p.id
      FROM project p
     WHERE only_project IS NULL OR p.id = only_project
     ORDER BY p.created_at, p.id
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION rpt_project_contexts(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION rpt_project_contexts(uuid) TO sfa_app;--> statement-breakpoint

-- Wakes the worker (LISTEN rpt_outbox) when a writer commits an event, instead of waiting for the
-- next 5-second poll. Once per statement, no payload: the worker reads the table, the channel only
-- says «look now». Postgres delivers it at commit and drops it on rollback.
CREATE FUNCTION rpt_outbox_notify() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM pg_notify('rpt_outbox', '');
  RETURN NULL;
END
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION rpt_outbox_notify() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER rpt_outbox_notify AFTER INSERT ON rpt_outbox
  FOR EACH STATEMENT EXECUTE FUNCTION rpt_outbox_notify();
