import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import swagger from "@fastify/swagger";
import type { AppDatabase } from "@sfa/db";
import Fastify, {
  type FastifyBaseLogger,
  type FastifyError,
  type FastifyInstance,
  LogController,
  type RawServerDefault,
} from "fastify";
import {
  jsonSchemaTransform,
  jsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { healthRoutes } from "./health.ts";

/**
 * API surfaces (RFC-1 §«API», ADR-0002). Each has its own OpenAPI document in
 * `contracts/openapi/<surface>.yaml`; a route belongs to the surface whose prefix it has.
 */
export const SURFACES = {
  mobile: { prefix: "/api/mobile/v1", title: "OctoSFA mobile API" },
  admin: { prefix: "/api/admin/v1", title: "OctoSFA admin API" },
} as const;

export type Surface = keyof typeof SURFACES;

export type App = FastifyInstance<
  RawServerDefault,
  IncomingMessage,
  ServerResponse,
  FastifyBaseLogger,
  ZodTypeProvider
>;

export interface AppDeps {
  db: Pick<AppDatabase, "ping">;
  logger: FastifyBaseLogger;
}

export interface AppOptions {
  /** Registers @fastify/swagger producing the document of this surface (OpenAPI generation). */
  openapi?: Surface;
}

export const REQUEST_ID_HEADER = "x-request-id";
/** A caller-supplied request id is kept only if it is this safe: it ends up in every log line. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

function requestId(req: IncomingMessage): string {
  const incoming = req.headers[REQUEST_ID_HEADER];
  return typeof incoming === "string" && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
}

/**
 * Builds the API without listening. The instance is not ready yet: tests may add routes before
 * `ready()` / `inject()`.
 */
export async function buildApp(deps: AppDeps, options: AppOptions = {}): Promise<App> {
  const app = Fastify({
    loggerInstance: deps.logger,
    genReqId: requestId,
    logController: new LogController({ requestIdLogLabel: "request_id" }),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook("onRequest", async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  app.setErrorHandler<FastifyError>((err, request, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      // Client errors (validation, malformed body, ...) describe the request, not the server.
      request.log.info({ err }, "request rejected");
      return reply.code(status).send(err);
    }
    // Server errors may carry SQL, table names or data: logged in full, never sent to the client.
    request.log.error({ err }, "request failed");
    return reply.code(500).send({
      statusCode: 500,
      error: "Internal Server Error",
      message: "Internal server error",
      request_id: request.id,
    });
  });

  if (options.openapi) {
    const surface = SURFACES[options.openapi];
    await app.register(swagger, {
      openapi: {
        openapi: "3.0.3",
        info: { title: surface.title, version: "1" },
      },
      // Routes of other surfaces and infrastructure routes (health) stay out of the document.
      transform: (route) =>
        route.url.startsWith(`${surface.prefix}/`)
          ? jsonSchemaTransform(route)
          : { schema: { hide: true }, url: route.url },
      // Schemas with an id (`.meta({ id })`) become components/schemas, referenced by `$ref`.
      transformObject: jsonSchemaTransformObject,
    });
  }

  await app.register(healthRoutes, { db: deps.db });

  await app.register(
    async (_mobile) => {
      // Mobile routes of the modules are registered here (from task 0.6).
    },
    { prefix: SURFACES.mobile.prefix },
  );
  await app.register(
    async (_admin) => {
      // Admin routes of the modules are registered here (from task 0.6).
    },
    { prefix: SURFACES.admin.prefix },
  );

  return app;
}
