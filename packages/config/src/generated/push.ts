// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/push.schema.json. Regenerate: pnpm --filter @sfa/config generate

/**
 * The `data` of a push notification of FCM (ADR-0116 п. 2, 6, ADR-0118): what the app reads from a push, on Android and iOS alike. Every value is a string, as FCM requires. A push is a signal: the app reads the data over `sync/pull` and the REST of the messenger, never from the push. A push of an unknown `type` is skipped: the server may add kinds. The text of a visible push is in the `notification` of the message, not here; the Android channel of a visible push is one of `PushChannel`.
 */
export type Push = TaskAssignedPush | ChatMessagePush | ChatAnnouncementPush | SyncPush;

/**
 * Visible: a new task to the user. It also asks for a sync (`sync`), so the task is on the phone by the time the push is tapped; a tap opens the task.
 */
export interface TaskAssignedPush {
  type: "task.assigned";
  project_id: string;
  task_id: string;
  sync: "1";
}
/**
 * Visible: a new message in a direct chat, a group or a team chat of the user. A newer push of the same chat replaces the older one (Android `tag`, iOS `apns-collapse-id` and `thread-id` are `chat_id`); a tap opens the chat. The app does not show it while that chat is open.
 */
export interface ChatMessagePush {
  type: "chat.message";
  project_id: string;
  chat_id: string;
  message_id: string;
}
/**
 * Visible: a new message in «Announcements»; grouped and opened as `chat.message`.
 */
export interface ChatAnnouncementPush {
  type: "chat.announcement";
  project_id: string;
  chat_id: string;
  message_id: string;
}
/**
 * Silent (data only): something the user gets over `sync/pull` changed — the plan of today or tomorrow, a task changed or cancelled, or a new task whose push the user turned off. The app schedules a sync (ADR-0116 п. 7); at most one in 2 minutes per user and project.
 */
export interface SyncPush {
  type: "sync";
  project_id: string;
}

/** The push JSON Schema, verbatim. */
export const pushJsonSchema = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://sfa.octomatica.io/contracts/push.schema.json",
  "title": "Push",
  "description": "The `data` of a push notification of FCM (ADR-0116 п. 2, 6, ADR-0118): what the app reads from a push, on Android and iOS alike. Every value is a string, as FCM requires. A push is a signal: the app reads the data over `sync/pull` and the REST of the messenger, never from the push. A push of an unknown `type` is skipped: the server may add kinds. The text of a visible push is in the `notification` of the message, not here; the Android channel of a visible push is one of `PushChannel`.",
  "$ref": "#/$defs/PushData",
  "$defs": {
    "PushData": {
      "description": "The data of one push.",
      "anyOf": [
        {
          "$ref": "#/$defs/TaskAssignedPush"
        },
        {
          "$ref": "#/$defs/ChatMessagePush"
        },
        {
          "$ref": "#/$defs/ChatAnnouncementPush"
        },
        {
          "$ref": "#/$defs/SyncPush"
        }
      ]
    },
    "TaskAssignedPush": {
      "description": "Visible: a new task to the user. It also asks for a sync (`sync`), so the task is on the phone by the time the push is tapped; a tap opens the task.",
      "type": "object",
      "required": [
        "type",
        "project_id",
        "task_id",
        "sync"
      ],
      "properties": {
        "type": {
          "const": "task.assigned"
        },
        "project_id": {
          "type": "string",
          "format": "uuid"
        },
        "task_id": {
          "type": "string",
          "format": "uuid"
        },
        "sync": {
          "const": "1"
        }
      }
    },
    "ChatMessagePush": {
      "description": "Visible: a new message in a direct chat, a group or a team chat of the user. A newer push of the same chat replaces the older one (Android `tag`, iOS `apns-collapse-id` and `thread-id` are `chat_id`); a tap opens the chat. The app does not show it while that chat is open.",
      "type": "object",
      "required": [
        "type",
        "project_id",
        "chat_id",
        "message_id"
      ],
      "properties": {
        "type": {
          "const": "chat.message"
        },
        "project_id": {
          "type": "string",
          "format": "uuid"
        },
        "chat_id": {
          "type": "string",
          "format": "uuid"
        },
        "message_id": {
          "type": "string",
          "format": "uuid"
        }
      }
    },
    "ChatAnnouncementPush": {
      "description": "Visible: a new message in «Announcements»; grouped and opened as `chat.message`.",
      "type": "object",
      "required": [
        "type",
        "project_id",
        "chat_id",
        "message_id"
      ],
      "properties": {
        "type": {
          "const": "chat.announcement"
        },
        "project_id": {
          "type": "string",
          "format": "uuid"
        },
        "chat_id": {
          "type": "string",
          "format": "uuid"
        },
        "message_id": {
          "type": "string",
          "format": "uuid"
        }
      }
    },
    "SyncPush": {
      "description": "Silent (data only): something the user gets over `sync/pull` changed — the plan of today or tomorrow, a task changed or cancelled, or a new task whose push the user turned off. The app schedules a sync (ADR-0116 п. 7); at most one in 2 minutes per user and project.",
      "type": "object",
      "required": [
        "type",
        "project_id"
      ],
      "properties": {
        "type": {
          "const": "sync"
        },
        "project_id": {
          "type": "string",
          "format": "uuid"
        }
      }
    },
    "PushChannel": {
      "description": "Android notification channels of visible pushes (`android.notification.channel_id`): the app creates them, the user may mute each in the settings of the system. `tasks` — `task.assigned`, `messages` — `chat.message`, `announcements` — `chat.announcement`. Channels are only ever added.",
      "type": "string",
      "enum": [
        "tasks",
        "messages",
        "announcements"
      ]
    }
  }
};
