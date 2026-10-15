-- Roles, grants and row-level security (ADR-0001). Sensitive: change only in a PR labelled `sensitive`.
--
-- sfa_app      main application role; sees only rows of the transaction context
--              (SET LOCAL app.tenant_id / app.project_id / app.user_id). No context -> no rows.
-- sfa_platform narrow role for cross-tenant operations; only the GRANTs and `TO sfa_platform`
--              policies below. Extending it is a sensitive change.
-- Migrations run as the schema owner sfa_owner (NOSUPERUSER, BYPASSRLS — ADR-0007); the
-- application never uses it.
--
-- Roles are created without LOGIN and without a password: the password is set per environment
-- from a secret (`pnpm db:migrate` with SFA_APP_DB_PASSWORD / SFA_PLATFORM_DB_PASSWORD).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sfa_app') THEN
    CREATE ROLE sfa_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sfa_platform') THEN
    CREATE ROLE sfa_platform NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  -- Roles are cluster-wide and may predate this database: refuse to build RLS on top of a role
  -- that would bypass it.
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname IN ('sfa_app', 'sfa_platform') AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'sfa_app and sfa_platform must be NOSUPERUSER and NOBYPASSRLS (ADR-0001)';
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO sfa_app, sfa_platform;
--> statement-breakpoint

-- Session context. `current_setting(..., true)` is NULL when the setting was never set and ''
-- after a SET LOCAL of an earlier transaction on the same pooled connection: both mean "no context".
CREATE FUNCTION sfa_current_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION sfa_current_project_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.project_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION sfa_current_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint

-- RLS with FORCE on every table: it applies to the table owner as well.
ALTER TABLE "tenant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tenant" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_membership" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_membership" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- tenant: sfa_app reads its own tenant only. Creating and listing tenants is a platform operation.
GRANT SELECT ON "tenant" TO sfa_app;--> statement-breakpoint
CREATE POLICY tenant_app ON "tenant" TO sfa_app
  USING (id = sfa_current_tenant_id())
  WITH CHECK (id = sfa_current_tenant_id());--> statement-breakpoint

-- project: tenant-level table, the tenant is enough (project list before a project is chosen).
GRANT SELECT, INSERT, UPDATE ON "project" TO sfa_app;--> statement-breakpoint
CREATE POLICY project_app ON "project" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id());--> statement-breakpoint

-- project_membership: tenant-level (ADR-0008), so that users of the client's projects are visible
-- (ADR-0001).
GRANT SELECT, INSERT, UPDATE, DELETE ON "project_membership" TO sfa_app;--> statement-breakpoint
CREATE POLICY project_membership_app ON "project_membership" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id());--> statement-breakpoint

-- user: global account. sfa_app sees the current user and members of the current tenant's projects.
GRANT SELECT ON "user" TO sfa_app;--> statement-breakpoint
CREATE POLICY user_app ON "user" FOR SELECT TO sfa_app
  USING (
    id = sfa_current_user_id()
    OR EXISTS (
      SELECT 1 FROM "project_membership" m
      WHERE m.user_id = "user".id AND m.tenant_id = sfa_current_tenant_id()
    )
  );--> statement-breakpoint

-- sfa_platform (ADR-0001): user and membership lookup at sign-in; list and create tenants and
-- projects. No UPDATE or DELETE anywhere, no access to project data tables.
GRANT SELECT, INSERT ON "tenant" TO sfa_platform;--> statement-breakpoint
CREATE POLICY tenant_platform_select ON "tenant" FOR SELECT TO sfa_platform USING (true);--> statement-breakpoint
CREATE POLICY tenant_platform_insert ON "tenant" FOR INSERT TO sfa_platform WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT ON "project" TO sfa_platform;--> statement-breakpoint
CREATE POLICY project_platform_select ON "project" FOR SELECT TO sfa_platform USING (true);--> statement-breakpoint
CREATE POLICY project_platform_insert ON "project" FOR INSERT TO sfa_platform WITH CHECK (true);--> statement-breakpoint
GRANT SELECT ON "user" TO sfa_platform;--> statement-breakpoint
CREATE POLICY user_platform_select ON "user" FOR SELECT TO sfa_platform USING (true);--> statement-breakpoint
GRANT SELECT ON "project_membership" TO sfa_platform;--> statement-breakpoint
CREATE POLICY project_membership_platform_select ON "project_membership" FOR SELECT TO sfa_platform
  USING (true);
