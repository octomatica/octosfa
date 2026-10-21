// Mobile pull and config download (RFC-1 «Синхронизация вниз», ADR-0019, ADR-0031, ADR-0041). Results are
// plain values; routes.ts turns them into HTTP responses.
import { createHash } from "node:crypto";
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { type CurrentUser, type MobileContext, mobileContext } from "../auth/index.ts";
import type {
  SyncAssortmentRow,
  SyncOutletRow,
  SyncOutlets,
  SyncProductListRow,
  SyncProductRow,
  SyncProducts,
} from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { SyncPlanRow, SyncPlans } from "../plans/index.ts";
import type { MobileSettings, ProjectSettings } from "../projects/index.ts";
import type { SyncTaskRow, SyncTasks } from "../tasks/index.ts";
import { decodeCursor, encodeCursor } from "./cursor.ts";

/** ADR-0019 п. 6: records per stream and page; a server constant, not a request parameter. */
export const PAGE_SIZE = 500;

/**
 * ADR-0019 п. 8: version of the format and scope rules of each stream. Raise it when a record gets
 * a new field or the scope rule changes (supervisor, slice 4): old cursors then give
 * `scope_changed` and devices download the stream once again.
 */
export const STREAM_VERSIONS = {
  outlets: 1,
  products: 1,
  product_lists: 1,
  outlet_assortment: 1,
  plans: 1,
  tasks: 1,
} as const;

/** Stream `outlets` (ADR-0019); kept by name for the tests of slice 1. */
export const OUTLETS_STREAM_VERSION = STREAM_VERSIONS.outlets;

export type StreamName = keyof typeof STREAM_VERSIONS;

export interface StreamRequest {
  /** `null` or missing — from the beginning. */
  cursor?: string | null | undefined;
}

export interface PullRequest {
  streams: { [S in StreamName]?: StreamRequest | null | undefined };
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
  /** Project settings for devices, read in the same snapshot (ADR-0031 п. 8, ADR-0041 п. 4). */
  settings: MobileSettings;
  streams: {
    outlets?: StreamPage<SyncOutletRow>;
    products?: StreamPage<SyncProductRow>;
    product_lists?: StreamPage<SyncProductListRow>;
    outlet_assortment?: StreamPage<SyncAssortmentRow>;
    plans?: StreamPage<SyncPlanRow>;
    tasks?: StreamPage<SyncTaskRow>;
  };
}

export type Result<T> = { ok: true; value: T } | { ok: false; reason: "forbidden" | "not_found" };

const forbidden = { ok: false, reason: "forbidden" } as const;

export interface SyncServiceDeps {
  appDb: AppDatabase;
  outlets: SyncOutlets;
  products: SyncProducts;
  configs: ConfigDocuments;
  plans: SyncPlans;
  tasks: SyncTasks;
  settings: Pick<ProjectSettings, "mobileSettings">;
  /** Clock of the plan window; tests move it. */
  now: () => Date;
}

/** Reads of one pull see one snapshot: records, scope fingerprints and config version agree. */
const SNAPSHOT = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

const SCOPE_CHANGED = {
  records: [],
  nextCursor: null,
  hasMore: false,
  scopeChanged: true,
} as const satisfies StreamPage<never>;

/**
 * Scope fingerprint from text (ADR-0031 п. 5): the first 6 bytes of its SHA-256 as an unsigned
 * integer, below 2⁴⁸ — exact in JS and Dart numbers.
 */
export function fingerprint(text: string): number {
  return createHash("sha256").update(text, "utf8").digest().readUIntBE(0, 6);
}

/**
 * Fingerprint of stream `outlets` (ADR-0019 п. 3, ADR-0041 п. 3): the greatest `change_seq` of
 * the user's assignments as is while no outlet is in the scope through the plan alone, so that
 * cursors given before the plan stay valid; otherwise the hash of it and those outlets.
 */
export const outletsScope = (assignments: number, planned: readonly string[]) =>
  planned.length === 0
    ? assignments
    : fingerprint(`${assignments}:${[...planned].sort().join(",")}`);

/**
 * Fingerprint of stream `plans` (ADR-0041 п. 2): 0 while every outlet of the user's plan is
 * active, otherwise the hash of the sorted deactivated ones, whose planned visits are not sent.
 */
export const plansScope = (inactiveOutlets: readonly string[]) =>
  inactiveOutlets.length === 0 ? 0 : fingerprint([...inactiveOutlets].sort().join(","));

/**
 * Fingerprint of stream `tasks` (ADR-0054 п. 6): the project's time zone, which gives `expires_at`
 * of every record — another zone sends the stream again.
 */
export const tasksScope = (timezone: string) => fingerprint(`tasks:${timezone}`);

/** Fingerprint of stream `product_lists`: the sorted ids of the needed lists. */
export const listsScope = (listIds: readonly string[]) =>
  fingerprint([...listIds].sort().join(","));

/** Fingerprint of stream `outlet_assortment`: the `outlets` fingerprint and the needed lists. */
export const assortmentScope = (outletScope: number, listIds: readonly string[]) =>
  fingerprint(`${outletScope}:${[...listIds].sort().join(",")}`);

/** A page of one stream: up to `limit` records with a number above `after`. */
type Fetch<R> = (after: number, limit: number) => Promise<R[]>;

/**
 * The page of a stream after `cursorText` (ADR-0019 п. 2–6). A cursor that does not decode, of
 * another version or another scope gives `scope_changed`, not 400: the client downloads again.
 */
async function streamPage<R extends { changeSeq: number }>(
  version: number,
  scope: number,
  cursorText: string | null | undefined,
  fetch: Fetch<R>,
): Promise<StreamPage<R>> {
  let after = 0;
  if (cursorText != null) {
    const cursor = decodeCursor(cursorText);
    if (!cursor || cursor.v !== version || cursor.scope !== scope) return SCOPE_CHANGED;
    after = cursor.seq;
  }
  const rows = await fetch(after, PAGE_SIZE + 1);
  const records = rows.slice(0, PAGE_SIZE);
  const last = records.at(-1);
  return {
    records,
    nextCursor: encodeCursor({ v: version, seq: last ? last.changeSeq : after, scope }),
    hasMore: rows.length > PAGE_SIZE,
    scopeChanged: false,
  };
}

export class SyncService {
  private readonly deps: SyncServiceDeps;

  constructor(deps: SyncServiceDeps) {
    this.deps = deps;
  }

  /** `POST /sync/pull` (ADR-0019 п. 7, ADR-0031): only the requested streams, always settings. */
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
      (tx) => this.snapshot(tx, ctx, projectId, request),
      SNAPSHOT,
    );
    const counts: Record<string, number | boolean> = {};
    for (const [name, page] of Object.entries(value.streams)) {
      counts[name] = page.records.length;
      counts[`${name}_scope_changed`] = page.scopeChanged;
    }
    log.info(
      {
        config_version: value.configVersion,
        streams: Object.keys(request.streams).filter(
          (k) => request.streams[k as StreamName] != null,
        ),
        ...counts,
      },
      "sync.pull",
    );
    return { ok: true, value };
  }

  private async snapshot(
    tx: Transaction,
    ctx: MobileContext,
    projectId: string,
    request: PullRequest,
  ): Promise<PullResult> {
    const { outlets, products, configs, plans } = this.deps;
    const settings = await this.deps.settings.mobileSettings(tx, projectId);
    if (!settings) throw new Error(`project ${projectId} not visible in its context`);
    const result: PullResult = {
      configVersion: await configs.currentVersion(tx, projectId),
      settings,
      streams: {},
    };
    const wanted = request.streams;
    // Scopes are computed only for the streams asked for, all in this snapshot.
    const from = plans.windowStart(settings.timezone, this.deps.now());
    let planOutletIds: string[] | undefined;
    const planOutletIdsOnce = async () => {
      planOutletIds ??= await plans.outletIds(tx, ctx.userId, from);
      return planOutletIds;
    };
    let outletScope: number | undefined;
    const outletScopeOnce = async () => {
      if (outletScope === undefined) {
        const scope = await outlets.scope(tx, ctx.userId, await planOutletIdsOnce());
        outletScope = outletsScope(scope.assignments, scope.planned);
      }
      return outletScope;
    };
    let listIds: string[] | undefined;
    const listIdsOnce = async () => {
      listIds ??= await products.listIds(
        tx,
        projectId,
        await configs.currentProductLists(tx, projectId),
      );
      return listIds;
    };

    if (wanted.outlets) {
      result.streams.outlets = await streamPage(
        STREAM_VERSIONS.outlets,
        await outletScopeOnce(),
        wanted.outlets.cursor,
        async (after, limit) =>
          outlets.page(tx, ctx.userId, await planOutletIdsOnce(), after, limit),
      );
    }
    if (wanted.products) {
      result.streams.products = await streamPage(
        STREAM_VERSIONS.products,
        0,
        wanted.products.cursor,
        (after, limit) => products.products(tx, projectId, after, limit),
      );
    }
    if (wanted.product_lists) {
      const ids = await listIdsOnce();
      result.streams.product_lists = await streamPage(
        STREAM_VERSIONS.product_lists,
        listsScope(ids),
        wanted.product_lists.cursor,
        (after, limit) => products.lists(tx, projectId, ids, after, limit),
      );
    }
    if (wanted.outlet_assortment) {
      const ids = await listIdsOnce();
      result.streams.outlet_assortment = await streamPage(
        STREAM_VERSIONS.outlet_assortment,
        assortmentScope(await outletScopeOnce(), ids),
        wanted.outlet_assortment.cursor,
        async (after, limit) =>
          products.assortment(
            tx,
            projectId,
            ctx.userId,
            await planOutletIdsOnce(),
            ids,
            after,
            limit,
          ),
      );
    }
    if (wanted.plans) {
      const inactive = await outlets.inactive(tx, await planOutletIdsOnce());
      result.streams.plans = await streamPage(
        STREAM_VERSIONS.plans,
        plansScope(inactive),
        wanted.plans.cursor,
        (after, limit) => plans.page(tx, ctx.userId, from, inactive, after, limit),
      );
    }
    if (wanted.tasks) {
      result.streams.tasks = await streamPage(
        STREAM_VERSIONS.tasks,
        tasksScope(settings.timezone),
        wanted.tasks.cursor,
        (after, limit) =>
          this.deps.tasks.page(tx, ctx.userId, from, settings.timezone, after, limit),
      );
    }
    return result;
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
