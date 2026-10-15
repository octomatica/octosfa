import type { AppDatabase } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";

const HealthResponse = z.object({
  status: z.enum(["ok", "unavailable"]),
  checks: z.object({ database: z.enum(["ok", "unavailable"]) }),
});

/**
 * `GET /health`: 200 when the API can reach Postgres, 503 otherwise. Infrastructure route, not
 * part of the mobile or admin API (no OpenAPI document).
 */
export const healthRoutes: FastifyPluginAsyncZod<{ db: Pick<AppDatabase, "ping"> }> = async (
  app,
  { db },
) => {
  app.get(
    "/health",
    // Probes call it every few seconds: only failures are worth a log line.
    { logLevel: "warn", schema: { response: { 200: HealthResponse, 503: HealthResponse } } },
    async (request, reply) => {
      try {
        await db.ping();
        return { status: "ok" as const, checks: { database: "ok" as const } };
      } catch (err) {
        request.log.warn({ err }, "health-check: database unavailable");
        return reply.code(503).send({ status: "unavailable", checks: { database: "unavailable" } });
      }
    },
  );
};
