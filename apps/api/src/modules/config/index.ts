// Module `config`: visit configuration versions (slice 1, RFC-2).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { Transaction } from "@sfa/db";
import { findDocument } from "./documents.ts";

/** Published versions for visit acceptance (ADR-0017), inside the caller's transaction. */
export interface ConfigDocuments {
  /** The document of version `version` of the project; `undefined` if it is not published. */
  find(tx: Transaction, projectId: string, version: number): Promise<unknown>;
}

export const configDocuments: ConfigDocuments = { find: findDocument };
