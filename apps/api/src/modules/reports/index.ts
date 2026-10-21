// Module `reports`: reporting over marts (slice 5, RFC-5). It owns schema `rpt`, `rpt_outbox` and
// `report` (ADR-0062).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import { enqueue, enqueueAccountChanged } from "./outbox.ts";

export type { ReportEvent } from "./outbox.ts";

/**
 * Mart events (ADR-0062 п. 7–8): every writer of a working table the marts are built from calls
 * `enqueue` in its own transaction, after its write.
 */
export const reportsOutbox = { enqueue, enqueueAccountChanged };
