// Requests of a connector with the API key of a project (task O.5, ADR-0133 п. 4–7): who is
// calling, the limit of requests per key, and a batch of JSON rows as the table of a directory file.
// One API process per environment (as the sign-in limit, ADR-0002): the counters live in memory.
import type { AppDatabase } from "@sfa/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import { messages } from "../../i18n/index.ts";
import type { ApiKeyActor } from "../access-log/index.ts";
import type { Table } from "../catalog/index.ts";
import { apiKeyHash, findKey, isApiKeyShape, touchKey } from "./api-keys.ts";
import { DIRECTORY_COLUMNS, type OrderDirectory } from "./rows.ts";

export interface ConnectorLimits {
  /** Requests per key in a minute (ADR-0133 п. 6). */
  perMinute: number;
}

export const CONNECTOR_LIMITS: ConnectorLimits = { perMinute: 60 };

/** `last_used_at` is written at most this often per key. */
const TOUCH_MS = 60_000;
const WINDOW_MS = 60_000;
/** Above this many counters, expired ones are swept. */
const SWEEP_THRESHOLD = 10_000;

/** The key a request was accepted with. */
export interface ConnectorKey {
  id: string;
  tenantId: string;
  projectId: string;
  prefix: string;
}

export interface ConnectorAuthDeps {
  appDb: AppDatabase;
  now: () => Date;
  limits: ConnectorLimits;
  /** `actAsApiKey` of `access-log`: the request's transactions write the journal (ADR-0133 п. 5). */
  actAsApiKey(request: FastifyRequest, key: ApiKeyActor): void;
}

const BEARER = /^Bearer[ \t]+(\S+)[ \t]*$/i;

export class ConnectorAuth {
  readonly #deps: ConnectorAuthDeps;
  readonly #keys = new WeakMap<FastifyRequest, ConnectorKey>();
  /** Fixed window per key: requests and the end of the window. */
  readonly #windows = new Map<string, { count: number; resetAt: number }>();
  /** Prefix of a key and the last time its use was written. */
  readonly #seen = new Map<string, { prefix: string; touchedAt: number }>();

  constructor(deps: ConnectorAuthDeps) {
    this.#deps = deps;
  }

  /**
   * Route `onRequest` hook: before the body is read. No key, a malformed, unknown or revoked key,
   * or the key of another project — 401, the same answer for each (the reason is only logged).
   * Over the limit — 429 with `Retry-After`.
   */
  readonly guard = async (request: FastifyRequest, reply: FastifyReply) => {
    const refuse = (reason: string, keyId?: string) => {
      request.log.info(
        { event: "orders.connector.refused", reason, ...(keyId ? { api_key_id: keyId } : {}) },
        "connector request refused",
      );
      return reply.code(401).header("www-authenticate", "Bearer").send({
        statusCode: 401,
        error: "Unauthorized",
        message: messages().orders.connectorUnauthorized,
      });
    };
    const match = BEARER.exec(request.headers.authorization ?? "");
    const secret = match?.[1];
    if (!secret) return refuse("missing");
    if (!isApiKeyShape(secret)) return refuse("malformed");
    const found = await findKey(this.#deps.appDb, apiKeyHash(secret));
    if (!found) return refuse("unknown");
    const projectId = String((request.params as { projectId?: unknown }).projectId ?? "");
    if (found.projectId !== projectId.toLowerCase()) return refuse("other_project", found.id);
    const wait = this.#hit(found.id);
    if (wait > 0) {
      request.log.info(
        { event: "orders.connector.rate_limited", api_key_id: found.id },
        "connector request over the limit",
      );
      return reply
        .code(429)
        .header("retry-after", String(wait))
        .send({
          statusCode: 429,
          error: "Too Many Requests",
          code: "rate_limited",
          message: messages().orders.connectorRateLimited(wait),
        });
    }
    const prefix = await this.#prefix(found.id, found);
    if (prefix === undefined) return refuse("revoked", found.id);
    const key = { ...found, prefix };
    this.#keys.set(request, key);
    this.#deps.actAsApiKey(request, { id: key.id, prefix });
  };

  /** The key of a request that passed `guard`. */
  keyOf(request: FastifyRequest): ConnectorKey {
    const key = this.#keys.get(request);
    if (!key) throw new Error("connector route without its guard");
    return key;
  }

  /** Seconds until the key may call again; 0 — this request counts and is allowed. */
  #hit(id: string): number {
    const now = this.#deps.now().getTime();
    if (this.#windows.size > SWEEP_THRESHOLD) {
      for (const [k, w] of this.#windows) if (w.resetAt <= now) this.#windows.delete(k);
    }
    const w = this.#windows.get(id);
    if (!w || w.resetAt <= now) {
      this.#windows.set(id, { count: 1, resetAt: now + WINDOW_MS });
      return 0;
    }
    if (w.count >= this.#deps.limits.perMinute) return Math.ceil((w.resetAt - now) / 1000);
    w.count += 1;
    return 0;
  }

  /** The prefix of the key; writes `last_used_at` at most once a minute per key. */
  async #prefix(id: string, ctx: { tenantId: string; projectId: string }) {
    const now = this.#deps.now();
    const seen = this.#seen.get(id);
    if (seen && now.getTime() - seen.touchedAt < TOUCH_MS) return seen.prefix;
    const prefix = await this.#deps.appDb.withContext(
      { tenantId: ctx.tenantId, projectId: ctx.projectId },
      (tx) => touchKey(tx, id, now),
    );
    if (prefix === undefined) {
      this.#seen.delete(id);
      return undefined;
    }
    if (this.#seen.size > SWEEP_THRESHOLD) {
      for (const [k, s] of this.#seen)
        if (now.getTime() - s.touchedAt >= TOUCH_MS) this.#seen.delete(k);
    }
    this.#seen.set(id, { prefix, touchedAt: now.getTime() });
    return prefix;
  }
}

/** A value of a field: text, a number, a boolean or `null` (an empty cell). */
export type ConnectorValue = string | number | boolean | null;

/** A batch of a connector as the table of a file, or the first unknown field. */
export function batchTable(
  directory: OrderDirectory,
  rows: readonly Record<string, ConnectorValue>[],
): { ok: true; table: Table } | { ok: false; path: string } {
  const known = DIRECTORY_COLUMNS[directory].columns.map((c) => c.name);
  const present = new Set<string>();
  for (const [index, row] of rows.entries()) {
    for (const field of Object.keys(row)) {
      if (!known.includes(field)) return { ok: false, path: `body/rows/${index}/${field}` };
      present.add(field);
    }
  }
  // Columns of the batch: the fields of any element, in the order of the file template.
  const header = known.filter((name) => present.has(name));
  const cell = (value: ConnectorValue | undefined) =>
    value === null || value === undefined ? "" : String(value);
  return {
    ok: true,
    table: {
      header,
      rows: rows.map((row, index) => ({
        row: index + 1,
        cells: header.map((name) => cell(row[name])),
      })),
    },
  };
}
