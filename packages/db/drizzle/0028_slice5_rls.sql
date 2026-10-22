-- Slice 5 (task 5.1, ADR-0062): partitions, grants and row-level security of the marts of schema
-- `rpt`, of `rpt_outbox` and `report`; the enqueue function for account changes made through
-- sfa_platform. Sensitive: RLS policies, grants and a SECURITY DEFINER function. No data is
-- written. Rolling back is dropping schema `rpt`, `rpt_outbox`, `report`, `rpt_event_kind` and
-- `rpt_enqueue_account_changed`, and restoring the body of `sfa_create_month_partitions` from
-- 0009_slice1_rls.sql; no code reads the marts yet.
--
-- Every new table is project-level (ADR-0001 «Уровни контекста»): a row is visible and writable
-- only when both tenant_id and project_id match the transaction context.

-- Partitions of tables in any schema, by the partition key of the parent (`local_date` of answer
-- and photo, `visit_date` of the facts). Same contract as in 0009: `<parent>_YYYY_MM` next to the
-- parent, RLS + FORCE, no grants, a month whose rows sit in the default partition is skipped.
CREATE OR REPLACE FUNCTION sfa_create_month_partitions(parent regclass, first_month date, months integer)
  RETURNS void
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  base text;
  nsp text;
  key text;
  month_start date;
  part text;
  occupied boolean;
BEGIN
  SELECT c.relname, n.nspname INTO base, nsp
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.oid = parent;
  SELECT a.attname INTO key
    FROM pg_partitioned_table pt
    JOIN pg_attribute a ON a.attrelid = pt.partrelid AND a.attnum = pt.partattrs[0]
   WHERE pt.partrelid = parent;
  IF key IS NULL THEN
    RAISE EXCEPTION '% is not partitioned by a column', parent;
  END IF;
  FOR i IN 0 .. months - 1 LOOP
    month_start := (date_trunc('month', first_month) + make_interval(months => i))::date;
    part := format('%s_%s', base, to_char(month_start, 'YYYY_MM'));
    CONTINUE WHEN to_regclass(format('%I.%I', nsp, part)) IS NOT NULL;
    IF to_regclass(format('%I.%I', nsp, base || '_default')) IS NOT NULL THEN
      EXECUTE format(
        'SELECT EXISTS (SELECT 1 FROM %I.%I WHERE %I >= %L AND %I < %L)',
        nsp, base || '_default', key, month_start, key, (month_start + interval '1 month')::date
      ) INTO occupied;
      IF occupied THEN
        RAISE WARNING 'partition % skipped: its rows are in %_default', part, base;
        CONTINUE;
      END IF;
    END IF;
    EXECUTE format(
      'CREATE TABLE %I.%I PARTITION OF %I.%I FOR VALUES FROM (%L) TO (%L)',
      nsp, part, nsp, base, month_start, (month_start + interval '1 month')::date
    );
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', nsp, part);
    EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY', nsp, part);
  END LOOP;
END
$$;--> statement-breakpoint
-- CREATE OR REPLACE keeps the grants of 0009 (none but the owner's); repeated for clarity.
REVOKE EXECUTE ON FUNCTION sfa_create_month_partitions(regclass, date, integer) FROM PUBLIC;--> statement-breakpoint

-- Default partitions and the months of slice 1 on (as for answer and photo); `db:migrate` keeps
-- creating the next twelve months (MONTHLY_PARTITIONED in src/migrate.ts).
CREATE TABLE "rpt"."fact_answer_default" PARTITION OF "rpt"."fact_answer" DEFAULT;--> statement-breakpoint
ALTER TABLE "rpt"."fact_answer_default" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rpt"."fact_answer_default" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "rpt"."fact_photo_default" PARTITION OF "rpt"."fact_photo" DEFAULT;--> statement-breakpoint
ALTER TABLE "rpt"."fact_photo_default" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rpt"."fact_photo_default" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
SELECT sfa_create_month_partitions('rpt.fact_answer', '2026-10-01', 15);--> statement-breakpoint
SELECT sfa_create_month_partitions('rpt.fact_photo', '2026-10-01', 15);--> statement-breakpoint

-- Marts: sfa_app reads them (compiler, task 5.4) and the worker writes them under the same role
-- with the project context of each event (Г3, task 5.2). sfa_platform gets nothing.
GRANT USAGE ON SCHEMA "rpt" TO sfa_app;--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['dim_outlet', 'dim_product', 'dim_user', 'fact_visit', 'fact_answer',
                           'fact_photo', 'fact_plan', 'fact_task'] LOOP
    EXECUTE format('ALTER TABLE rpt.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE rpt.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON rpt.%I TO sfa_app', t);
    EXECUTE format(
      'CREATE POLICY %I ON rpt.%I TO sfa_app
         USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
         WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())',
      t || '_app', t
    );
  END LOOP;
END
$$;--> statement-breakpoint

-- Queue of mart events (ADR-0062 п. 7): written by the writers of the working tables, read and
-- deleted by the worker; `FOR UPDATE SKIP LOCKED` needs UPDATE, only on the retry columns.
ALTER TABLE "rpt_outbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rpt_outbox" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "rpt_outbox" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("attempts", "last_error", "available_at") ON "rpt_outbox" TO sfa_app;--> statement-breakpoint
CREATE POLICY rpt_outbox_app ON "rpt_outbox" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- Reports (ADR-0062 п. 10): standard ones are created and updated from templates (task 5.5); own
-- reports and their deletion come with slice 6.
ALTER TABLE "report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "report" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "report" TO sfa_app;--> statement-breakpoint
CREATE POLICY report_app ON "report" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- ADR-0062 п. 9: the name and deactivation of an account are changed by sfa_platform without a
-- project context. In the same transaction this writes `member_changed` into every project the user
-- is a member of. SECURITY DEFINER: runs as the schema owner, so sfa_platform needs no grant on
-- rpt_outbox and sees no rows of it; only the user id goes into the payload.
CREATE FUNCTION rpt_enqueue_account_changed(account uuid) RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
DECLARE
  written integer;
BEGIN
  INSERT INTO rpt_outbox (tenant_id, project_id, kind, payload)
  SELECT m.tenant_id, m.project_id, 'member_changed', jsonb_build_object('user_ids', jsonb_build_array(account))
    FROM project_membership m
   WHERE m.user_id = account;
  GET DIAGNOSTICS written = ROW_COUNT;
  RETURN written;
END
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION rpt_enqueue_account_changed(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION rpt_enqueue_account_changed(uuid) TO sfa_platform;
