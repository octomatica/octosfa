ALTER TABLE "rpt"."fact_photo" ADD COLUMN "thumb_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rpt"."fact_photo" ADD COLUMN "sha256_mismatch" boolean DEFAULT false NOT NULL;