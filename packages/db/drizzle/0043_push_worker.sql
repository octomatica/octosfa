-- Task P.3 (#42, ADR-0116 п. 3–5, ADR-0117): what the push worker needs besides the grants of
-- 0042. Sensitive: four SECURITY DEFINER functions for sfa_app and a trigger on push_outbox. No
-- data is written by the migration. Rolling back is dropping the trigger and the five functions;
-- the worker then finds nothing to send and the rows of push_outbox expire.
--
-- The worker reads and deletes push_outbox as sfa_app with the context of one project, like the
-- marts (ADR-0064), and has to learn which projects to look at without a context. Tokens live on
-- `device`, an `auth` table sfa_app cannot read: the worker gets them only through `push_devices`,
-- inside the context of a project and only for members of that project.

-- Projects with push events, oldest first: ids only, like rpt_outbox_pending_projects (0029).
CREATE FUNCTION push_outbox_pending_projects(max_projects integer)
  RETURNS TABLE (tenant_id uuid, project_id uuid)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT o.tenant_id, o.project_id
      FROM push_outbox o
     GROUP BY o.tenant_id, o.project_id
     ORDER BY min(o.id)
     LIMIT max_projects
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION push_outbox_pending_projects(integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION push_outbox_pending_projects(integer) TO sfa_app;--> statement-breakpoint

-- Wakes the worker (LISTEN push_outbox) when a writer commits an event, as rpt_outbox_notify does:
-- once per statement, no payload, delivered at commit and dropped on rollback.
CREATE FUNCTION push_outbox_notify() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM pg_notify('push_outbox', '');
  RETURN NULL;
END
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION push_outbox_notify() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER push_outbox_notify AFTER INSERT ON push_outbox
  FOR EACH STATEMENT EXECUTE FUNCTION push_outbox_notify();--> statement-breakpoint

-- Devices a push goes to (ADR-0116 п. 3): the token of every installation of the given users that
-- is not revoked, has a session that is not revoked, whose user is active and a member of the
-- project of the current context. No context — no rows. The settings of the device come along:
-- the sender skips a kind the device turned off (п. 8).
CREATE FUNCTION push_devices(user_ids uuid[])
  RETURNS TABLE (device_id uuid, user_id uuid, token text, platform app_platform, locale text,
                 prefs jsonb)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT d.id, d.user_id, d.push_token, d.push_platform, d.push_locale, d.push_prefs
      FROM device d
      JOIN "user" u ON u.id = d.user_id
     WHERE d.user_id = ANY(user_ids)
       AND d.push_token IS NOT NULL
       AND d.revoked_at IS NULL
       AND u.deactivated_at IS NULL
       AND EXISTS (SELECT 1 FROM auth_session s
                    WHERE s.device_id = d.id AND s.user_id = d.user_id AND s.revoked_at IS NULL)
       AND EXISTS (SELECT 1 FROM project_membership m
                    WHERE m.tenant_id = sfa_current_tenant_id()
                      AND m.project_id = sfa_current_project_id()
                      AND m.user_id = d.user_id)
     ORDER BY d.user_id, d.id
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION push_devices(uuid[]) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION push_devices(uuid[]) TO sfa_app;--> statement-breakpoint

-- FCM answered that the token is gone (UNREGISTERED, or a token it calls invalid): the token of
-- the device is cleared, the settings stay. Only while the device still has that very token — the
-- app may have sent a new one meanwhile. Returns whether a token was cleared.
CREATE FUNCTION push_token_unregistered(target_device uuid, sent_token text)
  RETURNS boolean
  LANGUAGE sql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    WITH cleared AS (
      UPDATE device
         SET push_token = NULL, push_platform = NULL, push_locale = NULL,
             push_token_updated_at = NULL
       WHERE id = target_device AND push_token = sent_token
      RETURNING 1
    )
    SELECT EXISTS (SELECT 1 FROM cleared)
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION push_token_unregistered(uuid, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION push_token_unregistered(uuid, text) TO sfa_app;--> statement-breakpoint

-- Retention (ADR-0116 п. 3): tokens the app has not saved for `max_age_days` days are cleared — the app
-- saves its token at every start, so such an installation is gone or unused. Returns how many.
CREATE FUNCTION push_tokens_expire(max_age_days integer)
  RETURNS integer
  LANGUAGE sql
  VOLATILE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    WITH cleared AS (
      UPDATE device
         SET push_token = NULL, push_platform = NULL, push_locale = NULL,
             push_token_updated_at = NULL
       WHERE push_token IS NOT NULL
         AND push_token_updated_at < now() - make_interval(days => max_age_days)
      RETURNING 1
    )
    SELECT count(*)::integer FROM cleared
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION push_tokens_expire(integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION push_tokens_expire(integer) TO sfa_app;
