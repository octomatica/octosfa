-- Task M.2 (ADR-0100 п. 3, 7, 8; ADR-0101): tables of the messenger — `chat`, `chat_member`,
-- `chat_message`, `chat_attachment` — with their RLS and grants, and the project settings
-- `messenger_enabled` (off), `chat_retention_months` (12) and `chat_media_retention_months` (3).
-- Sensitive: RLS policies and grants. New objects and columns with defaults only, no data is
-- changed; existing projects get the messenger off. Rolling back is dropping the four tables, the
-- types `chat_kind`, `chat_entity_kind`, `chat_attachment_kind` and the three project columns; the
-- API of the previous release reads none of them.

CREATE TYPE "public"."chat_attachment_kind" AS ENUM('photo', 'file');--> statement-breakpoint
CREATE TYPE "public"."chat_entity_kind" AS ENUM('outlet', 'visit', 'task');--> statement-breakpoint
CREATE TYPE "public"."chat_kind" AS ENUM('direct', 'group', 'team', 'announcements');--> statement-breakpoint
CREATE TABLE "chat" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" "chat_kind" NOT NULL,
	"title" text,
	"created_by" uuid,
	"team_supervisor_id" uuid,
	"direct_user_a" uuid,
	"direct_user_b" uuid,
	"last_seq" bigint DEFAULT 0 NOT NULL,
	"last_message_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_tenant_project_id_unique" UNIQUE("tenant_id","project_id","id"),
	CONSTRAINT "chat_title" CHECK (("chat"."kind" = 'group') = ("chat"."title" IS NOT NULL)
        AND ("chat"."title" IS NULL OR (btrim("chat"."title") <> '' AND length("chat"."title") <= 100))),
	CONSTRAINT "chat_created_by" CHECK (("chat"."kind" IN ('direct', 'group')) = ("chat"."created_by" IS NOT NULL)),
	CONSTRAINT "chat_team_supervisor" CHECK (("chat"."kind" = 'team') = ("chat"."team_supervisor_id" IS NOT NULL)),
	CONSTRAINT "chat_direct_users" CHECK (("chat"."kind" = 'direct') = ("chat"."direct_user_a" IS NOT NULL)
        AND ("chat"."direct_user_a" IS NULL) = ("chat"."direct_user_b" IS NULL)
        AND "chat"."direct_user_a" < "chat"."direct_user_b"),
	CONSTRAINT "chat_last_seq" CHECK ("chat"."last_seq" >= 0)
);
--> statement-breakpoint
CREATE TABLE "chat_attachment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"message_id" uuid,
	"position" smallint,
	"kind" "chat_attachment_kind" NOT NULL,
	"storage_key" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"file_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"uploaded_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "chat_attachment_message_position_unique" UNIQUE("message_id","position"),
	CONSTRAINT "chat_attachment_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "chat_attachment_position" CHECK (("chat_attachment"."message_id" IS NULL) = ("chat_attachment"."position" IS NULL) AND "chat_attachment"."position" BETWEEN 0 AND 9),
	CONSTRAINT "chat_attachment_storage_key" CHECK (starts_with("chat_attachment"."storage_key", "chat_attachment"."project_id"::text || '/chat/')),
	CONSTRAINT "chat_attachment_size" CHECK ("chat_attachment"."size_bytes" BETWEEN 1 AND 20971520),
	CONSTRAINT "chat_attachment_file_name" CHECK (btrim("chat_attachment"."file_name") <> '' AND length("chat_attachment"."file_name") <= 255),
	CONSTRAINT "chat_attachment_expires" CHECK ("chat_attachment"."expires_at" > "chat_attachment"."created_at")
);
--> statement-breakpoint
CREATE TABLE "chat_member" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"read_seq" bigint DEFAULT 0 NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_member_chat_user_unique" UNIQUE("chat_id","user_id"),
	CONSTRAINT "chat_member_read_seq" CHECK ("chat_member"."read_seq" >= 0),
	CONSTRAINT "chat_member_left_after_join" CHECK ("chat_member"."left_at" IS NULL OR "chat_member"."left_at" >= "chat_member"."joined_at")
);
--> statement-breakpoint
CREATE TABLE "chat_message" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"author_id" uuid NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"reply_to_id" uuid,
	"entity_kind" "chat_entity_kind",
	"entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "chat_message_chat_seq_unique" UNIQUE("chat_id","seq"),
	CONSTRAINT "chat_message_tenant_project_chat_id_unique" UNIQUE("tenant_id","project_id","chat_id","id"),
	CONSTRAINT "chat_message_seq_positive" CHECK ("chat_message"."seq" > 0),
	CONSTRAINT "chat_message_text_length" CHECK (length("chat_message"."text") <= 4000),
	CONSTRAINT "chat_message_entity" CHECK (("chat_message"."entity_kind" IS NULL) = ("chat_message"."entity_id" IS NULL)),
	CONSTRAINT "chat_message_deleted_empty" CHECK ("chat_message"."deleted_at" IS NULL OR ("chat_message"."text" = '' AND "chat_message"."entity_kind" IS NULL)),
	CONSTRAINT "chat_message_reply_not_self" CHECK ("chat_message"."reply_to_id" <> "chat_message"."id"),
	CONSTRAINT "chat_message_expires" CHECK ("chat_message"."expires_at" > "chat_message"."created_at")
);
--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "messenger_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "chat_retention_months" integer DEFAULT 12 NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "chat_media_retention_months" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_team_supervisor_id_user_id_fk" FOREIGN KEY ("team_supervisor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_direct_user_a_user_id_fk" FOREIGN KEY ("direct_user_a") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_direct_user_b_user_id_fk" FOREIGN KEY ("direct_user_b") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat" ADD CONSTRAINT "chat_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_attachment" ADD CONSTRAINT "chat_attachment_chat_fk" FOREIGN KEY ("tenant_id","project_id","chat_id") REFERENCES "public"."chat"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_attachment" ADD CONSTRAINT "chat_attachment_message_fk" FOREIGN KEY ("tenant_id","project_id","chat_id","message_id") REFERENCES "public"."chat_message"("tenant_id","project_id","chat_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_member" ADD CONSTRAINT "chat_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_member" ADD CONSTRAINT "chat_member_chat_fk" FOREIGN KEY ("tenant_id","project_id","chat_id") REFERENCES "public"."chat"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_chat_fk" FOREIGN KEY ("tenant_id","project_id","chat_id") REFERENCES "public"."chat"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_team_unique" ON "chat" USING btree ("project_id","team_supervisor_id") WHERE "chat"."kind" = 'team';--> statement-breakpoint
CREATE UNIQUE INDEX "chat_announcements_unique" ON "chat" USING btree ("project_id") WHERE "chat"."kind" = 'announcements';--> statement-breakpoint
CREATE UNIQUE INDEX "chat_direct_unique" ON "chat" USING btree ("project_id","direct_user_a","direct_user_b") WHERE "chat"."kind" = 'direct';--> statement-breakpoint
CREATE INDEX "chat_attachment_chat_idx" ON "chat_attachment" USING btree ("tenant_id","project_id","chat_id");--> statement-breakpoint
CREATE INDEX "chat_message_reply_idx" ON "chat_message" USING btree ("tenant_id","project_id","chat_id","reply_to_id") WHERE "chat_message"."reply_to_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "chat_attachment_retention_idx" ON "chat_attachment" USING btree ("project_id","expires_at") WHERE "chat_attachment"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "chat_member_project_user_idx" ON "chat_member" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "chat_message_project_author_idx" ON "chat_message" USING btree ("project_id","author_id");--> statement-breakpoint
CREATE INDEX "chat_message_retention_idx" ON "chat_message" USING btree ("project_id","expires_at") WHERE "chat_message"."deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_chat_retention_range" CHECK ("project"."chat_retention_months" BETWEEN 1 AND 120);--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_chat_media_retention_range" CHECK ("project"."chat_media_retention_months" BETWEEN 1 AND "project"."chat_retention_months");--> statement-breakpoint

-- A reply points to a message of the same chat. SET NULL of the reply column only (PostgreSQL 15+):
-- the erasure of a project deletes messages in batches (ADR-0091), and a batch may take a message
-- before its replies (`chat_message_reply_idx` finds them). Nobody else deletes messages.
ALTER TABLE "chat_message" ADD CONSTRAINT "chat_message_reply_fk"
  FOREIGN KEY ("tenant_id", "project_id", "chat_id", "reply_to_id")
  REFERENCES "public"."chat_message" ("tenant_id", "project_id", "chat_id", "id")
  ON DELETE SET NULL ("reply_to_id");--> statement-breakpoint

-- Project-level like every table with client data (ADR-0001): a row is visible and writable only
-- when both tenant_id and project_id match the transaction context. Who may read and write a chat
-- (members, ADR-0100 п. 4) is checked by the `chat` module, not here. sfa_platform gets nothing:
-- neither Platform admin nor the client's observer reads chats (ADR-0100 п. 4).
ALTER TABLE "chat" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_member" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_message" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_attachment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_attachment" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- Nothing of the messenger is deleted by the application: a chat is archived, a member leaves, a
-- message and an attachment lose their content and keep the row (ADR-0100 п. 7). Only the columns
-- below change; kind, people and authors never do.
GRANT SELECT, INSERT ON "chat" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("title", "last_seq", "last_message_at", "archived_at", "updated_at") ON "chat" TO sfa_app;--> statement-breakpoint
CREATE POLICY chat_app ON "chat" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

GRANT SELECT, INSERT ON "chat_member" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("read_seq", "joined_at", "left_at", "updated_at") ON "chat_member" TO sfa_app;--> statement-breakpoint
CREATE POLICY chat_member_app ON "chat_member" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- Deletion by the author and by retention clears the content; a change of the retention moves
-- `expires_at` (as for photos, ADR-0086).
GRANT SELECT, INSERT ON "chat_message" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("text", "entity_kind", "entity_id", "deleted_at", "expires_at") ON "chat_message" TO sfa_app;--> statement-breakpoint
CREATE POLICY chat_message_app ON "chat_message" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());--> statement-breakpoint

-- Sending the message attaches the upload; `complete` marks it; the worker marks a deleted object.
GRANT SELECT, INSERT ON "chat_attachment" TO sfa_app;--> statement-breakpoint
GRANT UPDATE ("message_id", "position", "uploaded_at", "expires_at", "deleted_at") ON "chat_attachment" TO sfa_app;--> statement-breakpoint
CREATE POLICY chat_attachment_app ON "chat_attachment" TO sfa_app
  USING (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id())
  WITH CHECK (tenant_id = sfa_current_tenant_id() AND project_id = sfa_current_project_id());
