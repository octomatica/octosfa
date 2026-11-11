-- Task O.5 (RFC-7 «Справочники: загрузка», «Права и безопасность», ADR-0133): the API key of a
-- project for a connector — table `project_api_key`, its RLS and grants, the lookup of a key by its
-- hash without a context — and the rows of such requests in the access log (`api_key_id`, a
-- nullable `user_id`). Sensitive: authentication, RLS policies, grants and a SECURITY DEFINER
-- function. New objects and a relaxed NOT NULL only; no existing data is changed. Rolling back:
-- first revoke every key (connectors stop at once); the API of the previous release writes
-- `user_id` as before, but its GET /access-log fails (500) while the journal has rows of keys
-- (`user` was required). Dropping those rows loses audit records: the owner decides; only then can
-- the function, `project_api_key`, the two columns and the checks be dropped (ADR-0133).
CREATE TABLE "project_api_key" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"key_hash" "bytea" NOT NULL,
	"prefix" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "project_api_key_hash_unique" UNIQUE("key_hash"),
	CONSTRAINT "project_api_key_hash_length" CHECK (octet_length("project_api_key"."key_hash") = 32),
	CONSTRAINT "project_api_key_prefix_length" CHECK (char_length("project_api_key"."prefix") BETWEEN 4 AND 16)
);
--> statement-breakpoint
ALTER TABLE "platform_access_log" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_access_log" ADD COLUMN "api_key_id" uuid;--> statement-breakpoint
ALTER TABLE "platform_access_log" ADD COLUMN "api_key_prefix" text;--> statement-breakpoint
ALTER TABLE "project_api_key" ADD CONSTRAINT "project_api_key_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_api_key" ADD CONSTRAINT "project_api_key_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_api_key_live_unique" ON "project_api_key" USING btree ("project_id") WHERE "project_api_key"."revoked_at" IS NULL;--> statement-breakpoint
ALTER TABLE "platform_access_log" ADD CONSTRAINT "platform_access_log_actor" CHECK (("platform_access_log"."user_id" IS NULL) <> ("platform_access_log"."api_key_id" IS NULL));--> statement-breakpoint
ALTER TABLE "platform_access_log" ADD CONSTRAINT "platform_access_log_api_key_prefix" CHECK (("platform_access_log"."api_key_id" IS NULL) = ("platform_access_log"."api_key_prefix" IS NULL));--> statement-breakpoint

-- Project-level like every table with client data (ADR-0001): a row is visible and writable only
-- when both tenant_id and project_id match the transaction context. Who may issue and revoke is
-- checked by the `orders` module (Platform admin and the Project admin). A key is issued and
-- revoked, never deleted by the application; its hash, prefix, author and project never change.
ALTER TABLE "project_api_key" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_api_key" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY project_api_key_app ON "project_api_key" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint
GRANT SELECT, INSERT ON "project_api_key" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("revoked_at", "last_used_at") ON "project_api_key" TO sfa_app;--> statement-breakpoint

-- A request of a connector comes with the key only: before the key is found there is no context,
-- and without a context RLS shows no rows. By the SHA-256 of a key: the ids of its live key, client
-- and project — nothing else (no hash, no prefix). EXECUTE only for sfa_app (like the functions
-- of migration 0029).
CREATE FUNCTION project_api_key_lookup(hash bytea)
  RETURNS TABLE (id uuid, tenant_id uuid, project_id uuid)
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT k.id, k.tenant_id, k.project_id
      FROM project_api_key k
     WHERE k.key_hash = hash AND k.revoked_at IS NULL
  $$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION project_api_key_lookup(bytea) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION project_api_key_lookup(bytea) TO sfa_app;--> statement-breakpoint

-- The access log (ADR-0085) gets the requests of connectors: the API appends the key and its
-- prefix instead of a Platform admin. The policy of 0036 (client and project of the context) stays.
GRANT INSERT ("api_key_id", "api_key_prefix") ON "platform_access_log" TO sfa_app;
