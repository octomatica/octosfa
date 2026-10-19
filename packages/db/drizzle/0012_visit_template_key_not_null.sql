-- ADR-0017 п. 1, contract step after 0010 (issue #88): every visit names its template.
-- Sensitive: changes a constraint of existing rows. The API sets template_key on every visit it
-- accepts (task 1.7), so on the environments there should be no rows without it. A row from before
-- the column existed gets the only template of its config version (the same rule the visit card
-- used for such rows); a row whose version has no template or several cannot be filled without
-- guessing, so the migration stops with an error and changes nothing (one transaction).
-- Rolling back: ALTER TABLE "visit" ALTER COLUMN "template_key" DROP NOT NULL; filled keys stay.
UPDATE "visit" v
   SET "template_key" = cv."document" -> 'templates' -> 0 ->> 'key'
  FROM "config_version" cv
 WHERE v."template_key" IS NULL
   AND cv."project_id" = v."project_id"
   AND cv."version" = v."config_version"
   AND jsonb_typeof(cv."document" -> 'templates') = 'array'
   AND jsonb_array_length(cv."document" -> 'templates') = 1;--> statement-breakpoint
DO $$
DECLARE
  missing bigint;
BEGIN
  SELECT count(*) INTO missing FROM "visit" WHERE "template_key" IS NULL;
  IF missing > 0 THEN
    RAISE EXCEPTION '% visit(s) without template_key whose config version has no single template (issue #88)', missing
      USING ERRCODE = 'not_null_violation';
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "visit" ALTER COLUMN "template_key" SET NOT NULL;
