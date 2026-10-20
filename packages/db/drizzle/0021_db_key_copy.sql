-- Copy of the local database key of a phone (task 3.9, ADR-0012 п. 2, ADR-0042). Table generated
-- by drizzle-kit from src/schema.ts; addition only, no existing data changes. Grants and RLS are
-- hand-written: a global table of the `auth` module like device and refresh_token — sfa_app gets
-- nothing; sfa_platform saves, reads and deletes copies and updates only the copy's content, its
-- device and seen_at. Sensitive: change only in a PR labelled `sensitive`.
CREATE TABLE "db_key_copy" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"db_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"nonce" "bytea" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "db_key_copy_db_user_unique" UNIQUE("db_id","user_id"),
	CONSTRAINT "db_key_copy_nonce_length" CHECK (octet_length("db_key_copy"."nonce") = 12),
	CONSTRAINT "db_key_copy_ciphertext_length" CHECK (octet_length("db_key_copy"."ciphertext") = 48)
);
--> statement-breakpoint
ALTER TABLE "db_key_copy" ADD CONSTRAINT "db_key_copy_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "db_key_copy" ADD CONSTRAINT "db_key_copy_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "db_key_copy_device_idx" ON "db_key_copy" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "db_key_copy_user_idx" ON "db_key_copy" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "db_key_copy" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "db_key_copy" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "db_key_copy" TO sfa_platform;--> statement-breakpoint
GRANT UPDATE ("device_id", "nonce", "ciphertext", "seen_at", "updated_at") ON "db_key_copy" TO sfa_platform;--> statement-breakpoint
CREATE POLICY db_key_copy_platform ON "db_key_copy" TO sfa_platform USING (true) WITH CHECK (true);
