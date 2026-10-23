import { z } from "zod";
import {
  type ClientFrame,
  chatRealtimeJsonSchema,
  type ServerFrame,
} from "./generated/chat-realtime.ts";

// Zod schemas of the frames of the messenger WebSocket, built from
// contracts/chat-realtime.schema.json itself, not written by hand (ADR-0103): the API reads the
// frames of the apps and checks its own with them.

const definition = (name: keyof typeof chatRealtimeJsonSchema.$defs) =>
  z.fromJSONSchema({
    $ref: `#/$defs/${name}`,
    $defs: chatRealtimeJsonSchema.$defs,
  } as unknown as z.core.JSONSchema.JSONSchema);

export const clientFrameSchema = definition("ClientFrame") as z.ZodType<ClientFrame>;
export const serverFrameSchema = definition("ServerFrame") as z.ZodType<ServerFrame>;

/** Reasons of a close frame of the server (`CloseReason`), in the order of the contract. */
export const CLOSE_REASONS: readonly string[] = chatRealtimeJsonSchema.$defs.CloseReason.enum;
