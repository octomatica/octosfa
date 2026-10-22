// Writing the access log (task 7.3, ADR-0085, slice 7 Г3): the one place every module goes through
// to reach client data is `AppDatabase.withContext`. Wrapped here, it adds to every transaction of
// a Platform admin's HTTP request under a client context a row of the journal, inside that very
// transaction: if the row cannot be written, the transaction and the request fail and nothing is
// read or written without a trace. One row per request, client and project (`ON CONFLICT`).
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { type AppDatabase, type SessionContext, sql, type Transaction } from "@sfa/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { CurrentUser } from "../auth/index.ts";
import { appendEntry } from "./repository.ts";

/** The HTTP request a transaction runs for; set for every request by `bind`. */
interface RequestScope {
  request: FastifyRequest;
  /** Key of the request's rows; made here, the client's `X-Request-Id` can repeat. */
  key: string;
  /** A row was appended (maybe rolled back since): the response sets its status. */
  touched: boolean;
}

export interface Recorder {
  /** `appDb` with the journal added to the transactions of Platform admin requests. */
  db: AppDatabase;
  /**
   * Global preHandler, callback style: runs the rest of the request (route preHandlers, handler)
   * in its scope. A preHandler, not onRequest: the body is parsed by then, and stream events of
   * parsing do not lose the scope.
   */
  bind(request: FastifyRequest, reply: FastifyReply, done: () => void): void;
  /** Key of the request's rows if a row was appended for it. */
  touchedKey(request: FastifyRequest): string | undefined;
}

export function createRecorder(
  appDb: AppDatabase,
  userOf: (request: FastifyRequest) => CurrentUser | undefined,
): Recorder {
  const scopes = new AsyncLocalStorage<RequestScope>();
  const byRequest = new WeakMap<FastifyRequest, RequestScope>();

  /** The row to append for a transaction, or none: not a request, not Platform admin, no client. */
  const entryFor = (ctx: SessionContext) => {
    const scope = scopes.getStore();
    if (!scope || ctx.tenantId === undefined) return undefined;
    const user = userOf(scope.request);
    if (!user?.isPlatformAdmin) return undefined;
    return { scope, user, tenantId: ctx.tenantId, projectId: ctx.projectId ?? null };
  };

  const db: AppDatabase = {
    withContext(ctx, fn, options) {
      const entry = entryFor(ctx);
      if (!entry) return appDb.withContext(ctx, fn, options);
      const { scope, user, tenantId, projectId } = entry;
      const { request } = scope;
      scope.touched = true;
      // A read-only transaction becomes one after the row: Postgres allows read write → read only
      // at any point, and the isolation level (repeatable read of a snapshot) stays as asked.
      const { accessMode, ...rest } = options ?? {};
      return appDb.withContext(
        ctx,
        async (tx: Transaction) => {
          await appendEntry(tx, {
            requestKey: scope.key,
            requestId: request.id,
            userId: user.id,
            tenantId,
            projectId,
            method: request.method,
            // The template, never the path: ids and the query stay out of the journal.
            route: request.routeOptions.url ?? "(no route)",
          });
          if (accessMode === "read only") await tx.execute(sql`SET TRANSACTION READ ONLY`);
          return fn(tx);
        },
        rest,
      );
    },
    ping: (timeoutMs) => appDb.ping(timeoutMs),
    listen: (channel, handlers) => appDb.listen(channel, handlers),
    close: () => appDb.close(),
  };

  return {
    db,
    bind(request, _reply, done) {
      const scope: RequestScope = { request, key: randomUUID(), touched: false };
      byRequest.set(request, scope);
      scopes.run(scope, done);
    },
    touchedKey(request) {
      const scope = byRequest.get(request);
      return scope?.touched ? scope.key : undefined;
    },
  };
}
