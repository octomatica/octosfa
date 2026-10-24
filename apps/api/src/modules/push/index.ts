// Module `push`: the events of push notifications (task P.4, ADR-0116 п. 4, ADR-0118). Sending is
// the worker's (task P.3); the token and the settings of a device live in `auth` (task P.2).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import { enqueue } from "./outbox.ts";

export type { PushEvent } from "./outbox.ts";

/**
 * Push events: the writers of tasks, chat messages and the plan call `enqueue` in their own
 * transaction, after their write.
 */
export const pushOutbox = { enqueue };
