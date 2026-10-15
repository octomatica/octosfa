-- Representative rows for gate 6 (migrations on top of a non-empty `main` schema) and for the
-- isolation tests. Two tenants, A and B, each with a project, a member and a membership; one user
-- without memberships. Runs as the schema owner on the schema of the same commit.
-- Rule: every new table with client data gets rows for both tenants here in the same PR.
INSERT INTO "tenant" (id, name) VALUES
  ('0a000000-0000-4000-8000-000000000001', 'Gate tenant A'),
  ('0b000000-0000-4000-8000-000000000001', 'Gate tenant B');

INSERT INTO "project" (id, tenant_id, name, timezone) VALUES
  ('0a000000-0000-4000-8000-000000000002', '0a000000-0000-4000-8000-000000000001', 'Gate project', 'Europe/Warsaw'),
  ('0b000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000001', 'Gate project', 'Europe/Berlin');

INSERT INTO "user" (id, email, name, is_platform_admin) VALUES
  ('0a000000-0000-4000-8000-000000000003', 'member.a@example.test', 'Member A', false),
  ('0b000000-0000-4000-8000-000000000003', 'member.b@example.test', 'Member B', false),
  ('0c000000-0000-4000-8000-000000000003', 'admin@example.test', 'Platform admin', true);

INSERT INTO "project_membership" (id, tenant_id, project_id, user_id, role) VALUES
  ('0a000000-0000-4000-8000-000000000004', '0a000000-0000-4000-8000-000000000001', '0a000000-0000-4000-8000-000000000002', '0a000000-0000-4000-8000-000000000003', 'field_worker'),
  ('0b000000-0000-4000-8000-000000000004', '0b000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000003', 'project_admin');

-- Global auth tables (no tenant): a mobile session of member A with one exchanged and one live
-- refresh token, and an admin browser session of the Platform admin.
INSERT INTO "device" (id, user_id, client_device_id, model, os_version, app_version) VALUES
  ('0a000000-0000-4000-8000-000000000005', '0a000000-0000-4000-8000-000000000003', 'gate-device-a', 'Galaxy A15', 'Android 14', '0.1.0');

INSERT INTO "auth_session" (id, user_id, app, device_id) VALUES
  ('0a000000-0000-4000-8000-000000000006', '0a000000-0000-4000-8000-000000000003', 'mobile', '0a000000-0000-4000-8000-000000000005'),
  ('0c000000-0000-4000-8000-000000000006', '0c000000-0000-4000-8000-000000000003', 'admin', NULL);

INSERT INTO "refresh_token" (session_id, token_hash, expires_at, used_at) VALUES
  ('0a000000-0000-4000-8000-000000000006', 'gate-hash-a-1', now() + interval '30 days', now()),
  ('0a000000-0000-4000-8000-000000000006', 'gate-hash-a-2', now() + interval '30 days', NULL),
  ('0c000000-0000-4000-8000-000000000006', 'gate-hash-admin', now() + interval '30 days', NULL);
