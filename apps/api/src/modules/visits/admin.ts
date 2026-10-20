// Visits of a project in the admin app (task 1.11, RFC-0 «Исполнение», ADR-0003): the list with
// filters by local date and author, page by page, and the card of a visit with its answers by
// blocks and photos. Results are plain values; admin-routes.ts turns them into HTTP responses.
import { parseVisitConfig, type Template } from "@sfa/config";
import type { AppDatabase } from "@sfa/db";
import { z } from "zod";
import type { CurrentUser } from "../auth/index.ts";
import type {
  OutletSummary,
  ProductSummary,
  VisitOutlets,
  VisitProducts,
} from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type {
  AdminProjectScope,
  AdminRole,
  ProjectLookup,
  ProjectMember,
} from "../projects/index.ts";
import type {
  PhotoRow,
  ProjectContext,
  VisitCursor,
  VisitDetail,
  VisitFilter,
  VisitRow,
} from "./repository.ts";
import type { DownloadUrl, PhotoStorage } from "./storage.ts";

/**
 * Roles that see every visit of a project: Platform admin and the Project admin. The client
 * observer gets the visits with reporting in slice 5 (MVP plan; RFC-5 hides fields such as names
 * from the client, which is not built yet). A supervisor sees only the visits of their team, and
 * teams come with the org structure of slice 4. Until then both get 403.
 */
export const VISIT_VIEWER_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin"];

/** Name shown for an author who is no longer a mobile member of the project. */
export const FORMER_MEMBER = "Former member";

export type AdminFailure =
  /** The project is not visible to the user, or it has no such visit: one answer for both. */
  | "not_found"
  /** The user sees the project but not its visits (observer before slice 5, supervisor before 4). */
  | "forbidden"
  /** The `cursor` is not one this API gave out. */
  | "invalid_cursor";

export type AdminResult<T> = { ok: true; value: T } | { ok: false; reason: AdminFailure };

const fail = (reason: AdminFailure) => ({ ok: false, reason }) as const;

/** Context of an admin request: the project and the user who reads it. */
type AdminContext = ProjectContext & { userId: string };

export interface VisitListQuery {
  from?: string | undefined;
  to?: string | undefined;
  userId?: string | undefined;
  /** Opaque, from `nextCursor` of the previous page. */
  cursor?: string | undefined;
  limit: number;
}

export interface VisitListItem extends VisitRow {
  author: ProjectMember;
  outlet: OutletSummary;
}

export interface VisitListPage {
  visits: VisitListItem[];
  /** `null` — this is the last page. */
  nextCursor: string | null;
}

/** A question of the visit's template as the card shows it; answers are matched by `key`. */
export interface CardQuestion {
  key: string;
  label: string;
  type: string;
  /** Unit of a `number` question. */
  unit?: string | undefined;
  /** Options of a `select` or `multiselect` question: the card shows answers by `label`. */
  options?: { key: string; label: string }[] | undefined;
}

export interface CardBlock {
  key: string;
  title: string;
  repeat: "single" | "per_product";
  /**
   * Rows of a `per_product` block (task 2.14): the SKU of its snapshot in display order, then SKU
   * answered outside it; `[]` for a `single` block.
   */
  products: CardProduct[];
  questions: CardQuestion[];
}

/** A SKU row with the attributes the device had for it in the snapshot (ADR-0027 п. 1). */
export interface CardProduct extends ProductSummary {
  /** `undefined` — the SKU is not in the snapshot of the block (a visit without context). */
  attrs: Record<string, string> | undefined;
}

export interface CardPhoto extends PhotoRow {
  /** Presigned GET of an uploaded photo; `undefined` while it waits for upload or without storage. */
  link: DownloadUrl | undefined;
}

export interface VisitCard extends Omit<VisitDetail, "photos"> {
  author: ProjectMember;
  outlet: OutletSummary;
  /** Template of the visit in its config version; `undefined` if it cannot be found. */
  template: { key: string; title: string; blocks: CardBlock[] } | undefined;
  /** ISO 4217 code of the money answers of its config version; `undefined` — not found. */
  currency: string | undefined;
  /**
   * ADR-0027: what the device evaluated conditions by, shown in the card — the outlet attributes
   * here, the SKU attributes on the rows. `undefined` — the visit came without context.
   */
  sentContext: { outlet: Record<string, string> } | undefined;
  photos: CardPhoto[];
}

/** What the admin service reads through: the read side of `visits` and public services. */
export interface VisitsAdminDeps {
  appDb: AppDatabase;
  visits: {
    list(ctx: ProjectContext, filter: VisitFilter): Promise<VisitRow[]>;
    get(ctx: ProjectContext, visitId: string): Promise<VisitDetail | undefined>;
  };
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  people: Pick<ProjectLookup, "mobileMembers">;
  outlets: Pick<VisitOutlets, "describe">;
  products: Pick<VisitProducts, "describe">;
  configs: ConfigDocuments;
  storage: PhotoStorage | undefined;
  now: () => Date;
}

// ---------------------------------------------------------------------------------------------
// Cursor: the position of the last row of a page, base64url of a JSON array. Opaque to clients.

const CursorShape = z.tuple([z.iso.date(), z.iso.datetime(), z.uuid()]);

export function encodeCursor(c: VisitCursor): string {
  return Buffer.from(JSON.stringify([c.localDate, c.startedAt.toISOString(), c.id])).toString(
    "base64url",
  );
}

/** `undefined` if `text` is not a cursor made by `encodeCursor`. */
export function decodeCursor(text: string): VisitCursor | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const parsed = CursorShape.safeParse(value);
  if (!parsed.success) return undefined;
  const [localDate, startedAt, id] = parsed.data;
  return { localDate, startedAt: new Date(startedAt), id };
}

// ---------------------------------------------------------------------------------------------

/** The config version of a visit: its template by `template_key` (ADR-0017) and its currency. */
export function visitTemplate(
  document: unknown,
  templateKey: string,
): { template: Template | undefined; currency: string | undefined } {
  const parsed = parseVisitConfig(document);
  if (!parsed.ok) return { template: undefined, currency: undefined };
  const { templates, currency } = parsed.config;
  return { template: templates.find((t) => t.key === templateKey), currency };
}

const Attributes = z.record(z.string(), z.string());

/** The stored context (ADR-0027 п. 1) as the upload accepted it. */
const StoredContext = z.object({
  outlet: Attributes.nullish(),
  snapshots: z
    .array(
      z.object({
        block: z.string(),
        products: z.array(z.object({ id: z.string(), attrs: Attributes.nullish() })),
      }),
    )
    .nullish(),
});

type Snapshots = Map<string, { id: string; attrs: Record<string, string> }[]>;

/** The stored context of a visit; `undefined` — none (or not readable). */
export function storedContext(
  context: unknown,
): { outlet: Record<string, string>; snapshots: Snapshots } | undefined {
  if (context === null || context === undefined) return undefined;
  const parsed = StoredContext.safeParse(context);
  if (!parsed.success) return undefined;
  return {
    outlet: parsed.data.outlet ?? {},
    snapshots: new Map(
      (parsed.data.snapshots ?? []).map((s) => [
        s.block,
        s.products.map((p) => ({ id: p.id, attrs: p.attrs ?? {} })),
      ]),
    ),
  };
}

/**
 * SKU rows of each `per_product` block of `t` (task 2.14): the snapshot of the visit in display
 * order, then SKU answered outside it (a visit without context), in the order of the answers.
 */
export function blockProductIds(
  t: Template,
  context: unknown,
  answered: readonly { questionKey: string; productId: string | null }[],
): Map<string, string[]> {
  const snapshots = new Map(
    [...(storedContext(context)?.snapshots ?? [])].map(([block, products]) => [
      block,
      products.map((p) => p.id),
    ]),
  );
  const blockOf = new Map(t.blocks.flatMap((b) => b.questions.map((q) => [q.key, b.key] as const)));
  const rows = new Map<string, string[]>();
  for (const b of t.blocks)
    if (b.repeat.mode === "per_product") rows.set(b.key, [...(snapshots.get(b.key) ?? [])]);
  for (const a of answered) {
    const block = blockOf.get(a.questionKey);
    const ids = block === undefined ? undefined : rows.get(block);
    if (ids && a.productId !== null && !ids.includes(a.productId)) ids.push(a.productId);
  }
  return rows;
}

const cardQuestion = (q: Template["blocks"][number]["questions"][number]): CardQuestion => ({
  key: q.key,
  label: q.label,
  type: q.type,
  ...(q.type === "number" && q.unit !== undefined ? { unit: q.unit } : {}),
  ...(q.type === "select" || q.type === "multiselect"
    ? { options: q.options.map((o) => ({ key: o.key, label: o.label })) }
    : {}),
});

/** Name shown for a SKU the card cannot read (not expected: answers name SKU by id, a foreign key). */
export const UNKNOWN_PRODUCT = "Unknown SKU";

export const cardTemplate = (
  t: Template,
  rows: Map<string, string[]>,
  products: Map<string, ProductSummary>,
  snapshots: Snapshots = new Map(),
) => ({
  key: t.key,
  title: t.title,
  blocks: t.blocks.map(
    (b): CardBlock => ({
      key: b.key,
      title: b.title,
      repeat: b.repeat.mode,
      products: (rows.get(b.key) ?? []).map((id) => ({
        ...(products.get(id) ?? { id, externalCode: "", name: UNKNOWN_PRODUCT }),
        attrs: snapshots.get(b.key)?.find((p) => p.id === id)?.attrs,
      })),
      questions: b.questions.map(cardQuestion),
    }),
  ),
});

export class VisitsAdmin {
  private readonly deps: VisitsAdminDeps;

  constructor(deps: VisitsAdminDeps) {
    this.deps = deps;
  }

  /** Context of the project if the user may see its visits. */
  private async context(user: CurrentUser, projectId: string): Promise<AdminResult<AdminContext>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return fail("not_found");
    if (!VISIT_VIEWER_ROLES.includes(scope.role)) return fail("forbidden");
    return { ok: true, value: { tenantId: scope.tenantId, projectId, userId: user.id } };
  }

  private async authors(ctx: AdminContext): Promise<Map<string, ProjectMember>> {
    const members = await this.deps.people.mobileMembers(ctx, ctx.projectId);
    return new Map(members.map((m) => [m.id, m]));
  }

  private async outlets(ctx: ProjectContext, ids: string[]): Promise<Map<string, OutletSummary>> {
    const rows = await this.deps.appDb.withContext(ctx, (tx) =>
      this.deps.outlets.describe(tx, [...new Set(ids)]),
    );
    return new Map(rows.map((o) => [o.id, o]));
  }

  /** Field workers and supervisors of the project: the «author» filter of the list. */
  async listAuthors(user: CurrentUser, projectId: string): Promise<AdminResult<ProjectMember[]>> {
    const ctx = await this.context(user, projectId);
    if (!ctx.ok) return ctx;
    return { ok: true, value: await this.deps.people.mobileMembers(ctx.value, projectId) };
  }

  async list(
    user: CurrentUser,
    projectId: string,
    query: VisitListQuery,
  ): Promise<AdminResult<VisitListPage>> {
    const scoped = await this.context(user, projectId);
    if (!scoped.ok) return scoped;
    const ctx = scoped.value;
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && !after) return fail("invalid_cursor");

    // One row more than asked: whether there is a next page.
    const rows = await this.deps.visits.list(ctx, {
      from: query.from,
      to: query.to,
      userId: query.userId,
      after,
      limit: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const [authors, outlets] = await Promise.all([
      this.authors(ctx),
      this.outlets(
        ctx,
        page.map((v) => v.outletId),
      ),
    ]);
    return {
      ok: true,
      value: {
        visits: page.map((v) => ({
          ...v,
          author: authorOf(authors, v.userId),
          outlet: outletOf(outlets, v),
        })),
        nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null,
      },
    };
  }

  async get(
    user: CurrentUser,
    projectId: string,
    visitId: string,
  ): Promise<AdminResult<VisitCard>> {
    const scoped = await this.context(user, projectId);
    if (!scoped.ok) return scoped;
    const ctx = scoped.value;
    const visit = await this.deps.visits.get(ctx, visitId);
    if (!visit) return fail("not_found");

    const [authors, { outlets, document }] = await Promise.all([
      this.authors(ctx),
      this.deps.appDb.withContext(ctx, async (tx) => ({
        outlets: await this.deps.outlets.describe(tx, [visit.outletId]),
        document: await this.deps.configs.find(tx, projectId, visit.configVersion),
      })),
    ]);
    const { template, currency } = visitTemplate(document, visit.templateKey);
    const sent = storedContext(visit.context);
    const rows = template
      ? blockProductIds(template, visit.context, [...visit.answers, ...visit.photos])
      : new Map<string, string[]>();
    const productIds = [...rows.values()].flat();
    const products =
      productIds.length === 0
        ? []
        : await this.deps.appDb.withContext(ctx, (tx) =>
            this.deps.products.describe(tx, productIds),
          );
    const now = this.deps.now();
    const { storage } = this.deps;
    const photos = await Promise.all(
      visit.photos.map(async (p) => ({
        ...p,
        link:
          p.uploadStatus === "uploaded" && storage
            ? await storage.downloadUrl(p.storageKey, now)
            : undefined,
      })),
    );
    return {
      ok: true,
      value: {
        ...visit,
        author: authorOf(authors, visit.userId),
        outlet: outletOf(new Map(outlets.map((o) => [o.id, o])), visit),
        template:
          template &&
          cardTemplate(template, rows, new Map(products.map((p) => [p.id, p])), sent?.snapshots),
        currency,
        sentContext: sent && { outlet: sent.outlet },
        photos,
      },
    };
  }
}

const authorOf = (authors: Map<string, ProjectMember>, id: string): ProjectMember =>
  authors.get(id) ?? { id, name: FORMER_MEMBER };

function outletOf(outlets: Map<string, OutletSummary>, v: VisitRow): OutletSummary {
  const outlet = outlets.get(v.outletId);
  // A visit references an outlet of its project (foreign key); outlets are never deleted (RFC-0).
  if (!outlet) throw new Error(`visit ${v.id}: outlet ${v.outletId} not visible in its project`);
  return outlet;
}
