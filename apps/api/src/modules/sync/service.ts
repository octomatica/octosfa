// Mobile pull and config download (RFC-1 «Синхронизация вниз», ADR-0019). Results are plain
// values; routes.ts turns them into HTTP responses.
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { type CurrentUser, type MobileContext, mobileContext } from "../auth/index.ts";
import type { SyncOutletRow, SyncOutlets } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import { decodeCursor, encodeCursor } from "./cursor.ts";

/** ADR-0019 п. 6: records per stream and page; a server constant, not a request parameter. */
export const PAGE_SIZE = 500;

/**
 * ADR-0019 п. 8: version of the format and scope rules of stream `outlets`. Raise it when a record
 * gets a new field or the scope rule changes (supervisor, slice 4): old cursors then give
 * `scope_changed` and devices download the stream once again.
 */
export const OUTLETS_STREAM_VERSION = 1;

export interface StreamRequest {
  /** `null` or missing — from the beginning. */
  cursor?: string | null | undefined;
}

export interface PullRequest {
  streams: { outlets?: StreamRequest | null | undefined };
}

export interface StreamPage<R> {
  records: R[];
  /** `null` only with `scopeChanged`. */
  nextCursor: string | null;
  hasMore: boolean;
  scopeChanged: boolean;
}

export interface PullResult {
  /** Current published config version; `null` — nothing is published. */
  configVersion: number | null;
  streams: { outlets?: StreamPage<SyncOutletRow> };
}

export type Result<T> = { ok: true; value: T } | { ok: false; reason: "forbidden" | "not_found" };

const forbidden = { ok: false, reason: "forbidden" } as const;

export interface SyncServiceDeps {
  appDb: AppDatabase;
  outlets: SyncOutlets;
  configs: ConfigDocuments;
}

/** Reads of one pull see one snapshot: records, scope fingerprint and config version agree. */
const SNAPSHOT = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

const SCOPE_CHANGED = {
  records: [],
  nextCursor: null,
  hasMore: false,
  scopeChanged: true,
} as const satisfies StreamPage<never>;

export class SyncService {
  private readonly deps: SyncServiceDeps;

  constructor(deps: SyncServiceDeps) {
    this.deps = deps;
  }

  /** `POST /sync/pull` (ADR-0019 п. 7): only the requested streams. */
  async pull(
    user: CurrentUser,
    projectId: string,
    request: PullRequest,
    log: FastifyBaseLogger,
  ): Promise<Result<PullResult>> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return forbidden;
    const value = await this.deps.appDb.withContext(
      ctx,
      async (tx) => {
        const result: PullResult = {
          configVersion: await this.deps.configs.currentVersion(tx, projectId),
          streams: {},
        };
        const { outlets } = request.streams;
        if (outlets) result.streams.outlets = await this.outletsPage(tx, ctx, outlets.cursor);
        return result;
      },
      SNAPSHOT,
    );
    const page = value.streams.outlets;
    log.info(
      {
        config_version: value.configVersion,
        streams: Object.keys(request.streams).filter(
          (k) => request.streams[k as keyof PullRequest["streams"]] != null,
        ),
        ...(page ? { outlets: page.records.length, outlets_scope_changed: page.scopeChanged } : {}),
      },
      "sync.pull",
    );
    return { ok: true, value };
  }

  private async outletsPage(
    tx: Transaction,
    ctx: MobileContext,
    cursorText: string | null | undefined,
  ): Promise<StreamPage<SyncOutletRow>> {
    const scope = await this.deps.outlets.scope(tx, ctx.userId);
    let after = 0;
    if (cursorText != null) {
      // A cursor that does not decode, of another version or another scope: download again
      // (ADR-0019 п. 2), the client recovers by itself.
      const cursor = decodeCursor(cursorText);
      if (!cursor || cursor.v !== OUTLETS_STREAM_VERSION || cursor.scope !== scope) {
        return SCOPE_CHANGED;
      }
      after = cursor.seq;
    }
    const rows = await this.deps.outlets.page(tx, ctx.userId, after, PAGE_SIZE + 1);
    const records = rows.slice(0, PAGE_SIZE);
    const last = records.at(-1);
    return {
      records,
      nextCursor: encodeCursor({
        v: OUTLETS_STREAM_VERSION,
        seq: last ? last.changeSeq : after,
        scope,
      }),
      hasMore: rows.length > PAGE_SIZE,
      scopeChanged: false,
    };
  }

  /** `GET /config/{version}` (ADR-0019 п. 10): any published version of the project. */
  async config(
    user: CurrentUser,
    projectId: string,
    version: number,
  ): Promise<Result<{ id: string; document: unknown }>> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return forbidden;
    const found = await this.deps.appDb.withContext(ctx, (tx) =>
      this.deps.configs.findVersion(tx, projectId, version),
    );
    return found ? { ok: true, value: found } : { ok: false, reason: "not_found" };
  }
}
