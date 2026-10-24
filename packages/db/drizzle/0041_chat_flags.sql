-- Task M.9 (ADR-0111): flags «Team chats» and «Announcements» of the settings «Messenger». Off
-- hides those chats from everyone and closes their routes; chats and messages are kept until their
-- term. New columns with defaults only (on, as before), no data is changed; sfa_app updates project
-- columns by its table grant. Rolling back is dropping the two columns; the API of the previous
-- release reads neither.
ALTER TABLE "project" ADD COLUMN "chat_team_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "chat_announcements_enabled" boolean DEFAULT true NOT NULL;