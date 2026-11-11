// HTTP of connectors under `/api/connector/v1` (task O.5, RFC-7 «Справочники: загрузка», ADR-0132
// п. 4): the directories of orders in batches of JSON, with the API key of the project. The same
// parsing and import as a file of the admin (ADR-0130): upsert by key, the full import of prices and
// stock per price list or warehouse within one request, errors of rows.
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { messages } from "../../i18n/index.ts";
import { ErrorResponse } from "../auth/index.ts";
import { batchTable, type ConnectorAuth } from "./connector.ts";
import { DIRECTORY_COLUMNS, ORDER_DIRECTORIES, ORDER_ROW_ERROR_CODES } from "./rows.ts";
import type { DirectoryService } from "./service.ts";

/** Elements of one batch: as many as rows of a file (ADR-0130 п. 2). */
export const MAX_BATCH_ROWS = 20_000;
/** Body of a batch: 20 000 rows of the widest directory fit with room. */
export const MAX_BATCH_BYTES = 10 * 1024 * 1024;

const columnsText = ORDER_DIRECTORIES.map(
  (d) =>
    `${d}: ${DIRECTORY_COLUMNS[d].columns.map((c) => (c.required ? `${c.name}*` : c.name)).join(", ")}`,
).join("; ");

const Value = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const DirectoryBatch = z
  .object({
    rows: z
      .array(z.record(z.string(), Value))
      .min(1)
      .max(MAX_BATCH_ROWS)
      .meta({
        description: `Rows of the directory: fields are the columns of its file (* — required in every row): ${columnsText}. A number becomes its decimal text, a boolean \`true\`/\`false\`, \`null\` an empty cell. The batch is one table: its columns are the fields present in any element; a field missing from an element is an empty cell there; a field missing from every element keeps the stored value. Another field — 400 with its path.`,
      }),
  })
  .meta({
    id: "DirectoryBatch",
    description:
      "Prices and stock are a full import per price list or warehouse: send all prices of a price list (all stock of a warehouse) in one request, a second request for the same price list deactivates the pairs of the first that it lacks. The other directories are upserted by key; `active` absent or empty keeps the stored activity (ADR-0130, ADR-0132).",
  });

const BatchRowError = z
  .object({
    /** Number of the element in `rows`, from 1. */
    row: z.number().int(),
    /** The field; absent for an error of the whole element. */
    column: z.string().optional(),
    code: z.enum(ORDER_ROW_ERROR_CODES),
    message: z.string(),
  })
  .meta({ id: "DirectoryBatchRowError" });

const DirectoryBatchResult = z
  .object({
    created: z.number().int(),
    updated: z.number().int(),
    /** Elements matching the stored row exactly: not written. */
    unchanged: z.number().int(),
    /** Prices or stock of a price list or warehouse of the batch missing from it. */
    deactivated: z.number().int(),
    /** Skipped elements; the other elements are imported. */
    errors: z.array(BatchRowError),
  })
  .meta({ id: "DirectoryBatchResult" });

const ConnectorRateLimited = ErrorResponse.extend({ code: z.literal("rate_limited") }).meta({
  id: "ConnectorRateLimited",
});

const Params = z.object({ projectId: z.uuid(), directory: z.enum(ORDER_DIRECTORIES) });

const badRequest = (reply: FastifyReply, message: string) =>
  reply.code(400).send({ statusCode: 400, error: "Bad Request", message });

export function connectorRoutes(
  service: DirectoryService,
  connector: ConnectorAuth,
): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      "/projects/:projectId/directories/:directory",
      {
        // Before the body is read: a request without a valid key costs no parsing.
        onRequest: connector.guard,
        bodyLimit: MAX_BATCH_BYTES,
        // A request with a valid key is journaled also when its body is refused.
        attachValidation: true,
        schema: {
          summary:
            "Load a batch of rows of a directory of orders with the API key of the project (ADR-0132)",
          params: Params,
          body: DirectoryBatch,
          response: {
            200: DirectoryBatchResult,
            400: ErrorResponse,
            401: ErrorResponse,
            413: ErrorResponse,
            429: ConnectorRateLimited,
          },
        },
      },
      async (request, reply) => {
        const key = connector.keyOf(request);
        if (request.validationError) {
          await service.journal(key);
          return badRequest(reply, request.validationError.message);
        }
        const { directory } = request.params;
        const batch = batchTable(directory, request.body.rows);
        if (!batch.ok) {
          await service.journal(key);
          return badRequest(reply, messages().orders.connectorUnknownField(batch.path, directory));
        }
        const result = await service.importBatch(key, directory, batch.table);
        if (!result.ok) {
          return badRequest(reply, result.reason === "invalid_file" ? result.message : "");
        }
        const { created, updated, unchanged, deactivated, errors } = result.value;
        request.log.info(
          {
            event: "orders.connector.import",
            project_id: key.projectId,
            api_key_id: key.id,
            directory,
            rows: request.body.rows.length,
            created,
            updated,
            unchanged,
            deactivated,
            errors: errors.length,
          },
          "connector batch imported",
        );
        return result.value;
      },
    );
  };
}
