-- Task M.5 (ADR-0106): attachments of the messenger — who uploaded one (`created_by`), the thumbnail
-- mark of the worker (`thumb_at`) and the event `chat_photo_uploaded` of `rpt_outbox` that has the
-- worker make it. Sensitive: a grant of `sfa_app`. Additions only; existing sent attachments get the
-- author of their message as `created_by`. Rolling back is dropping the two columns; the value of
-- the type stays, the previous API never writes it. Migrations run in one transaction: a later
-- migration must not use `chat_photo_uploaded` itself, or a fresh database applying both at once
-- fails (an added enum value is usable only after its transaction commits).
ALTER TYPE "public"."rpt_event_kind" ADD VALUE 'chat_photo_uploaded';--> statement-breakpoint
ALTER TABLE "chat_attachment" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "chat_attachment" ADD COLUMN "thumb_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_attachment" ADD CONSTRAINT "chat_attachment_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_attachment_project_creator_idx" ON "chat_attachment" USING btree ("project_id","created_by");--> statement-breakpoint
ALTER TABLE "chat_attachment" ADD CONSTRAINT "chat_attachment_thumb" CHECK ("chat_attachment"."thumb_at" IS NULL OR ("chat_attachment"."kind" = 'photo' AND "chat_attachment"."uploaded_at" IS NOT NULL));--> statement-breakpoint

-- An attachment already in a message was uploaded by its author.
UPDATE "chat_attachment" a SET "created_by" = m."author_id"
  FROM "chat_message" m
 WHERE m."id" = a."message_id" AND a."created_by" IS NULL;--> statement-breakpoint

-- The worker marks the thumbnail it stored; `created_by` never changes.
GRANT UPDATE ("thumb_at") ON "chat_attachment" TO sfa_app;
