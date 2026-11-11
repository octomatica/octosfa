// Mobile pull and config download (RFC-1 «Синхронизация вниз», ADR-0019, ADR-0031, ADR-0041); the
// supervisor's scope, stream `team` and `team_status` (ADR-0056); stream `last_prices` (ADR-0068);
// the order streams and settings (task O.6, ADR-0131).
// Results are plain values; routes.ts turns them into HTTP responses.
import { createHash } from "node:crypto";
import { type AppDatabase, LAST_PRICE_DAYS, type Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { type CurrentUser, type MobileContext, mobileContext } from "../auth/index.ts";
import type {
  OutletScopeOf,
  SyncAssortmentRow,
  SyncOutletRow,
  SyncOutlets,
  SyncProductListRow,
  SyncProductRow,
  SyncProducts,
  VisitOutlets,
} from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type {
  KeyedAfter,
  SyncNamedRow,
  SyncOrderRow,
  SyncOrders,
  SyncOutletOrderDataRow,
  SyncPriceRow,
  SyncProductGroupRow,
  SyncStockRow,
} from "../orders/index.ts";
import type { SyncPlanRow, SyncPlans } from "../plans/index.ts";
import type {
  MobileSettings,
  OrgMember,
  OrgStructure,
  ProjectSettings,
} from "../projects/index.ts";
import type { SyncLastPriceRow, SyncLastPrices } from "../reports/index.ts";
import type { SyncTaskRow, SyncTasks } from "../tasks/index.ts";
import type { TeamVisits } from "../visits/index.ts";
import { decodeCursor, encodeCursor } from "./cursor.ts";
import { lastPulls, notePull } from "./repository.ts";

/** ADR-0019 п. 6: records per stream and page; a server constant, not a request parameter. */
export const PAGE_SIZE = 500;

/**
 * ADR-0019 п. 8: version of the format and scope rules of each stream. Raise it when a record gets
 * a new field or the scope rule changes (supervisor, slice 4): old cursors then give
 * `scope_changed` and devices download the stream once again.
 */
export const STREAM_VERSIONS = {
  // 2: `public_name` (ADR-0131 п. 1).
  outlets: 2,
  // 2: `weight_kg`, `vat_rate` (ADR-0131 п. 1).
  products: 2,
  product_lists: 1,
  outlet_assortment: 1,
  plans: 1,
  tasks: 1,
  team: 1,
  last_prices: 1,
  product_groups: 1,
  price_lists: 1,
  prices: 1,
  warehouses: 1,
  stock: 1,
  outlet_order_data: 1,
  orders: 1,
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
  /** The app shows a supervisor's team (ADR-0056 п. 1): without it the scope is the user alone. */
  team?: boolean | null | undefined;
}

export interface StreamPage<R> {
  records: R[];
  /** `null` only with `scopeChanged`. */
  nextCursor: string | null;
  hasMore: boolean;
  scopeChanged: boolean;
}

/** A member of a supervisor's team, stream `team` (ADR-0056 п. 2). */
export interface SyncTeamRow {
  id: string;
  name: string;
  role: "field_worker" | "supervisor";
  supervisorId: string | null;
  /** Position in the sorted team: the record number of the stream. */
  changeSeq: number;
}

/** One member's today in `team_status` (ADR-0056 п. 5). */
export interface TeamMemberStatus {
  userId: string;
  planned: number;
  plannedDone: number;
  completed: number;
  outsideGeofence: number;
  lastVisit: {
    outletId: string;
    outletName: string | null;
    startedAt: Date;
    finishedAt: Date | null;
  } | null;
  lastSyncAt: Date | null;
}

/** `team_status` (RFC-1, Г9): the team's today as of `computedAt`, a supervisor only. */
export interface TeamStatus {
  computedAt: Date;
  /** Today in the project's time zone, `YYYY-MM-DD`. */
  date: string;
  members: TeamMemberStatus[];
}

export interface PullResult {
  /** Current published config version; `null` — nothing is published. */
  configVersion: number | null;
  /** Project settings for devices, read in the same snapshot (ADR-0031 п. 8, ADR-0041 п. 4). */
  settings: MobileSettings;
  /** Only for a supervisor (ADR-0056 п. 5); his team can be empty. */
  teamStatus?: TeamStatus;
  streams: {
    outlets?: StreamPage<SyncOutletRow>;
    products?: StreamPage<SyncProductRow>;
    product_lists?: StreamPage<SyncProductListRow>;
    outlet_assortment?: StreamPage<SyncAssortmentRow>;
    plans?: StreamPage<SyncPlanRow>;
    tasks?: StreamPage<SyncTaskRow>;
    team?: StreamPage<SyncTeamRow>;
    last_prices?: StreamPage<SyncLastPriceRow>;
    product_groups?: StreamPage<SyncProductGroupRow>;
    price_lists?: StreamPage<SyncNamedRow>;
    prices?: StreamPage<SyncPriceRow>;
    warehouses?: StreamPage<SyncNamedRow>;
    stock?: StreamPage<SyncStockRow>;
    outlet_order_data?: StreamPage<SyncOutletOrderDataRow>;
    orders?: StreamPage<SyncOrderRow>;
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
  org: Pick<OrgStructure, "subtree" | "members">;
  visits: TeamVisits;
  outletNames: Pick<VisitOutlets, "describe">;
  settings: Pick<ProjectSettings, "mobileSettings">;
  lastPrices: SyncLastPrices;
  orders: SyncOrders;
  /** Clock of the plan window and of `team_status`; tests move it. */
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

/**
 * A fingerprint widened by a supervisor's team (ADR-0056 п. 3): as is without one — the scope of
 * a field worker and of a supervisor without a team stays what it was — otherwise the hash of it
 * and the sorted team, so that a member who joins or leaves gives `scope_changed`.
 */
export const withTeam = (scope: number | string, team: readonly string[]) =>
  team.length === 0 && typeof scope === "number"
    ? scope
    : fingerprint(`team:${[...team].sort().join(",")}:${scope}`);

/** Fingerprint of stream `team`: everything its records are made of, in their order. */
export const teamScope = (team: readonly SyncTeamRow[]) =>
  fingerprint(JSON.stringify(team.map((m) => [m.id, m.name, m.role, m.supervisorId])));

/**
 * The team of a supervisor (ADR-0056 п. 1): the active members of their subtree but themself,
 * sorted by id; numbered from 1 in that order for the cursor of stream `team`.
 */
export function teamOf(userId: string, subtree: readonly string[], members: readonly OrgMember[]) {
  const inSubtree = new Set(subtree);
  return members
    .filter((m) => m.id !== userId && inSubtree.has(m.id) && !m.deactivated)
    .filter((m) => m.role === "field_worker" || m.role === "supervisor")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(
      (m, i): SyncTeamRow => ({
        id: m.id,
        name: m.name,
        role: m.role as SyncTeamRow["role"],
        supervisorId: m.supervisorId,
        changeSeq: i + 1,
      }),
    );
}

/**
 * Fingerprint of stream `last_prices` (ADR-0068 п. 3): the flag and the `outlets` fingerprint of the
 * user themself — turning the flag either way or a change of the outlets gives `scope_changed`.
 */
export const lastPricesScope = (priceHint: boolean, outletScope: number) =>
  fingerprint(`last_prices:${priceHint}:${outletScope}`);

/** Days of stream `last_prices` (ADR-0068 п. 1): `days` back from `today`, today included. */
export function lastPricesFrom(today: string, days: number): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return d.toISOString().slice(0, 10);
}

/**
 * Fingerprint of an order stream (ADR-0131 п. 2): its name and whether orders are on for the user
 * — turning them on or off either way gives `scope_changed`; `outlets` — also the `outlets`
 * fingerprint of the user themself (stream `outlet_order_data`).
 */
export const ordersScope = (stream: string, enabled: boolean, outlets?: number) =>
  fingerprint(
    enabled && outlets !== undefined ? `${stream}:true:${outlets}` : `${stream}:${enabled}`,
  );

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

/**
 * The page of a stream ordered by `(changeSeq, id)` after `cursorText` (ADR-0131 п. 5): as
 * {@link streamPage}, but the cursor also keeps the id of the last record, so records that share a
 * number are never split between pages.
 */
async function keyedStreamPage<R extends { changeSeq: number }>(
  version: number,
  scope: number,
  cursorText: string | null | undefined,
  idOf: (record: R) => string,
  fetch: (after: KeyedAfter, limit: number) => Promise<R[]>,
): Promise<StreamPage<R>> {
  let after: KeyedAfter = { seq: 0, id: undefined };
  if (cursorText != null) {
    const cursor = decodeCursor(cursorText);
    if (!cursor || cursor.v !== version || cursor.scope !== scope) return SCOPE_CHANGED;
    after = { seq: cursor.seq, id: cursor.id };
  }
  const rows = await fetch(after, PAGE_SIZE + 1);
  const records = rows.slice(0, PAGE_SIZE);
  const last = records.at(-1);
  const position = last ? { seq: last.changeSeq, id: idOf(last) } : after;
  return {
    records,
    nextCursor: encodeCursor({
      v: version,
      seq: position.seq,
      scope,
      ...(position.id !== undefined && { id: position.id }),
    }),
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
    // RFC-0: a supervisor's scope is their subtree — for an app that shows the team (ADR-0056
    // п. 1): an older one would take the team's plan for its own. A role change revokes the
    // sessions (ADR-0051 п. 4), so the role of the token is the current one.
    const supervisor =
      request.team === true &&
      user.memberships.some((m) => m.projectId === projectId && m.role === "supervisor");
    const value = await this.deps.appDb.withContext(
      ctx,
      (tx) => this.snapshot(tx, ctx, projectId, supervisor, request),
      SNAPSHOT,
    );
    // ADR-0056 п. 6: after the snapshot, in a short transaction of its own — the snapshot is read
    // only, and a pull that failed is not a sync.
    // A failed note costs one «last sync» of `team_status`, not the pull already read.
    try {
      await this.deps.appDb.withContext(ctx, (tx) => notePull(tx, ctx, this.deps.now()));
    } catch (err) {
      log.warn({ err }, "sync.pull: last pull time not saved");
    }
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
    supervisor: boolean,
    request: PullRequest,
  ): Promise<PullResult> {
    const { outlets, products, configs, plans, org } = this.deps;
    const settings = await this.deps.settings.mobileSettings(tx, projectId, ctx.userId);
    if (!settings) throw new Error(`project ${projectId} not visible in its context`);
    const result: PullResult = {
      configVersion: await configs.currentVersion(tx, projectId),
      settings,
      streams: {},
    };
    const wanted = request.streams;
    const now = this.deps.now();
    // ADR-0056 п. 1: a supervisor's scope is themself and their team, a field worker's — themself.
    const team = supervisor
      ? teamOf(
          ctx.userId,
          await org.subtree(tx, projectId, ctx.userId),
          await org.members(tx, projectId),
        )
      : [];
    const teamIds = team.map((m) => m.id);
    const userIds = [ctx.userId, ...teamIds];
    // Scopes are computed only for the streams asked for, all in this snapshot.
    const from = plans.windowStart(settings.timezone, now);
    let ownPlanOutletIds: string[] | undefined;
    const ownPlanOutletIdsOnce = async () => {
      ownPlanOutletIds ??= await plans.outletIds(tx, [ctx.userId], from);
      return ownPlanOutletIds;
    };
    let planOutletIds: string[] | undefined;
    const planOutletIdsOnce = async () => {
      planOutletIds ??=
        team.length === 0 ? await ownPlanOutletIdsOnce() : await plans.outletIds(tx, userIds, from);
      return planOutletIds;
    };
    const ownScope = async (): Promise<OutletScopeOf> => ({
      userIds: [ctx.userId],
      planOutletIds: await ownPlanOutletIdsOnce(),
    });
    const teamScopeOf = async (): Promise<OutletScopeOf> => ({
      userIds,
      planOutletIds: await planOutletIdsOnce(),
    });
    let ownOutletScope: number | undefined;
    const ownOutletScopeOnce = async () => {
      if (ownOutletScope === undefined) {
        const scope = await outlets.scope(tx, await ownScope());
        ownOutletScope = outletsScope(scope.assignments, scope.planned);
      }
      return ownOutletScope;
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
      // ADR-0056 п. 3: the team's outlets and the user's own (`own` of a record) both make it.
      let scope = await ownOutletScopeOnce();
      if (team.length > 0) {
        const all = await outlets.scope(tx, await teamScopeOf());
        scope = withTeam(`${outletsScope(all.assignments, all.planned)}:${scope}`, teamIds);
      }
      result.streams.outlets = await streamPage(
        STREAM_VERSIONS.outlets,
        scope,
        wanted.outlets.cursor,
        async (after, limit) =>
          outlets.page(tx, await teamScopeOf(), await ownScope(), after, limit),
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
        assortmentScope(await ownOutletScopeOnce(), ids),
        wanted.outlet_assortment.cursor,
        async (after, limit) =>
          // RFC-1, Г8: SKU only of the user's own outlets — a visit starts only there.
          products.assortment(
            tx,
            projectId,
            ctx.userId,
            await ownPlanOutletIdsOnce(),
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
        withTeam(plansScope(inactive), teamIds),
        wanted.plans.cursor,
        (after, limit) => plans.page(tx, userIds, from, inactive, after, limit),
      );
    }
    if (wanted.tasks) {
      result.streams.tasks = await streamPage(
        STREAM_VERSIONS.tasks,
        withTeam(tasksScope(settings.timezone), teamIds),
        wanted.tasks.cursor,
        (after, limit) =>
          this.deps.tasks.page(tx, userIds, ctx.userId, from, settings.timezone, after, limit),
      );
    }
    if (wanted.last_prices) {
      // ADR-0068 п. 3: prices of the user's own outlets — a visit starts only there; none when the
      // project's flag is off.
      const from = lastPricesFrom(plans.today(settings.timezone, now), LAST_PRICE_DAYS);
      result.streams.last_prices = await streamPage(
        STREAM_VERSIONS.last_prices,
        lastPricesScope(settings.priceHint, await ownOutletScopeOnce()),
        wanted.last_prices.cursor,
        async (after, limit) =>
          settings.priceHint
            ? this.deps.lastPrices.page(
                tx,
                await outlets.ids(tx, await ownScope()),
                from,
                after,
                limit,
              )
            : [],
      );
    }
    await this.orderStreams(tx, ctx.userId, settings.orders.enabled, wanted, result.streams, {
      outletScope: ownOutletScopeOnce,
      outletIds: async () => outlets.ids(tx, await ownScope()),
      from,
      now,
    });
    if (wanted.team) {
      result.streams.team = await streamPage(
        STREAM_VERSIONS.team,
        teamScope(team),
        wanted.team.cursor,
        async (after, limit) => team.filter((m) => m.changeSeq > after).slice(0, limit),
      );
    }
    if (supervisor) {
      const inactive = await outlets.inactive(tx, await planOutletIdsOnce());
      result.teamStatus = await this.teamStatus(tx, teamIds, settings.timezone, inactive, now);
    }
    return result;
  }

  /**
   * The order streams asked for (RFC-7 «Синхронизация вниз», ADR-0131): empty while orders are off
   * for the user — the project's switch or «Может создавать заказы»; whole project for the
   * directories, the user's own outlets for `outlet_order_data`, their 90 days for `orders`.
   */
  private async orderStreams(
    tx: Transaction,
    userId: string,
    enabled: boolean,
    wanted: PullRequest["streams"],
    streams: PullResult["streams"],
    scope: {
      outletScope: () => Promise<number>;
      outletIds: () => Promise<string[]>;
      /** First day of promos and days off: the project's «yesterday», as stream `plans`. */
      from: string;
      now: Date;
    },
  ): Promise<void> {
    const orders = this.deps.orders;
    const project = async <R extends { changeSeq: number }>(
      name: "product_groups" | "price_lists" | "prices" | "warehouses" | "stock",
      fetch: (tx: Transaction, after: number, limit: number) => Promise<R[]>,
    ): Promise<StreamPage<R> | undefined> => {
      const request = wanted[name];
      if (!request) return undefined;
      return streamPage(
        STREAM_VERSIONS[name],
        ordersScope(name, enabled),
        request.cursor,
        async (after, limit) => (enabled ? fetch(tx, after, limit) : []),
      );
    };
    const groups = await project("product_groups", orders.productGroups);
    if (groups) streams.product_groups = groups;
    const priceLists = await project("price_lists", orders.priceLists);
    if (priceLists) streams.price_lists = priceLists;
    const prices = await project("prices", orders.prices);
    if (prices) streams.prices = prices;
    const warehouses = await project("warehouses", orders.warehouses);
    if (warehouses) streams.warehouses = warehouses;
    const stock = await project("stock", orders.stock);
    if (stock) streams.stock = stock;
    if (wanted.outlet_order_data) {
      // RFC-7: the user's own outlets — an order is made only there, as a visit.
      const outletScope = enabled ? await scope.outletScope() : undefined;
      streams.outlet_order_data = await keyedStreamPage(
        STREAM_VERSIONS.outlet_order_data,
        ordersScope("outlet_order_data", enabled, outletScope),
        wanted.outlet_order_data.cursor,
        (r) => r.outletId,
        async (after, limit) =>
          enabled
            ? orders.outletOrderData(tx, userId, await scope.outletIds(), scope.from, after, limit)
            : [],
      );
    }
    if (wanted.orders) {
      const now = scope.now;
      streams.orders = await streamPage(
        STREAM_VERSIONS.orders,
        ordersScope("orders", enabled),
        wanted.orders.cursor,
        async (after, limit) => (enabled ? orders.orders(tx, userId, now, after, limit) : []),
      );
    }
  }

  /** `team_status` (ADR-0056 п. 5): today of each team member, by the order of the team. */
  private async teamStatus(
    tx: Transaction,
    teamIds: readonly string[],
    timezone: string,
    inactiveOutlets: readonly string[],
    now: Date,
  ): Promise<TeamStatus> {
    const date = this.deps.plans.today(timezone, now);
    const planned = await this.deps.plans.plannedOn(tx, teamIds, date, inactiveOutlets);
    const visits = await this.deps.visits.day(tx, teamIds, date);
    const pulls = await lastPulls(tx, teamIds);
    const outletIds = [...new Set([...visits.values()].map((v) => v.lastVisit.outletId))];
    const names = new Map(
      (await this.deps.outletNames.describe(tx, outletIds)).map((o) => [o.id, o.name]),
    );
    return {
      computedAt: now,
      date,
      members: teamIds.map((userId) => {
        const day = visits.get(userId);
        return {
          userId,
          planned: planned.get(userId) ?? 0,
          plannedDone: day?.plannedDone ?? 0,
          completed: day?.completed ?? 0,
          outsideGeofence: day?.outsideGeofence ?? 0,
          lastVisit: day
            ? {
                outletId: day.lastVisit.outletId,
                outletName: names.get(day.lastVisit.outletId) ?? null,
                startedAt: day.lastVisit.startedAt,
                finishedAt: day.lastVisit.finishedAt,
              }
            : null,
          lastSyncAt: pulls.get(userId) ?? null,
        };
      }),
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
