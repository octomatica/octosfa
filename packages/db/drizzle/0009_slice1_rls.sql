-- Slice 1 (task 1.3): grants, row-level security, `change_seq`, immutable config versions and
-- monthly partitions of `answer` and `photo`. Sensitive: change only in a PR labelled `sensitive`.
-- New objects only, no data is changed.
--
-- Every new table is project-level (ADR-0001 «Уровни контекста»): a row is visible and writable
-- only when both tenant_id and project_id match the transaction context. sfa_platform gets nothing
-- (ADR-0001: no access to project data tables).

-- The current version of a project must be one of its own versions. Hand-written because drizzle
-- cannot type the project ↔ config_version cycle. Every project has NULL here before this
-- migration, so validation finds nothing.
ALTER TABLE "project" ADD CONSTRAINT "project_current_config_version_fk"
  FOREIGN KEY ("id", "current_config_version_id")
  REFERENCES "config_version" ("project_id", "id");--> statement-breakpoint

-- change_seq (RFC-1 «Синхронизация вниз»): taken from the shared sequence on every insert and on
-- every update that changes the row. An update that leaves the row as it was (a repeated import of
-- the same file) keeps the old value, so devices do not download unchanged rows again. Whatever
-- value the caller passes is ignored.
CREATE FUNCTION sfa_set_change_seq() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND to_jsonb(NEW) - 'change_seq' - 'updated_at' = to_jsonb(OLD) - 'change_seq' - 'updated_at'
  THEN
    NEW.change_seq := OLD.change_seq;
  ELSE
    NEW.change_seq := nextval('change_seq');
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER outlet_change_seq BEFORE INSERT OR UPDATE ON "outlet"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
CREATE TRIGGER assignment_change_seq BEFORE INSERT OR UPDATE ON "assignment"
  FOR EACH ROW EXECUTE FUNCTION sfa_set_change_seq();--> statement-breakpoint
-- The trigger runs as the caller: sfa_app needs nextval() on the sequence.
GRANT USAGE ON SEQUENCE "change_seq" TO sfa_app;--> statement-breakpoint

-- config_version is immutable (RFC-0 «Версионирование»), for every role including the owner:
-- sfa_app has no UPDATE/DELETE grant, and this trigger stops everyone else. Deleting a client's
-- data later (retention, slice 7) has to drop the trigger in its own reviewed migration.
CREATE FUNCTION sfa_reject_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  RAISE EXCEPTION '% is immutable', TG_TABLE_NAME USING ERRCODE = 'object_not_in_prerequisite_state';
END
$$;--> statement-breakpoint
CREATE TRIGGER config_version_immutable BEFORE UPDATE OR DELETE ON "config_version"
  FOR EACH ROW EXECUTE FUNCTION sfa_reject_change();--> statement-breakpoint
CREATE TRIGGER config_version_no_truncate BEFORE TRUNCATE ON "config_version"
  FOR EACH STATEMENT EXECUTE FUNCTION sfa_reject_change();--> statement-breakpoint

-- Monthly partitions of answer and photo (RFC-0 «Масштаб»), by month of local_date.
-- sfa_create_month_partitions(parent, first_month, months) creates the missing partitions
-- `<parent>_YYYY_MM` with RLS + FORCE. Partitions get no grants: the application reaches rows
-- only through the parent, whose policies apply. A month whose rows already sit in the default
-- partition is skipped with a warning (Postgres would refuse to create it); such rows stay
-- readable through the parent.
CREATE FUNCTION sfa_create_month_partitions(parent regclass, first_month date, months integer)
  RETURNS void
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
DECLARE
  base text := (SELECT relname FROM pg_class WHERE oid = parent);
  month_start date;
  part text;
  occupied boolean;
BEGIN
  FOR i IN 0 .. months - 1 LOOP
    month_start := (date_trunc('month', first_month) + make_interval(months => i))::date;
    part := format('%s_%s', base, to_char(month_start, 'YYYY_MM'));
    CONTINUE WHEN to_regclass(quote_ident(part)) IS NOT NULL;
    IF to_regclass(quote_ident(base || '_default')) IS NOT NULL THEN
      EXECUTE format(
        'SELECT EXISTS (SELECT 1 FROM %I WHERE local_date >= %L AND local_date < %L)',
        base || '_default', month_start, (month_start + interval '1 month')::date
      ) INTO occupied;
      IF occupied THEN
        RAISE WARNING 'partition % skipped: its rows are in %_default', part, base;
        CONTINUE;
      END IF;
    END IF;
    EXECUTE format(
      'CREATE TABLE %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L)',
      part, base, month_start, (month_start + interval '1 month')::date
    );
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', part);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', part);
  END LOOP;
END
$$;--> statement-breakpoint
-- Only the owner (migrations, `db:migrate`) creates partitions.
REVOKE EXECUTE ON FUNCTION sfa_create_month_partitions(regclass, date, integer) FROM PUBLIC;--> statement-breakpoint

-- Default partitions: a visit dated outside the created months (a device with a wrong clock) is
-- still accepted.
CREATE TABLE "answer_default" PARTITION OF "answer" DEFAULT;--> statement-breakpoint
ALTER TABLE "answer_default" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "answer_default" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "photo_default" PARTITION OF "photo" DEFAULT;--> statement-breakpoint
ALTER TABLE "photo_default" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "photo_default" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- October 2026 (start of slice 1) through December 2027; `db:migrate` keeps creating the next
-- twelve months on every deploy (ensureMonthPartitions in src/migrate.ts).
SELECT sfa_create_month_partitions('answer', '2026-10-01', 15);--> statement-breakpoint
SELECT sfa_create_month_partitions('photo', '2026-10-01', 15);--> statement-breakpoint

-- Row-level security with FORCE on every new table.
ALTER TABLE "outlet" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outlet" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outlet_attribute" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outlet_attribute" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assignment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "assignment" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "config_version" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "config_version" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "visit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "visit" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "answer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "answer" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "photo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "photo" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- Catalog (modules `catalog`, `sync`): imported and updated, never deleted — deactivated (RFC-0).
GRANT SELECT, INSERT, UPDATE ON "outlet" TO sfa_app;--> statement-breakpoint
CREATE POLICY outlet_app ON "outlet" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "outlet_attribute" TO sfa_app;--> statement-breakpoint
CREATE POLICY outlet_attribute_app ON "outlet_attribute" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "assignment" TO sfa_app;--> statement-breakpoint
CREATE POLICY assignment_app ON "assignment" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- Config versions (module `config`): published and read, never changed.
GRANT SELECT, INSERT ON "config_version" TO sfa_app;--> statement-breakpoint
CREATE POLICY config_version_app ON "config_version" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- Visits and answers (module `visits`): received and read. Corrections (slice 3) will need their
-- own grants.
GRANT SELECT, INSERT ON "visit" TO sfa_app;--> statement-breakpoint
CREATE POLICY visit_app ON "visit" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT ON "answer" TO sfa_app;--> statement-breakpoint
CREATE POLICY answer_app ON "answer" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- Photos: metadata arrive with the visit; `complete` (RFC-1 «Фото») only marks the upload.
GRANT SELECT, INSERT ON "photo" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("upload_status", "size_bytes", "sha256", "uploaded_at", "expires_at") ON "photo" TO sfa_app;--> statement-breakpoint
CREATE POLICY photo_app ON "photo" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());
