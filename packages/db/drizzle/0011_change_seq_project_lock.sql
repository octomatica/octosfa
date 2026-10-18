-- ADR-0019 п. 1 (task 1.6): writes to the synchronisable tables of one project take their
-- change_seq one transaction after another. Sensitive: sync protocol. Only the function changes,
-- no data is touched; rolling back is the previous body of the function (0009_slice1_rls.sql).
--
-- Before nextval the trigger takes a transaction-level advisory lock on `change_seq:<project_id>`
-- of the row; it is held until commit (taking it again in the same transaction costs nothing).
-- So inside a project the order of change_seq is the order of commits: a transaction that has not
-- committed when a pull takes its snapshot gets numbers above every number that pull can see, and
-- the cursor «last change_seq given out» (RFC-1) never skips a row. Writers (outlet import,
-- assign/unassign) take the same lock as the first action of their transaction; the trigger is the
-- safety net. Keep the key in sync with `changeSeqLockKey` of `@sfa/db`.
CREATE OR REPLACE FUNCTION sfa_set_change_seq() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND to_jsonb(NEW) - 'change_seq' - 'updated_at' = to_jsonb(OLD) - 'change_seq' - 'updated_at'
  THEN
    NEW.change_seq := OLD.change_seq;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('change_seq:' || NEW.project_id::text, 0));
    NEW.change_seq := nextval('change_seq');
  END IF;
  RETURN NEW;
END
$$;
