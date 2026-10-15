-- Grants and row-level security of the auth tables (ADR-0001, ADR-0002). Sensitive: change only in
-- a PR labelled `sensitive`.
--
-- device, auth_session and refresh_token belong to the global account (no tenant_id) and are used
-- only by the `auth` module through sfa_platform («работа с устройствами и refresh-токенами в
-- auth», ADR-0001). sfa_app gets nothing: listing and revoking devices in the admin is slice 3.
--
-- user: the operator commands of `auth` (first Platform admin, password reset — ADR-0002; adding
-- users to a project — ADR-0004) create accounts and set passwords through sfa_platform. Column
-- grants: sfa_platform cannot choose ids, rename users or make an existing user Platform admin.

ALTER TABLE "device" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "device" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_session" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "refresh_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "refresh_token" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

GRANT INSERT ("email", "name", "is_platform_admin", "password_hash") ON "user" TO sfa_platform;--> statement-breakpoint
GRANT UPDATE ("password_hash", "updated_at") ON "user" TO sfa_platform;--> statement-breakpoint
CREATE POLICY user_platform_insert ON "user" FOR INSERT TO sfa_platform WITH CHECK (true);--> statement-breakpoint
CREATE POLICY user_platform_update ON "user" FOR UPDATE TO sfa_platform
  USING (true) WITH CHECK (true);--> statement-breakpoint

GRANT SELECT, INSERT ON "device" TO sfa_platform;--> statement-breakpoint
GRANT UPDATE ("model", "os_version", "app_version", "updated_at") ON "device" TO sfa_platform;--> statement-breakpoint
CREATE POLICY device_platform ON "device" TO sfa_platform USING (true) WITH CHECK (true);--> statement-breakpoint

GRANT SELECT, INSERT ON "auth_session" TO sfa_platform;--> statement-breakpoint
GRANT UPDATE ("revoked_at") ON "auth_session" TO sfa_platform;--> statement-breakpoint
CREATE POLICY auth_session_platform ON "auth_session" TO sfa_platform
  USING (true) WITH CHECK (true);--> statement-breakpoint

GRANT SELECT, INSERT ON "refresh_token" TO sfa_platform;--> statement-breakpoint
GRANT UPDATE ("used_at") ON "refresh_token" TO sfa_platform;--> statement-breakpoint
CREATE POLICY refresh_token_platform ON "refresh_token" TO sfa_platform
  USING (true) WITH CHECK (true);
