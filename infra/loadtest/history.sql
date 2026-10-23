-- History of a load-test project (task 7.14, ADR-0093): a year of planned and made visits with
-- photos and the last months of answers, written straight into the working tables by SQL, and the
-- marts of those days with the same statements as the worker's refresh (apps/worker/src/marts/
-- refresh.ts): `rebuild-reports` would give the same rows (the worker's test compares them), only
-- day by day in one session, hours at the scale of RFC-0.
--
-- The project is the one `loadtest-setup` made: the demo template (`demo/visit-template.json`), the
-- lists `main_matrix` and `focus_sku`, weekly plan rules of every field worker. The rules are
-- applied to the past as if they had always been there; their `valid_from` is not looked at.
-- Values follow the demo visits (ADR-0077): ~7 % of planned visits missed, ~4 % cancelled, shelf
-- price around the SKU's `rrp`, promo in a third of the visits of hyper- and supermarkets.
-- Everything is derived from the ids, so a rerun over the same days adds nothing.
--
-- Run as the schema owner (sfa_owner, BYPASSRLS) or, on the throwaway stand, as the superuser:
-- then the foreign keys and triggers of the bulk rows are not checked (`session_replication_role`),
-- which the rows satisfy by construction. Outside a transaction; `parts` sessions in parallel, each
-- with its `part` (0 … parts − 1), take every parts-th month; the month partitions must exist first
-- (run.sh creates them, a single session makes them itself):
--   psql "$URL" -v project=<uuid> -v until=2026-10-21 -v visit_days=365 -v answer_days=92 \
--        -v part=0 -v parts=1 -f infra/loadtest/history.sql
-- `until` is the last day of the history (inclusive); visits cover `visit_days` days up to it,
-- answers the last `answer_days` of them.
\set ON_ERROR_STOP on

SELECT set_config('loadtest.project', :'project', false),
       set_config('loadtest.until', :'until', false),
       set_config('loadtest.visit_days', :'visit_days', false),
       set_config('loadtest.answer_days', :'answer_days', false),
       set_config('loadtest.part', :'part', false),
       set_config('loadtest.parts', :'parts', false);

-- A number in [0, 1) from a key: the same key gives the same number in every run.
CREATE FUNCTION pg_temp.rnd(key text) RETURNS double precision
  LANGUAGE sql IMMUTABLE
  AS $$ SELECT (hashtextextended(key, 7) & 281474976710655)::double precision / 281474976710656 $$;

-- Id derived from a key: md5 with the version (4) and variant bits of RFC 9562, as the API's
-- schemas check them in responses.
CREATE FUNCTION pg_temp.uid(key text) RETURNS uuid
  LANGUAGE sql IMMUTABLE
  AS $$ SELECT (substr(h, 1, 12) || '4' || substr(h, 14, 3) || '8' || substr(h, 18))::uuid FROM md5(key) h $$;

-- Month partitions of the past days first: rows of a month without one would land in `*_default`,
-- and `sfa_create_month_partitions` never makes that month afterwards. Existing ones are skipped.
DO $$
DECLARE
  last date := current_setting('loadtest.until')::date;
  first date := last - current_setting('loadtest.visit_days')::int + 1;
  months int := (extract(year FROM last) * 12 + extract(month FROM last))::int
              - (extract(year FROM first) * 12 + extract(month FROM first))::int + 1;
BEGIN
  PERFORM sfa_create_month_partitions('answer', first, months);
  PERFORM sfa_create_month_partitions('photo', first, months);
  PERFORM sfa_create_month_partitions('rpt.fact_answer', first, months);
  PERFORM sfa_create_month_partitions('rpt.fact_photo', first, months);
END
$$;

-- Month by month, each in its own transaction: plan, visits, answers, photos.
DO $$
DECLARE
  p uuid := current_setting('loadtest.project')::uuid;
  last date := current_setting('loadtest.until')::date;
  first date := last - current_setting('loadtest.visit_days')::int + 1;
  answers_from date := last - current_setting('loadtest.answer_days')::int + 1;
  t uuid;
  cv int;
  matrix uuid;
  focus uuid;
  m date;
  m_from date;
  m_to date;
  i int := 0;
  part int := current_setting('loadtest.part')::int;
  parts int := current_setting('loadtest.parts')::int;
  fast boolean := (SELECT rolsuper FROM pg_roles WHERE rolname = current_user);
  n bigint;
BEGIN
  SELECT tenant_id INTO t FROM project WHERE id = p;
  IF t IS NULL THEN
    RAISE EXCEPTION 'no project %', p;
  END IF;
  SELECT max(version) INTO cv FROM config_version WHERE project_id = p;
  IF cv IS NULL THEN
    RAISE EXCEPTION 'project % has no published visit config', p;
  END IF;
  SELECT id INTO matrix FROM product_list WHERE project_id = p AND key = 'main_matrix';
  SELECT id INTO focus FROM product_list WHERE project_id = p AND key = 'focus_sku';
  IF matrix IS NULL OR focus IS NULL THEN
    RAISE EXCEPTION 'project % has no lists main_matrix and focus_sku', p;
  END IF;

  m := date_trunc('month', first)::date;
  WHILE m <= last LOOP
    m_from := greatest(m, first);
    m_to := least((m + interval '1 month')::date - 1, last);
    i := i + 1;
    IF (i - 1) % parts <> part THEN
      m := (m + interval '1 month')::date;
      CONTINUE;
    END IF;
    -- Superuser on the stand: no foreign-key and trigger checks of the bulk rows (this transaction).
    -- visit_plan keeps its trigger: its change_seq is set by it.

    -- Planned visits: every active weekly rule on its weekdays (weeks counted from valid_from).
    INSERT INTO visit_plan (id, tenant_id, project_id, user_id, outlet_id, plan_date, rule_id,
                            template_key, position)
    SELECT pg_temp.uid('lt-plan|' || r.id || '|' || d::date), t, p, r.user_id, r.outlet_id, d::date,
           r.id, r.template_key, r.position
      FROM visit_plan_rule r
     CROSS JOIN generate_series(m_from, m_to, interval '1 day') d
     WHERE r.project_id = p AND r.active AND r.weekdays IS NOT NULL
       AND extract(isodow FROM d)::smallint = ANY (r.weekdays)
       AND (((d::date - date_trunc('week', r.valid_from)::date) / 7) % r.cycle_weeks + r.cycle_weeks)
           % r.cycle_weeks = 0
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE NOTICE '% plans: %', to_char(m, 'YYYY-MM'), n;
    IF fast THEN
      PERFORM set_config('session_replication_role', 'replica', true);
    END IF;

    -- Visits of the plan: ~7 % missed, ~4 % cancelled, the rest completed in the order of the day
    -- from 08:00 and sent in the evening sync (19:00–21:00 of the outlet's zone).
    INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                       status, started_at, finished_at, local_date, device_time, received_at,
                       content_hash, visit_plan_id, cancel_reason_key, cancelled_at,
                       duration_seconds, distance_m, outside_geofence)
    SELECT s.id, t, p, s.user_id, s.outlet_id, cv, s.template_key, s.status, s.started_at,
           CASE WHEN s.status = 'completed' THEN s.started_at + s.minutes * interval '1 minute' END,
           s.plan_date, s.received_at, s.received_at, md5(s.id::text), s.plan_id,
           CASE WHEN s.status = 'cancelled'
                THEN (ARRAY['outlet_closed', 'no_access'])[1 + (s.fate * 100)::int % 2] END,
           CASE WHEN s.status = 'cancelled' THEN s.started_at + interval '3 minutes' END,
           CASE WHEN s.status = 'completed' THEN s.minutes * 60 END,
           CASE WHEN s.has_point THEN s.distance END,
           CASE WHEN s.has_point THEN s.distance > 100 END
      FROM (
        SELECT pg_temp.uid('lt-visit|' || vp.id) AS id, vp.id AS plan_id, vp.user_id, vp.outlet_id,
               vp.plan_date, pg_temp.rnd('fate|' || vp.id) AS fate,
               CASE WHEN pg_temp.rnd('fate|' || vp.id) < 0.11 THEN 'cancelled'::visit_status
                    ELSE 'completed'::visit_status END AS status,
               CASE WHEN o.attributes ->> 'Format' IN ('Hypermarket', 'Supermarket')
                         AND pg_temp.rnd('template|' || vp.id) < 0.15
                    THEN 'focus_check' ELSE 'merch_visit' END AS template_key,
               CASE WHEN o.attributes ->> 'Format' IN ('Hypermarket', 'Supermarket')
                         AND pg_temp.rnd('template|' || vp.id) < 0.15
                    THEN 5 + (pg_temp.rnd('minutes|' || vp.id) * 10)::int
                    ELSE 15 + (pg_temp.rnd('minutes|' || vp.id) * 30)::int END AS minutes,
               (vp.plan_date + time '08:00'
                 + (coalesce(vp.position, 1) - 1) * interval '45 minutes'
                 + pg_temp.rnd('start|' || vp.id) * interval '20 minutes') AT TIME ZONE o.timezone
                 AS started_at,
               (vp.plan_date + time '19:00' + pg_temp.rnd('sync|' || vp.id) * interval '2 hours')
                 AT TIME ZONE o.timezone AS received_at,
               o.latitude IS NOT NULL AS has_point,
               CASE WHEN pg_temp.rnd('geofence|' || vp.id) < 0.05
                    THEN 150 + (pg_temp.rnd('distance|' || vp.id) * 250)::int
                    ELSE 5 + (pg_temp.rnd('distance|' || vp.id) * 35)::int END AS distance
          FROM visit_plan vp
          JOIN outlet o ON o.id = vp.outlet_id
         WHERE vp.project_id = p AND vp.active AND vp.plan_date BETWEEN m_from AND m_to
           AND pg_temp.rnd('fate|' || vp.id) >= 0.07
      ) s
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE NOTICE '% visits: %', to_char(m, 'YYYY-MM'), n;

    -- Photos of completed visits: shelf before (1–2) and after (1–2), POS when present (~60 %).
    INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, question_key, storage_key,
                       taken_at, source, upload_status, size_bytes, sha256, uploaded_at, expires_at)
    SELECT f.id, t, p, f.visit_id, f.local_date, f.question_key,
           p || '/' || to_char(f.local_date, 'YYYY/MM') || '/' || f.visit_id || '/' || f.id || '.jpg',
           f.taken_at, 'camera', 'uploaded', 200000 + (pg_temp.rnd('size|' || f.id) * 200000)::int,
           md5(f.id::text) || md5(f.id::text || '|'), f.received_at + interval '10 minutes',
           -- Past the twelve months of the history: retention leaves the test's photos alone.
           f.received_at + interval '13 months'
      FROM (
        SELECT pg_temp.uid('lt-photo|' || v.id || '|' || q.key || '|' || q.n) AS id, v.id AS visit_id,
               v.local_date, q.key AS question_key, v.received_at,
               CASE WHEN q.key = 'shelf_photo_after' THEN v.finished_at - interval '2 minutes'
                    ELSE v.started_at + interval '2 minutes' END AS taken_at
          FROM visit v
         CROSS JOIN LATERAL (
           VALUES ('shelf_photo_before', 1, true),
                  ('shelf_photo_before', 2, pg_temp.rnd('before2|' || v.id) < 0.5),
                  ('pos_photo', 1, pg_temp.rnd('pos|' || v.id) < 0.6),
                  ('shelf_photo_after', 1, true),
                  ('shelf_photo_after', 2, pg_temp.rnd('after2|' || v.id) < 0.3)
         ) AS q(key, n, taken)
         WHERE v.project_id = p AND v.local_date BETWEEN m_from AND m_to
           AND v.status = 'completed' AND v.template_key = 'merch_visit' AND q.taken
      ) f
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE NOTICE '% photos: %', to_char(m, 'YYYY-MM'), n;

    IF m_to >= answers_from THEN
      -- Answers of the visit blocks of `merch_visit`; conditions as in the template: POS types only
      -- with POS, promo period and price only with a promo.
      INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, value)
      SELECT t, p, v.id, v.local_date, a.key, a.value
        FROM visit v
        JOIN outlet o ON o.id = v.outlet_id
       CROSS JOIN LATERAL (
         SELECT pg_temp.rnd('pos|' || v.id) < 0.6 AS pos,
                o.attributes ->> 'Format' IN ('Hypermarket', 'Supermarket')
                  AND pg_temp.rnd('promo|' || v.id) < 0.35 AS promo,
                (pg_temp.rnd('promo_from|' || v.id) * 10)::int AS promo_from
       ) f
       CROSS JOIN LATERAL (
         VALUES
           ('planogram_compliant', to_jsonb(pg_temp.rnd('planogram|' || v.id) < 0.8), true),
           ('shelf_share', to_jsonb(round(15 + pg_temp.rnd('share|' || v.id) * 45)), true),
           ('shelf_condition',
            to_jsonb((ARRAY['good', 'good', 'good', 'gaps', 'messy'])
                     [1 + (pg_temp.rnd('condition|' || v.id) * 5)::int % 5]), true),
           ('pos_materials_present', to_jsonb(f.pos), true),
           ('pos_types',
            CASE WHEN pg_temp.rnd('pos_types|' || v.id) < 0.5 THEN '["wobbler"]'::jsonb
                 ELSE '["shelf_strip", "poster"]'::jsonb END, f.pos),
           ('promo_running', to_jsonb(f.promo), true),
           ('promo_period',
            jsonb_build_object('from', v.local_date - f.promo_from,
                               'to', v.local_date - f.promo_from + 6
                                     + (pg_temp.rnd('promo_to|' || v.id) * 21)::int), f.promo),
           ('promo_price', to_jsonb(to_char(2 + pg_temp.rnd('promo_price|' || v.id) * 10, 'FM9990.00')),
            f.promo),
           ('comment', to_jsonb('Shelf refilled'::text), pg_temp.rnd('comment|' || v.id) < 0.1)
       ) AS a(key, value, shown)
       WHERE v.project_id = p AND v.local_date BETWEEN greatest(m_from, answers_from) AND m_to
         AND v.status = 'completed' AND v.template_key = 'merch_visit' AND a.shown
      ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS n = ROW_COUNT;
      RAISE NOTICE '% answers of visit blocks: %', to_char(m, 'YYYY-MM'), n;

      -- Per SKU: the outlet's assortment of `main_matrix` (merch_visit) or the static `focus_sku`
      -- (focus_check). On the shelf ~90 %: price around rrp, facings, expiry of dairy; else a reason.
      INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, product_id, value)
      SELECT t, p, s.visit_id, s.local_date, a.key, s.product_id, a.value
        FROM (
          SELECT v.id AS visit_id, v.local_date, v.template_key, pr.id AS product_id, pr.category,
                 coalesce(nullif(pr.attributes ->> 'rrp', '')::numeric, 5) AS rrp,
                 pg_temp.rnd('shelf|' || v.id || '|' || pr.id) < 0.9 AS on_shelf,
                 pg_temp.rnd('sku|' || v.id || '|' || pr.id) AS r
            FROM visit v
            JOIN outlet_assortment oa ON oa.outlet_id = v.outlet_id AND oa.list_id = matrix
                                     AND oa.active
            JOIN product pr ON pr.id = oa.product_id
           WHERE v.project_id = p AND v.local_date BETWEEN greatest(m_from, answers_from) AND m_to
             AND v.status = 'completed' AND v.template_key = 'merch_visit'
          UNION ALL
          SELECT v.id, v.local_date, v.template_key, pr.id, pr.category,
                 coalesce(nullif(pr.attributes ->> 'rrp', '')::numeric, 5),
                 pg_temp.rnd('shelf|' || v.id || '|' || pr.id) < 0.9,
                 pg_temp.rnd('sku|' || v.id || '|' || pr.id)
            FROM visit v
            JOIN product_list_item li ON li.list_id = focus AND li.active
            JOIN product pr ON pr.id = li.product_id
           WHERE v.project_id = p AND v.local_date BETWEEN greatest(m_from, answers_from) AND m_to
             AND v.status = 'completed' AND v.template_key = 'focus_check'
        ) s
       CROSS JOIN LATERAL (
         VALUES
           ('on_shelf', to_jsonb(s.on_shelf), true),
           ('shelf_price', to_jsonb(to_char(s.rrp * (0.97 + s.r * 0.06), 'FM9990.00')), s.on_shelf),
           ('facings', to_jsonb(1 + (s.r * 8)::int),
            s.on_shelf AND s.template_key = 'merch_visit'),
           ('nearest_expiry', to_jsonb(s.local_date + 10 + (s.r * 50)::int),
            s.on_shelf AND s.template_key = 'merch_visit' AND s.category = 'Dairy'),
           ('oos_reason',
            to_jsonb((ARRAY['no_stock', 'no_stock', 'in_stockroom', 'not_ordered', 'delisted'])
                     [1 + (s.r * 5)::int % 5]),
            NOT s.on_shelf AND s.template_key = 'merch_visit')
       ) AS a(key, value, shown)
       WHERE a.shown
      ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS n = ROW_COUNT;
      RAISE NOTICE '% answers per SKU: %', to_char(m, 'YYYY-MM'), n;

      -- A photo question's answer is the list of its photo ids, as the API stores it.
      INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, value)
      SELECT t, p, ph.visit_id, ph.local_date, ph.question_key, jsonb_agg(ph.id ORDER BY ph.id)
        FROM photo ph
       WHERE ph.project_id = p AND ph.local_date BETWEEN greatest(m_from, answers_from) AND m_to
       GROUP BY ph.visit_id, ph.local_date, ph.question_key
      ON CONFLICT DO NOTHING;
    END IF;

    -- Marts of the month, as refreshVisits and refreshPlans of the worker write them.
    DELETE FROM rpt.fact_answer WHERE project_id = p AND visit_date BETWEEN m_from AND m_to;
    DELETE FROM rpt.fact_visit WHERE project_id = p AND visit_date BETWEEN m_from AND m_to;
    DELETE FROM rpt.fact_photo WHERE project_id = p AND visit_date BETWEEN m_from AND m_to;
    DELETE FROM rpt.fact_plan WHERE project_id = p AND plan_date BETWEEN m_from AND m_to;
    INSERT INTO rpt.fact_visit (visit_id, tenant_id, project_id, visit_date, user_id, supervisor_id,
      outlet_id, config_version, template_key, visit_plan_id, status, cancel_reason_key, started_at,
      finished_at, duration_seconds, distance_m, outside_geofence, revision, corrected_at, received_at)
    SELECT v.id, v.tenant_id, v.project_id, v.local_date, v.user_id, mb.supervisor_id, v.outlet_id,
           v.config_version, v.template_key, v.visit_plan_id, v.status, v.cancel_reason_key,
           v.started_at, v.finished_at, v.duration_seconds, v.distance_m, v.outside_geofence,
           v.revision, v.corrected_at, v.received_at
      FROM visit v
      LEFT JOIN project_membership mb ON mb.project_id = v.project_id AND mb.user_id = v.user_id
     WHERE v.project_id = p AND v.local_date BETWEEN m_from AND m_to
       AND v.status IN ('completed', 'cancelled');
    INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id,
      product_id, question_key, val_bool, val_num, val_text, val_date_from, val_date_to, val_option)
    SELECT a.tenant_id, a.project_id, v.id, v.local_date, v.user_id, v.outlet_id, a.product_id,
           a.question_key,
           CASE WHEN qt.type = 'boolean' THEN a.value::boolean END,
           CASE WHEN qt.type IN ('number', 'money') THEN (a.value #>> '{}')::numeric END,
           CASE WHEN qt.type = 'text' THEN a.value #>> '{}' END,
           CASE qt.type WHEN 'date' THEN (a.value #>> '{}')::date
                        WHEN 'daterange' THEN (a.value ->> 'from')::date END,
           CASE qt.type WHEN 'date' THEN (a.value #>> '{}')::date
                        WHEN 'daterange' THEN (a.value ->> 'to')::date END,
           CASE qt.type WHEN 'select' THEN a.value #>> '{}' WHEN 'multiselect' THEN o.option END
      FROM visit v
      JOIN answer a ON a.visit_id = v.id AND a.local_date = v.local_date
      JOIN (
        SELECT DISTINCT cv.version, q ->> 'key' AS key, q ->> 'type' AS type
          FROM config_version cv
         CROSS JOIN LATERAL jsonb_path_query(cv.document, '$.templates[*].blocks[*].questions[*]') q
         WHERE cv.project_id = p
      ) qt ON qt.version = v.config_version AND qt.key = a.question_key
     CROSS JOIN LATERAL jsonb_array_elements_text(
             CASE WHEN qt.type = 'multiselect' THEN a.value ELSE '[null]'::jsonb END) AS o(option)
     WHERE v.project_id = p AND v.local_date BETWEEN m_from AND m_to
       AND v.status IN ('completed', 'cancelled') AND qt.type <> 'photo';
    INSERT INTO rpt.fact_photo (photo_id, tenant_id, project_id, visit_id, visit_date, user_id,
      outlet_id, question_key, task_id, product_id, source, taken_at, old_photo, storage_key,
      uploaded_at, deleted_at, thumb_at, sha256_mismatch)
    SELECT ph.id, ph.tenant_id, ph.project_id, v.id, v.local_date, v.user_id, v.outlet_id,
           ph.question_key, ph.task_id, ph.product_id, ph.source, ph.taken_at,
           (ph.taken_at AT TIME ZONE o.timezone)::date < v.local_date, ph.storage_key,
           ph.uploaded_at, ph.deleted_at, NULL, false
      FROM visit v
      JOIN photo ph ON ph.visit_id = v.id AND ph.local_date = v.local_date
      JOIN outlet o ON o.id = v.outlet_id
     WHERE v.project_id = p AND v.local_date BETWEEN m_from AND m_to
       AND v.status IN ('completed', 'cancelled')
       AND ph.upload_status = 'uploaded' AND ph.removed_at IS NULL;
    INSERT INTO rpt.fact_plan (plan_id, tenant_id, project_id, plan_date, user_id, outlet_id,
      visit_id, visit_status)
    SELECT vp.id, vp.tenant_id, vp.project_id, vp.plan_date, vp.user_id, vp.outlet_id, lv.id,
           lv.status
      FROM visit_plan vp
      LEFT JOIN LATERAL (
        SELECT v.id, v.status
          FROM visit v
         WHERE v.visit_plan_id = vp.id AND v.status IN ('completed', 'cancelled')
         ORDER BY v.status = 'cancelled', v.received_at DESC, v.id
         LIMIT 1
      ) lv ON true
     WHERE vp.project_id = p AND vp.active AND vp.plan_date BETWEEN m_from AND m_to;
    RAISE NOTICE '% marts written', to_char(m, 'YYYY-MM');

    COMMIT;
    m := (m + interval '1 month')::date;
  END LOOP;
END
$$;

-- run.sh analyzes once after all the parts.
