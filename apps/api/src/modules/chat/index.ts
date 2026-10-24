// Module `chat`: the messenger of a project (#44, task M.3, ADR-0100, ADR-0102) — chats, messages,
// read marks, who talks to whom; online only, outside the sync of RFC-1.
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Auth, CurrentUser } from "../auth/index.ts";
import type { VisitOutlets } from "../catalog/index.ts";
import type { AdminProjectScope, OrgStructure, ProjectSettings } from "../projects/index.ts";
import type { VisitTasks } from "../tasks/index.ts";
import type { ChatVisits, PhotoStorage } from "../visits/index.ts";
import { RealtimeHub, type RealtimeOptions } from "./realtime.ts";
import { MessengerSettingsService } from "./retention.ts";
import { type RosterPerson, syncRoster } from "./roster.ts";
import { chatRoutes } from "./routes.ts";
import { ChatService } from "./service.ts";
import { messengerSettingsRoutes } from "./settings-routes.ts";

export { type ExpireDemoChatFiles, expireDemoChatFiles } from "./demo-files.ts";
export {
  CLOSE_CODES,
  type CloseReason,
  MAX_FRAME_BYTES,
  type RealtimeOptions,
} from "./realtime.ts";
export type { RosterPerson } from "./roster.ts";

export interface ChatOptions {
  /** sfa_app pool: everything runs with the tenant and project of the request. */
  appDb: AppDatabase;
  auth: Auth;
  /** The tenant and the user's role in a project of the admin app (`adminScope` of `projects`). */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  /** Members of the project with their supervisors (`orgStructure` of `projects`). */
  org: Pick<OrgStructure, "members">;
  /** The switch and the terms of the messenger, the time zone (`projectSettings` of `projects`). */
  settings: Pick<ProjectSettings, "messenger" | "setMessenger" | "timezone">;
  /** Cards of messages: outlets (`visitOutlets`), tasks (`visitTasks`), visits (`chatVisits`). */
  outlets: Pick<VisitOutlets, "describe">;
  tasks: Pick<VisitTasks, "describe">;
  visits: ChatVisits;
  /** Heartbeat and timeouts of the WebSocket (ADR-0103); production values unless a test sets them. */
  realtime?: RealtimeOptions | undefined;
  /** Photo storage of `visits` for attachments (ADR-0106); undefined — uploads answer 503. */
  storage: PhotoStorage | undefined;
  /** The clock of the links of attachments and of the settings «Messenger»; tests set it. */
  now?: (() => Date) | undefined;
}

export interface Chat {
  /**
   * `/projects/{projectId}/chats…`, `…/direct-chats`, `…/group-chats`, `…/chat-contacts` and the
   * WebSocket `/realtime`.
   */
  mobileRoutes: FastifyPluginAsyncZod;
  /** The same and `…/messenger-settings` (task M.6). */
  adminRoutes: FastifyPluginAsyncZod;
  /** WebSocket connections open on this instance. */
  connections(): number;
}

export function createChat(options: ChatOptions): Chat {
  const service = new ChatService({
    appDb: options.appDb,
    adminScope: options.adminScope,
    org: options.org,
    settings: options.settings,
    storage: options.storage,
    // Loaded on use: `projects` loads this module before `reports` and `auth` are ready.
    photoUploaded: async (tx, attachmentId) => {
      const { reportsOutbox } = await import("../reports/index.ts");
      await reportsOutbox.enqueue(tx, { kind: "chat_photo_uploaded", attachmentId });
    },
    now: options.now ?? (() => new Date()),
    cards: {
      async exists(tx, entity) {
        switch (entity.kind) {
          case "outlet":
            return (await options.outlets.describe(tx, [entity.id])).length > 0;
          case "task":
            return (await options.tasks.describe(tx, [entity.id])).length > 0;
          case "visit":
            return (await options.visits.existing(tx, [entity.id])).length > 0;
        }
      },
    },
  });
  const hub = new RealtimeHub(
    {
      appDb: options.appDb,
      auth: options.auth,
      service,
      org: options.org,
      settings: options.settings,
    },
    options.realtime,
  );
  const settings = new MessengerSettingsService({
    appDb: options.appDb,
    settings: options.settings,
    adminScope: options.adminScope,
    now: options.now ?? (() => new Date()),
  });
  const adminChats = chatRoutes(service, options.auth, "admin", hub);
  const settingsRoutes = messengerSettingsRoutes(settings, options.auth);
  return {
    mobileRoutes: chatRoutes(service, options.auth, "mobile", hub),
    adminRoutes: async (app, opts) => {
      await adminChats(app, opts);
      await settingsRoutes(app, opts);
    },
    connections: () => hub.size,
  };
}

/**
 * The chats the server keeps (ADR-0100 п. 4, ADR-0102 п. 4) for `projects`: called in the
 * transaction of every write of a membership, with the project in the context, with the people
 * whose membership changed (`role: null` — removed). `complete` — `people` is every member of the
 * project (turning the messenger on).
 */
export interface ChatRoster {
  sync(
    tx: Transaction,
    projectId: string,
    people: readonly RosterPerson[],
    options?: { complete?: boolean },
  ): Promise<void>;
}

export const chatRoster: ChatRoster = { sync: syncRoster };
