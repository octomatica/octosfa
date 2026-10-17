-- ADR-0014: chain of refresh tokens. `parent_id` — the token this one was issued in exchange for,
-- `voided_at` — when a forgiven retry of the parent replaced it. Both nullable: existing rows keep
-- NULL (tokens issued before the migration are never forgiven). No data is changed.
ALTER TABLE "refresh_token" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "refresh_token" ADD COLUMN "voided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "refresh_token" ADD CONSTRAINT "refresh_token_parent_id_refresh_token_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."refresh_token"("id") ON DELETE no action ON UPDATE no action;