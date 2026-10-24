// GENERATED CODE - DO NOT MODIFY BY HAND
// Source: contracts/chat-realtime.schema.json. Regenerate: pnpm --filter @sfa/config generate

/**
 * Frames of the messenger WebSocket `GET /api/mobile/v1/realtime` and `GET /api/admin/v1/realtime` (ADR-0100 п. 5, ADR-0103): one JSON object per text frame. The client sends ClientFrame, the server ServerFrame. Events carry ids and numbers only: the apps read the messages and chats over REST (`after=seq`), the source of truth. A frame of an unknown `type` is ignored: the server may add events.
 */
export type ChatRealtime = ClientFrame | ServerFrame;
/**
 * A frame of the app.
 */
export type ClientFrame = AuthFrame | PingFrame;
/**
 * A frame of the server.
 */
export type ServerFrame =
  | ReadyFrame
  | PongFrame
  | MessageCreatedEvent
  | MessageDeletedEvent
  | ChatReadEvent
  | ChatChangedEvent;

/**
 * The first frame, within 10 seconds of opening: the access token of this app and the project. Sent again with a new token before the old one expires, it keeps the connection (same user and project only).
 */
export interface AuthFrame {
  type: "auth";
  token: string;
  project_id: string;
}
/**
 * Asks for a `pong`: a browser cannot see protocol pings, so the app checks the connection with this one.
 */
export interface PingFrame {
  type: "ping";
}
/**
 * The token is accepted: events of the project come from now on. The app then reads over REST what it missed (the chat list, `messages?after=` of an open chat); an event may repeat what it read.
 */
export interface ReadyFrame {
  type: "ready";
  user_id: string;
  /**
   * The token expires then: the server closes the connection (4401 `token_expired`) unless a new `auth` comes first.
   */
  expires_at: string;
}
/**
 * The answer to `ping`.
 */
export interface PongFrame {
  type: "pong";
}
/**
 * A new message in a chat of the user.
 */
export interface MessageCreatedEvent {
  type: "message.created";
  chat_id: string;
  message_id: string;
  seq: number;
  author_id: string;
}
/**
 * Its author deleted a message: the text and the card are gone.
 */
export interface MessageDeletedEvent {
  type: "message.deleted";
  chat_id: string;
  message_id: string;
  seq: number;
}
/**
 * A member read the chat up to `read_seq`: the user themselves on another device (the unread counter), or someone else («read by N of M»). In «Announcements» only the reader and the Project admin get it.
 */
export interface ChatReadEvent {
  type: "chat.read";
  chat_id: string;
  user_id: string;
  read_seq: number;
}
/**
 * The chat itself changed: made, members, archived, the user joined or left it. The app reads `GET …/chats/{chatId}` again; 404 — the chat is not the user's any more.
 */
export interface ChatChangedEvent {
  type: "chat.changed";
  chat_id: string;
}

/** The chat realtime JSON Schema, verbatim. */
export const chatRealtimeJsonSchema = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://sfa.octomatica.io/contracts/chat-realtime.schema.json",
  "title": "ChatRealtime",
  "description": "Frames of the messenger WebSocket `GET /api/mobile/v1/realtime` and `GET /api/admin/v1/realtime` (ADR-0100 п. 5, ADR-0103): one JSON object per text frame. The client sends ClientFrame, the server ServerFrame. Events carry ids and numbers only: the apps read the messages and chats over REST (`after=seq`), the source of truth. A frame of an unknown `type` is ignored: the server may add events.",
  "anyOf": [
    {
      "$ref": "#/$defs/ClientFrame"
    },
    {
      "$ref": "#/$defs/ServerFrame"
    }
  ],
  "$defs": {
    "ClientFrame": {
      "description": "A frame of the app.",
      "anyOf": [
        {
          "$ref": "#/$defs/AuthFrame"
        },
        {
          "$ref": "#/$defs/PingFrame"
        }
      ]
    },
    "AuthFrame": {
      "description": "The first frame, within 10 seconds of opening: the access token of this app and the project. Sent again with a new token before the old one expires, it keeps the connection (same user and project only).",
      "type": "object",
      "required": [
        "type",
        "token",
        "project_id"
      ],
      "properties": {
        "type": {
          "const": "auth"
        },
        "token": {
          "type": "string",
          "minLength": 1,
          "maxLength": 4096
        },
        "project_id": {
          "type": "string",
          "format": "uuid"
        }
      }
    },
    "PingFrame": {
      "description": "Asks for a `pong`: a browser cannot see protocol pings, so the app checks the connection with this one.",
      "type": "object",
      "required": [
        "type"
      ],
      "properties": {
        "type": {
          "const": "ping"
        }
      }
    },
    "ServerFrame": {
      "description": "A frame of the server.",
      "anyOf": [
        {
          "$ref": "#/$defs/ReadyFrame"
        },
        {
          "$ref": "#/$defs/PongFrame"
        },
        {
          "$ref": "#/$defs/MessageCreatedEvent"
        },
        {
          "$ref": "#/$defs/MessageDeletedEvent"
        },
        {
          "$ref": "#/$defs/ChatReadEvent"
        },
        {
          "$ref": "#/$defs/ChatChangedEvent"
        }
      ]
    },
    "ReadyFrame": {
      "description": "The token is accepted: events of the project come from now on. The app then reads over REST what it missed (the chat list, `messages?after=` of an open chat); an event may repeat what it read.",
      "type": "object",
      "required": [
        "type",
        "user_id",
        "expires_at"
      ],
      "properties": {
        "type": {
          "const": "ready"
        },
        "user_id": {
          "type": "string",
          "format": "uuid"
        },
        "expires_at": {
          "description": "The token expires then: the server closes the connection (4401 `token_expired`) unless a new `auth` comes first.",
          "type": "string",
          "format": "date-time"
        }
      }
    },
    "PongFrame": {
      "description": "The answer to `ping`.",
      "type": "object",
      "required": [
        "type"
      ],
      "properties": {
        "type": {
          "const": "pong"
        }
      }
    },
    "MessageCreatedEvent": {
      "description": "A new message in a chat of the user.",
      "type": "object",
      "required": [
        "type",
        "chat_id",
        "message_id",
        "seq",
        "author_id"
      ],
      "properties": {
        "type": {
          "const": "message.created"
        },
        "chat_id": {
          "type": "string",
          "format": "uuid"
        },
        "message_id": {
          "type": "string",
          "format": "uuid"
        },
        "seq": {
          "type": "integer",
          "minimum": 1
        },
        "author_id": {
          "type": "string",
          "format": "uuid"
        }
      }
    },
    "MessageDeletedEvent": {
      "description": "Its author deleted a message: the text and the card are gone.",
      "type": "object",
      "required": [
        "type",
        "chat_id",
        "message_id",
        "seq"
      ],
      "properties": {
        "type": {
          "const": "message.deleted"
        },
        "chat_id": {
          "type": "string",
          "format": "uuid"
        },
        "message_id": {
          "type": "string",
          "format": "uuid"
        },
        "seq": {
          "type": "integer",
          "minimum": 1
        }
      }
    },
    "ChatReadEvent": {
      "description": "A member read the chat up to `read_seq`: the user themselves on another device (the unread counter), or someone else («read by N of M»). In «Announcements» only the reader and the Project admin get it.",
      "type": "object",
      "required": [
        "type",
        "chat_id",
        "user_id",
        "read_seq"
      ],
      "properties": {
        "type": {
          "const": "chat.read"
        },
        "chat_id": {
          "type": "string",
          "format": "uuid"
        },
        "user_id": {
          "type": "string",
          "format": "uuid"
        },
        "read_seq": {
          "type": "integer",
          "minimum": 0
        }
      }
    },
    "ChatChangedEvent": {
      "description": "The chat itself changed: made, members, archived, the user joined or left it. The app reads `GET …/chats/{chatId}` again; 404 — the chat is not the user's any more.",
      "type": "object",
      "required": [
        "type",
        "chat_id"
      ],
      "properties": {
        "type": {
          "const": "chat.changed"
        },
        "chat_id": {
          "type": "string",
          "format": "uuid"
        }
      }
    },
    "CloseReason": {
      "description": "Reason of a close frame of the server, by code: 4400 `bad_message` (not a ClientFrame, or not `auth` first); 4401 `unauthorized` (no valid access token of this app) and `token_expired` — refresh the token and connect again; 4403 `not_allowed` and `messenger_disabled` — do not reconnect until the next sync; 4404 `not_found` (no such project for the user); 4408 `auth_timeout`; 1012 `restart` — the server lost its feed of events, connect again. A frame over 16 KB is closed by the WebSocket itself with 1009: do not send it again. Codes are only ever added.",
      "type": "string",
      "enum": [
        "bad_message",
        "unauthorized",
        "token_expired",
        "not_allowed",
        "messenger_disabled",
        "not_found",
        "auth_timeout",
        "restart"
      ]
    }
  }
};
