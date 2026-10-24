import { z } from "zod";
import { type Push, pushJsonSchema } from "./generated/push.ts";

// The Zod schema of the data of a push, built from contracts/push.schema.json itself, not written
// by hand (ADR-0118): the worker checks the data it sends with it.

export const pushDataSchema = z.fromJSONSchema({
  $ref: "#/$defs/PushData",
  $defs: pushJsonSchema.$defs,
} as unknown as z.core.JSONSchema.JSONSchema) as z.ZodType<Push>;

/** Android channels of visible pushes (`PushChannel`), in the order of the contract. */
export const PUSH_CHANNELS: readonly string[] = pushJsonSchema.$defs.PushChannel.enum;
