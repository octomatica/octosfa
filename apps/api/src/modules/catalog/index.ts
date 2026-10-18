// Module `catalog`: outlets, SKU, matrix (slice 1).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { Transaction } from "@sfa/db";
import { findOutlet, wasAssigned } from "./visit-outlets.ts";

/** Outlets for visit acceptance (ADR-0017), inside the caller's transaction with project context. */
export interface VisitOutlets {
  /** The outlet of the project; `undefined` if there is none. */
  find(tx: Transaction, outletId: string): Promise<{ timezone: string } | undefined>;
  /** Whether the outlet is or was assigned to the user. */
  wasAssigned(tx: Transaction, outletId: string, userId: string): Promise<boolean>;
}

export const visitOutlets: VisitOutlets = { find: findOutlet, wasAssigned };
