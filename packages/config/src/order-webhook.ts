import { z } from "zod";
import { type OrderWebhook, orderWebhookJsonSchema } from "./generated/order-webhook.ts";

// The Zod schema of the body of the webhook connector, built from
// contracts/order-webhook.schema.json itself, not written by hand (ADR-0134 п. 5): the worker
// checks every body it sends with it.

export const orderWebhookSchema = z.fromJSONSchema({
  $ref: "#/$defs/OrderWebhookBody",
  $defs: orderWebhookJsonSchema.$defs,
} as unknown as z.core.JSONSchema.JSONSchema) as z.ZodType<OrderWebhook>;
