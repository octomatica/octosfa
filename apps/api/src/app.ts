import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import cors from "@fastify/cors";
import swagger from "@fastify/swagger";
import websocket from "@fastify/websocket";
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
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { z } from "zod";
import type { ErrorReporter } from "./errors.ts";
import { healthRoutes } from "./health.ts";
import { bindLocale, messages, validatorCompiler } from "./i18n/index.ts";
import type { AccessLog } from "./modules/access-log/index.ts";
import type { Assistant } from "./modules/assistant/index.ts";
import type { Auth } from "./modules/auth/index.ts";
import type { Catalog } from "./modules/catalog/index.ts";
import { type Chat, MAX_FRAME_BYTES } from "./modules/chat/index.ts";
import type { Config } from "./modules/config/index.ts";
import type { Location } from "./modules/location/index.ts";
import type { Orders } from "./modules/orders/index.ts";
import type { Plans } from "./modules/plans/index.ts";
import type { Projects } from "./modules/projects/index.ts";
import { LATEST_APP_VERSION_HEADER, type Releases } from "./modules/releases/index.ts";
import type { Reports } from "./modules/reports/index.ts";
import { MIN_APP_VERSION_HEADER, type Sync } from "./modules/sync/index.ts";
import type { Tasks } from "./modules/tasks/index.ts";
import type { Visits } from "./modules/visits/index.ts";

/**
 * API surfaces (RFC-1 §«API», ADR-0002). Each has its own OpenAPI document in
 * `contracts/openapi/<surface>.yaml`; a route belongs to the surface whose prefix it has.
 */
export const SURFACES = {
  mobile: { prefix: "/api/mobile/v1", title: "OctoSFA mobile API" },
  admin: { prefix: "/api/admin/v1", title: "OctoSFA admin API" },
  /** Connectors of clients with the API key of a project (RFC-7 «Коннекторы», ADR-0133). */
  connector: { prefix: "/api/connector/v1", title: "OctoSFA connector API" },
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
  auth: Auth;
  /** The journal of Platform admin access (ADR-0085): its request hooks and its routes. */
  accessLog: Pick<AccessLog, "bindRequest" | "recordStatus" | "adminRoutes" | "actAsApiKey">;
  projects: Projects;
  catalog: Catalog;
  config: Config;
  visits: Visits;
  sync: Sync;
  plans: Plans;
  tasks: Tasks;
  reports: Reports;
  /** The messenger (ADR-0100): the same routes in both apps. */
  chat: Chat;
  /** The location log (ADR-0124): the batch of points, «Day map» and its settings. */
  location: Location;
  /**
   * Field orders (RFC-7): the directories of orders in the admin (ADR-0130), the API key of a
   * project and the batches of its connector (ADR-0133), acceptance from the phone (ADR-0132).
   */
  orders: Orders;
  /**
   * Releases of the mobile app (ADR-0069): the section «App versions» and the minimum and latest
   * version of every mobile response.
   */
  releases: Releases;
  /** The help assistant of the admin (ADR-0122). */
  assistant: Assistant;
  /** Sentry (task 0.11); unset — server errors are only logged. */
  errors?: ErrorReporter | undefined;
}

export interface AppOptions {
  /** The only origin allowed by CORS, for the admin API only. Unset: no cross-origin access. */
  adminOrigin?: string | undefined;
  /** Behind a reverse proxy: client IP (sign-in limits) from X-Forwarded-For. */
  trustProxy?: boolean;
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

type OpenApiDoc = ReturnType<typeof jsonSchemaTransformObject>;
const SCHEMA_REF = "#/components/schemas/";

/** Drops components/schemas not reachable from the paths (a component may reference others). */
export function pruneUnusedSchemas(doc: OpenApiDoc): OpenApiDoc {
  const { components = {} } = doc as { components?: { schemas?: Record<string, unknown> } };
  const schemas = components.schemas ?? {};
  const used = new Set<string>();
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node === null || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string" && value.startsWith(SCHEMA_REF)) {
        const name = value.slice(SCHEMA_REF.length);
        if (!used.has(name)) {
          used.add(name);
          visit(schemas[name]);
        }
      } else visit(value);
    }
  };
  visit(doc.paths);
  const kept = Object.fromEntries(Object.entries(schemas).filter(([name]) => used.has(name)));
  return { ...doc, components: { ...components, schemas: kept } } as OpenApiDoc;
}

/**
 * ADR-0094 п. 6: every admin operation takes `Accept-Language` (`ru` or `en`); `message` of a
 * refusal is in that language. A shared parameter, not a schema of each route: Fastify reads the
 * header as it is, nothing to validate.
 */
export function acceptLanguage(doc: OpenApiDoc): OpenApiDoc {
  // A new object each time: a shared one would become a YAML anchor.
  const ref = () => ({ $ref: "#/components/parameters/AcceptLanguage" });
  type Operation = { parameters?: unknown[] };
  const paths = (doc.paths ?? {}) as Record<string, Record<string, Operation>>;
  for (const item of Object.values(paths)) {
    for (const op of Object.values(item)) op.parameters = [...(op.parameters ?? []), ref()];
  }
  const { components = {} } = doc as { components?: Record<string, unknown> };
  const parameters = {
    AcceptLanguage: {
      name: "Accept-Language",
      in: "header",
      required: false,
      description:
        "Language of `message` in refusals and of the texts of import and publication errors: `ru…` — Russian, anything else — English (ADR-0094)",
      schema: { type: "string", example: "ru" },
    },
  };
  return { ...doc, components: { ...components, parameters } } as OpenApiDoc;
}

/**
 * ADR-0133 п. 4: every connector operation takes `Authorization: Bearer <API key of the project>`;
 * no key, an unknown, revoked or another project's key — 401.
 */
export function bearerApiKey(doc: OpenApiDoc): OpenApiDoc {
  const { components = {} } = doc as { components?: Record<string, unknown> };
  const securitySchemes = {
    ProjectApiKey: {
      type: "http",
      scheme: "bearer",
      description:
        "API key of the project (`sfa_…`), issued in the admin. Requests per key: 60 a minute, then 429 with `Retry-After`.",
    },
  };
  return {
    ...doc,
    components: { ...components, securitySchemes },
    security: [{ ProjectApiKey: [] }],
  } as OpenApiDoc;
}

/** Marks an operation whose body schema is optional; dropped by `optionalBodies`. */
const OPTIONAL_BODY = "x-optional-body";

/**
 * A body schema `.optional()` / `.nullish()` (ADR-0020: the body of `upload-url`). Fastify
 * validates a request without a body as `null`, so such a route takes `.nullish()`; the document
 * shows the inner schema as an optional body.
 */
function optionalBody(body: unknown): z.core.$ZodType | undefined {
  if (!(body instanceof z.ZodOptional)) return undefined;
  const inner = body.unwrap();
  return inner instanceof z.ZodNullable ? inner.unwrap() : inner;
}

/**
 * @fastify/swagger writes `requestBody.required: true` for every body schema: operations marked
 * OPTIONAL_BODY get `required: false`.
 */
export function optionalBodies(doc: OpenApiDoc): OpenApiDoc {
  type Operation = { [OPTIONAL_BODY]?: boolean; requestBody?: { required?: boolean } };
  const paths = (doc.paths ?? {}) as Record<string, Record<string, Operation>>;
  for (const item of Object.values(paths)) {
    for (const op of Object.values(item)) {
      if (!op?.[OPTIONAL_BODY]) continue;
      delete op[OPTIONAL_BODY];
      if (op.requestBody) op.requestBody.required = false;
    }
  }
  return doc;
}

/**
 * Builds the API without listening. The instance is not ready yet: tests may add routes before
 * `ready()` / `inject()`.
 */
export async function buildApp(deps: AppDeps, options: AppOptions = {}): Promise<App> {
  const app = Fastify({
    loggerInstance: deps.logger,
    genReqId: requestId,
    trustProxy: options.trustProxy ?? false,
    logController: new LogController({ requestIdLogLabel: "request_id" }),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook("onRequest", async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });
  // ADR-0085: every request runs in its own scope, so a Platform admin's transaction under a client
  // context writes the access log; the response sets the status of its rows.
  app.addHook("preHandler", deps.accessLog.bindRequest);
  app.addHook("onResponse", deps.accessLog.recordStatus);

  app.setErrorHandler<FastifyError>((err, request, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      // Client errors (validation, malformed body, ...) describe the request, not the server.
      request.log.info({ err }, "request rejected");
      return reply.code(status).send(err);
    }
    // Server errors may carry SQL and table names: logged (row values scrubbed by the `err`
    // serializer of logger.ts), never sent to the client.
    request.log.error({ err }, "request failed");
    deps.errors?.captureRequestError(err, request);
    return reply.code(500).send({
      statusCode: 500,
      error: "Internal Server Error",
      message: messages().common.internal,
      request_id: request.id,
    });
  });

  // The WebSocket of the messenger (ADR-0103): one route per app, frames of the app up to 16 KB.
  await app.register(websocket, { options: { maxPayload: MAX_FRAME_BYTES } });

  if (options.openapi) {
    const surface = SURFACES[options.openapi];
    await app.register(swagger, {
      openapi: {
        openapi: "3.0.3",
        info: { title: surface.title, version: "1" },
      },
      // Routes of other surfaces and infrastructure routes (health) stay out of the document.
      transform: (route) => {
        if (!route.url.startsWith(`${surface.prefix}/`)) {
          return { schema: { hide: true }, url: route.url };
        }
        const body = optionalBody(route.schema?.body);
        if (!body) return jsonSchemaTransform(route);
        const transformed = jsonSchemaTransform({ ...route, schema: { ...route.schema, body } });
        return { ...transformed, schema: { ...transformed.schema, [OPTIONAL_BODY]: true } };
      },
      // Schemas with an id (`.meta({ id })`) become components/schemas, referenced by `$ref`. The
      // registry is global: keep only the components this surface references.
      transformObject: (doc) => {
        const document = pruneUnusedSchemas(optionalBodies(jsonSchemaTransformObject(doc)));
        if (options.openapi === "admin") return acceptLanguage(document);
        return options.openapi === "connector" ? bearerApiKey(document) : document;
      },
    });
  }

  await app.register(healthRoutes, { db: deps.db });

  // Mobile routes of the modules. The app is native: no CORS.
  await app.register(
    async (mobile) => {
      // Every mobile response, errors included: the app learns the minimum on any request,
      // the outbox upload too (ADR-0044 п. 2); and the latest released version, once there is one
      // (ADR-0069 п. 6). The `sync` module refuses apps older than the same minimum.
      mobile.addHook("onRequest", async (_request, reply) => {
        const { min, latest } = await deps.releases.versions();
        reply.header(MIN_APP_VERSION_HEADER, min);
        if (latest !== undefined) reply.header(LATEST_APP_VERSION_HEADER, latest);
      });
      await mobile.register(deps.auth.mobileRoutes);
      await mobile.register(deps.sync.mobileRoutes);
      await mobile.register(deps.visits.mobileRoutes);
      await mobile.register(deps.tasks.mobileRoutes);
      await mobile.register(deps.chat.mobileRoutes);
      await mobile.register(deps.location.mobileRoutes);
      await mobile.register(deps.orders.mobileRoutes);
    },
    { prefix: SURFACES.mobile.prefix },
  );
  // Admin routes of the modules. CORS only for the admin origin, with credentials (refresh cookie).
  await app.register(
    async (admin) => {
      // ADR-0094 п. 6: the texts of admin responses in the language of `Accept-Language`.
      admin.addHook("preValidation", bindLocale);
      if (options.adminOrigin) {
        // A list, not a string: other origins get no CORS headers at all. PUT — the draft of the
        // visit config (ADR-0028), PATCH — project settings (ADR-0031 п. 8); @fastify/cors allows
        // only GET, HEAD and POST by default.
        await admin.register(cors, {
          origin: [options.adminOrigin],
          credentials: true,
          methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
        });
      }
      await admin.register(deps.auth.adminRoutes);
      await admin.register(deps.projects.adminRoutes);
      await admin.register(deps.catalog.adminRoutes);
      await admin.register(deps.config.adminRoutes);
      await admin.register(deps.visits.adminRoutes);
      await admin.register(deps.plans.adminRoutes);
      await admin.register(deps.tasks.adminRoutes);
      await admin.register(deps.reports.adminRoutes);
      await admin.register(deps.chat.adminRoutes);
      await admin.register(deps.location.adminRoutes);
      await admin.register(deps.orders.adminRoutes);
      await admin.register(deps.accessLog.adminRoutes);
      await admin.register(deps.releases.adminRoutes);
      await admin.register(deps.assistant.adminRoutes);
    },
    { prefix: SURFACES.admin.prefix },
  );
  // Routes of connectors (ADR-0133): the API key of a project, no browser, no CORS; English texts.
  await app.register(deps.orders.connectorRoutes, { prefix: SURFACES.connector.prefix });

  return app;
}
