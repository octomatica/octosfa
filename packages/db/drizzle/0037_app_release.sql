-- Task 7.6 (ADR-0069 п. 4–7): releases of the mobile app — table `app_release`, its RLS and grants.
-- Sensitive: a new table of sfa_platform (grants, RLS policy). New objects only, no data is changed.
-- Rolling back is dropping `app_release` and the types `app_release_status`, `app_platform`; the API
-- of the previous release reads none of them (its minimum is only `MIN_APP_VERSION`).

CREATE TYPE "public"."app_platform" AS ENUM('android', 'ios');--> statement-breakpoint
CREATE TYPE "public"."app_release_status" AS ENUM('testing', 'released', 'withdrawn');--> statement-breakpoint
CREATE TABLE "app_release" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" text NOT NULL,
	"build" integer NOT NULL,
	"platforms" "app_platform"[] NOT NULL,
	"status" "app_release_status" DEFAULT 'testing' NOT NULL,
	"released_at" date,
	"notes" text DEFAULT '' NOT NULL,
	"min_supported" boolean DEFAULT false NOT NULL,
	"play_store_url" text,
	"app_store_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_release_version_unique" UNIQUE("version"),
	CONSTRAINT "app_release_build_unique" UNIQUE("build"),
	CONSTRAINT "app_release_version_format" CHECK ("app_release"."version" ~ '^(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})\.(0|[1-9][0-9]{0,3})$'),
	CONSTRAINT "app_release_build_positive" CHECK ("app_release"."build" > 0),
	CONSTRAINT "app_release_platforms" CHECK (cardinality("app_release"."platforms") BETWEEN 1 AND 2),
	CONSTRAINT "app_release_released_at" CHECK ("app_release"."status" <> 'released' OR "app_release"."released_at" IS NOT NULL),
	CONSTRAINT "app_release_min_released" CHECK (NOT "app_release"."min_supported" OR "app_release"."status" = 'released'),
	CONSTRAINT "app_release_notes_length" CHECK (length("app_release"."notes") <= 20000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "app_release_min_supported_idx" ON "app_release" USING btree ("min_supported") WHERE "app_release"."min_supported";--> statement-breakpoint

-- A platform table shared by every client (no tenant): the `releases` module of the API reads the
-- minimum and the latest version and writes the rows Platform admin enters, through sfa_platform —
-- the pool the API already uses across tenants (ADR-0001). Rows are never deleted (`withdrawn`).
-- sfa_app gets nothing.
ALTER TABLE "app_release" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app_release" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT ON "app_release" TO sfa_platform;--> statement-breakpoint
GRANT UPDATE ("version", "build", "platforms", "status", "released_at", "notes", "min_supported",
              "play_store_url", "app_store_url", "updated_at")
  ON "app_release" TO sfa_platform;--> statement-breakpoint
CREATE POLICY app_release_platform ON "app_release" TO sfa_platform USING (true) WITH CHECK (true);
