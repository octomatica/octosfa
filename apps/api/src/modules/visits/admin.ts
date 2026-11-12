// Visits of a project in the admin app (task 1.11, RFC-0 «Исполнение», ADR-0003): the list with
// filters by local date and author, page by page, and the card of a visit with its answers by
// blocks and photos. Results are plain values; admin-routes.ts turns them into HTTP responses.
import { type AnswerError, answerErrorSchema, parseVisitConfig, type Template } from "@sfa/config";
import type { AppDatabase } from "@sfa/db";
import { z } from "zod";
import { messages } from "../../i18n/index.ts";
import type { CurrentUser } from "../auth/index.ts";
import type {
  OutletSummary,
  ProductSummary,
  VisitOutlets,
  VisitProducts,
} from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { VisitOrder, VisitOrders } from "../orders/index.ts";
import type {
  AdminProjectScope,
  AdminRole,
  OrgStructure,
  ProjectLookup,
  ProjectMember,
  ProjectSettings,
} from "../projects/index.ts";
import { hiddenStaffName } from "../projects/index.ts";
import type { TaskSummary, VisitTasks } from "../tasks/index.ts";
import { clockSkewFlagged, durationFlag } from "./accept.ts";
import type {
  ProjectContext,
  QuestionPhoto,
  RejectionCursor,
  RejectionFilter,
  RejectionRow,
  TaskPhoto,
  TaskResultRow,
  VisitCursor,
  VisitDetail,
  VisitFilter,
  VisitRow,
} from "./repository.ts";
import type { DownloadUrl, PhotoStorage } from "./storage.ts";

/**
 * Roles that see the visits of a project: Platform admin and the Project admin — every visit, a
 * supervisor — those of their subtree (task 4.5, ADR-0053 п. 1), the client observer — every visit,
 * read only, with «Staff member» for names if the project hides them (ADR-0074 п. 1, 4).
 */
export const VISIT_VIEWER_ROLES: readonly AdminRole[] = [
  "platform_admin",
  "project_admin",
  "supervisor",
  "observer",
];

/** Roles that see the refused uploads: not the observer — the agency's own work (В1). */
export const REJECTION_VIEWER_ROLES: readonly AdminRole[] = [
  "platform_admin",
  "project_admin",
  "supervisor",
];

/** Name shown for an author who is no longer a mobile member of the project. */
const formerMember = () => messages().visits.formerMember;

export type AdminFailure =
  /** The project is not visible to the user, or it has no such visit: one answer for both. */
  | "not_found"
  /** The user sees the project but not this list (the observer: refused uploads, hidden authors). */
  | "forbidden"
  /** The `cursor` is not one this API gave out. */
  | "invalid_cursor"
  /** A filter by a person while names are hidden from the observer (ADR-0074 п. 4). */
  | "hidden_filter";

export type AdminResult<T> = { ok: true; value: T } | { ok: false; reason: AdminFailure };

const fail = (reason: AdminFailure) => ({ ok: false, reason }) as const;

/**
 * Context of an admin request: the project, the user who reads it and, for a supervisor, the
 * authors they see — their subtree (ADR-0053 п. 1); `undefined` — every author of the project.
 */
type AdminContext = ProjectContext & {
  userId: string;
  role: AdminRole;
  team: ReadonlySet<string> | undefined;
  /** The observer of a project that hides staff names: authors are «Staff member» (ADR-0074). */
  hideNames: boolean;
};

export interface VisitListQuery {
  from?: string | undefined;
  to?: string | undefined;
  userId?: string | undefined;
  status?: VisitRow["status"] | undefined;
  /** `true` — only planned visits, `false` — only unplanned (ADR-0036 п. 1). */
  planned?: boolean | undefined;
  /** Opaque, from `nextCursor` of the previous page. */
  cursor?: string | undefined;
  limit: number;
}

export interface VisitListItem extends VisitRow {
  author: ProjectMember;
  outlet: OutletSummary;
  /**
   * Duration against `min_minutes`/`max_minutes` of the template of the visit's version (ADR-0040
   * п. 4); `null` — within them, no limits, no duration or the template is not found.
   */
  durationFlag: "short" | "long" | null;
}

export interface RejectionListQuery {
  userId?: string | undefined;
  /** Opaque, from `nextCursor` of the previous page. */
  cursor?: string | undefined;
  limit: number;
}

/** A refused upload with its author and, if the project knows it, its outlet (task 4.5). */
export interface RejectionItem extends Omit<RejectionRow, "receivedAtExact" | "details"> {
  author: ProjectMember;
  /** `undefined` — no outlet sent, or not one of the project (an unknown outlet is a refusal too). */
  outlet: OutletSummary | undefined;
  /** `errors` of `invalid_answers` (ADR-0016); `undefined` — another refusal. */
  errors: AnswerError[] | undefined;
  /** Validator message of a 400; `undefined` — another refusal. */
  message: string | undefined;
}

export interface RejectionListPage {
  rejections: RejectionItem[];
  /** `null` — this is the last page. */
  nextCursor: string | null;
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

export interface CardPhoto extends QuestionPhoto {
  /** Presigned GET of an uploaded photo; `undefined` while it waits for upload or without storage. */
  link: DownloadUrl | undefined;
}

export interface CardTaskPhoto extends TaskPhoto {
  /** Presigned GET of an uploaded photo; `undefined` while it waits for upload or without storage. */
  link: DownloadUrl | undefined;
}

/** A task result of the visit with its task (task 4.9, ADR-0057 п. 4). */
export interface CardTaskResult extends Omit<TaskResultRow, "photos"> {
  /** `undefined` — not expected: a result refers to a task of its project (foreign key). */
  task: TaskSummary | undefined;
  photos: CardTaskPhoto[];
}

export interface VisitCard extends Omit<VisitDetail, "photos" | "taskResults"> {
  author: ProjectMember;
  outlet: OutletSummary;
  durationFlag: "short" | "long" | null;
  /** Template of the visit in its config version; `undefined` if it cannot be found. */
  template: CardTemplate | undefined;
  /** The reason of a cancelled visit with its current name; `undefined` — not cancelled. */
  cancelReason: { key: string; name: string } | undefined;
  /** RFC-1 «Время»: `device_time − received_at` of the first reception, seconds. */
  clockSkewSeconds: number;
  /** The skew exceeds `CLOCK_SKEW_LIMIT_SECONDS` (ADR-0040 п. 7). */
  clockSkewFlagged: boolean;
  /** ISO 4217 code of the money answers of its config version; `undefined` — not found. */
  currency: string | undefined;
  /**
   * ADR-0027: what the device evaluated conditions by, shown in the card — the outlet attributes
   * here, the SKU attributes on the rows. `undefined` — the visit came without context.
   */
  sentContext: { outlet: Record<string, string> } | undefined;
  photos: CardPhoto[];
  taskResults: CardTaskResult[];
  /** Orders made in the visit (task O.16, ADR-0140 п. 6). */
  orders: VisitOrder[];
}

export interface CardTemplate {
  key: string;
  title: string;
  /** RFC-2 `duration` of the template: the bounds of the duration flag. */
  duration: { minMinutes: number | undefined; maxMinutes: number | undefined };
  blocks: CardBlock[];
}

/** What the admin service reads through: the read side of `visits` and public services. */
export interface VisitsAdminDeps {
  appDb: AppDatabase;
  visits: {
    list(ctx: ProjectContext, filter: VisitFilter): Promise<VisitRow[]>;
    get(ctx: ProjectContext, visitId: string): Promise<VisitDetail | undefined>;
    rejections(ctx: ProjectContext, filter: RejectionFilter): Promise<RejectionRow[]>;
  };
  /** The subtree of a supervisor (`orgStructure` of `projects`, Г1). */
  org: OrgStructure;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  people: Pick<ProjectLookup, "mobileMembers">;
  /** Names of the cancellation reasons, hidden staff names (`projectSettings` of `projects`). */
  settings: Pick<ProjectSettings, "cancelReasons" | "hideStaffNames">;
  outlets: Pick<VisitOutlets, "describe">;
  products: Pick<VisitProducts, "describe">;
  /** Text and due date of the tasks of the results (`visitTasks` of `tasks`, task 4.9). */
  tasks: Pick<VisitTasks, "describe">;
  /** Orders made in a visit (`visitOrders` of `orders`, task O.16). */
  orders: VisitOrders;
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

// The journal of refused uploads: base64url of `[received_at with microseconds, id]`.

/** Postgres prints `timestamptz` in JSON with an offset and up to six digits of seconds. */
const RejectionCursorShape = z.tuple([z.iso.datetime({ offset: true }), z.uuid()]);

export function encodeRejectionCursor(c: RejectionCursor): string {
  return Buffer.from(JSON.stringify([c.receivedAt, c.id])).toString("base64url");
}

/** `undefined` if `text` is not a cursor made by `encodeRejectionCursor`. */
export function decodeRejectionCursor(text: string): RejectionCursor | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const parsed = RejectionCursorShape.safeParse(value);
  if (!parsed.success) return undefined;
  const [receivedAt, id] = parsed.data;
  return { receivedAt, id };
}

/** `details` of a journal row (ADR-0040 п. 9): `errors` of `invalid_answers` or `{ message }`. */
const StoredDetails = z.union([
  z.array(answerErrorSchema).transform((errors) => ({ errors, message: undefined })),
  z.object({ message: z.string() }).transform(({ message }) => ({ errors: undefined, message })),
]);

export function rejectionDetails(details: unknown): {
  errors: AnswerError[] | undefined;
  message: string | undefined;
} {
  const parsed = StoredDetails.safeParse(details);
  return parsed.success ? parsed.data : { errors: undefined, message: undefined };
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
const unknownProduct = () => messages().visits.unknownProduct;

export const cardTemplate = (
  t: Template,
  rows: Map<string, string[]>,
  products: Map<string, ProductSummary>,
  snapshots: Snapshots = new Map(),
): CardTemplate => ({
  key: t.key,
  title: t.title,
  duration: { minMinutes: t.duration?.min_minutes, maxMinutes: t.duration?.max_minutes },
  blocks: t.blocks.map(
    (b): CardBlock => ({
      key: b.key,
      title: b.title,
      repeat: b.repeat.mode,
      products: (rows.get(b.key) ?? []).map((id) => ({
        ...(products.get(id) ?? { id, externalCode: "", name: unknownProduct() }),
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
    const ctx = { tenantId: scope.tenantId, projectId, userId: user.id };
    // The structure as it is now: a member moved to another team leaves the old supervisor's view
    // with all their visits (ADR-0053 п. 1).
    const { team, hideNames } = await this.deps.appDb.withContext(ctx, async (tx) => ({
      team:
        scope.role === "supervisor"
          ? new Set(await this.deps.org.subtree(tx, projectId, user.id))
          : undefined,
      hideNames:
        scope.role === "observer" &&
        ((await this.deps.settings.hideStaffNames(tx, projectId)) ?? false),
    }));
    return { ok: true, value: { ...ctx, role: scope.role, team, hideNames } };
  }

  /** Mobile members of the project the user sees as authors: a supervisor — their subtree. */
  private async members(ctx: AdminContext): Promise<ProjectMember[]> {
    const members = await this.deps.people.mobileMembers(ctx, ctx.projectId);
    const { team } = ctx;
    return team ? members.filter((m) => team.has(m.id)) : members;
  }

  private async authors(ctx: AdminContext): Promise<Map<string, ProjectMember>> {
    const members = await this.deps.people.mobileMembers(ctx, ctx.projectId);
    return new Map(
      members.map((m) => [m.id, ctx.hideNames ? { id: m.id, name: hiddenStaffName() } : m]),
    );
  }

  private async outlets(ctx: ProjectContext, ids: string[]): Promise<Map<string, OutletSummary>> {
    const rows = await this.deps.appDb.withContext(ctx, (tx) =>
      this.deps.outlets.describe(tx, [...new Set(ids)]),
    );
    return new Map(rows.map((o) => [o.id, o]));
  }

  /** Templates of the config versions, for the duration flags of a page. */
  private async templates(
    ctx: ProjectContext,
    versions: number[],
  ): Promise<Map<number, Template[]>> {
    const distinct = [...new Set(versions)];
    if (distinct.length === 0) return new Map();
    return this.deps.appDb.withContext(ctx, async (tx) => {
      const found = new Map<number, Template[]>();
      for (const version of distinct) {
        const parsed = parseVisitConfig(await this.deps.configs.find(tx, ctx.projectId, version));
        found.set(version, parsed.ok ? parsed.config.templates : []);
      }
      return found;
    });
  }

  /**
   * Field workers and supervisors of the project — for a supervisor, of their subtree: the «author»
   * filter of the lists.
   */
  async listAuthors(user: CurrentUser, projectId: string): Promise<AdminResult<ProjectMember[]>> {
    const ctx = await this.context(user, projectId);
    if (!ctx.ok) return ctx;
    if (ctx.value.hideNames) return fail("forbidden");
    return { ok: true, value: await this.members(ctx.value) };
  }

  async list(
    user: CurrentUser,
    projectId: string,
    query: VisitListQuery,
  ): Promise<AdminResult<VisitListPage>> {
    const scoped = await this.context(user, projectId);
    if (!scoped.ok) return scoped;
    const ctx = scoped.value;
    if (ctx.hideNames && query.userId !== undefined) return fail("hidden_filter");
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && !after) return fail("invalid_cursor");
    // An author outside the subtree filters down to nothing, like an author with no visits.
    if (ctx.team && query.userId !== undefined && !ctx.team.has(query.userId)) {
      return { ok: true, value: { visits: [], nextCursor: null } };
    }

    // One row more than asked: whether there is a next page.
    const rows = await this.deps.visits.list(ctx, {
      from: query.from,
      to: query.to,
      userId: query.userId,
      userIds: ctx.team && [...ctx.team],
      status: query.status,
      planned: query.planned,
      after,
      limit: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const [authors, outlets, templates] = await Promise.all([
      this.authors(ctx),
      this.outlets(
        ctx,
        page.map((v) => v.outletId),
      ),
      this.templates(
        ctx,
        page.filter((v) => v.durationSeconds !== null).map((v) => v.configVersion),
      ),
    ]);
    return {
      ok: true,
      value: {
        visits: page.map((v) => {
          const template = templates.get(v.configVersion)?.find((t) => t.key === v.templateKey);
          return {
            ...v,
            author: authorOf(authors, v.userId),
            outlet: outletOf(outlets, v),
            durationFlag:
              template && v.status === "completed"
                ? durationFlag(template, v.durationSeconds)
                : null,
          };
        }),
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
    // A visit of another team is answered as one that does not exist (S4-3).
    if (!visit || (ctx.team && !ctx.team.has(visit.userId))) return fail("not_found");
    // Tasks are the agency's own work: the client observer gets no task results (ADR-0074 п. 1).
    const results = ctx.role === "observer" ? [] : visit.taskResults;

    const [authors, { outlets, document, reasons, tasks, orders }] = await Promise.all([
      this.authors(ctx),
      this.deps.appDb.withContext(ctx, async (tx) => ({
        outlets: await this.deps.outlets.describe(tx, [visit.outletId]),
        tasks: await this.deps.tasks.describe(tx, [...new Set(results.map((r) => r.taskId))]),
        orders: await this.deps.orders.ofVisit(tx, visit.id),
        document: await this.deps.configs.find(tx, projectId, visit.configVersion),
        reasons:
          visit.cancelReasonKey === null
            ? []
            : await this.deps.settings.cancelReasons(tx, projectId),
      })),
    ]);
    const reasonKey = visit.cancelReasonKey;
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
    // A photo deleted by retention (ADR-0086) has no link: the card shows when it was deleted.
    const link = async (p: { uploadStatus: string; storageKey: string; deletedAt: Date | null }) =>
      p.uploadStatus === "uploaded" && !p.deletedAt && storage
        ? await storage.downloadUrl(p.storageKey, now)
        : undefined;
    const photos = await Promise.all(
      visit.photos.map(async (p) => ({ ...p, link: await link(p) })),
    );
    const taskResults = await Promise.all(
      results.map(async (r) => ({
        ...r,
        task: tasks.find((t) => t.id === r.taskId),
        photos: await Promise.all(r.photos.map(async (p) => ({ ...p, link: await link(p) }))),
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
        // A cancelled visit was cut short on purpose: its duration is shown but not flagged.
        durationFlag:
          template && visit.status === "completed"
            ? durationFlag(template, visit.durationSeconds)
            : null,
        cancelReason:
          reasonKey === null
            ? undefined
            : {
                key: reasonKey,
                // A visit refers to a reason of its project (foreign key); reasons are never deleted.
                name: reasons.find((r) => r.key === reasonKey)?.name ?? reasonKey,
              },
        clockSkewSeconds: Math.round(
          (visit.deviceTime.getTime() - visit.receivedAt.getTime()) / 1000,
        ),
        clockSkewFlagged: clockSkewFlagged(visit.deviceTime, visit.receivedAt),
        sentContext: sent && { outlet: sent.outlet },
        photos,
        taskResults,
        orders,
      },
    };
  }

  /**
   * The journal of refused uploads (ADR-0040 п. 9, task 4.5): Platform admin and Project admin —
   * the whole project, a supervisor — their subtree; newest reception first, page by page.
   */
  async rejections(
    user: CurrentUser,
    projectId: string,
    query: RejectionListQuery,
  ): Promise<AdminResult<RejectionListPage>> {
    const scoped = await this.context(user, projectId);
    if (!scoped.ok) return scoped;
    const ctx = scoped.value;
    if (!REJECTION_VIEWER_ROLES.includes(ctx.role)) return fail("forbidden");
    const after = query.cursor === undefined ? undefined : decodeRejectionCursor(query.cursor);
    if (query.cursor !== undefined && !after) return fail("invalid_cursor");
    if (ctx.team && query.userId !== undefined && !ctx.team.has(query.userId)) {
      return { ok: true, value: { rejections: [], nextCursor: null } };
    }

    const rows = await this.deps.visits.rejections(ctx, {
      userId: query.userId,
      userIds: ctx.team && [...ctx.team],
      after,
      limit: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const outletIds = page.flatMap((r) => (r.outletId === null ? [] : [r.outletId]));
    const [authors, outlets] = await Promise.all([
      this.authors(ctx),
      outletIds.length === 0 ? new Map<string, OutletSummary>() : this.outlets(ctx, outletIds),
    ]);
    return {
      ok: true,
      value: {
        rejections: page.map(({ receivedAtExact, details, ...r }) => ({
          ...r,
          author: authorOf(authors, r.userId),
          outlet: r.outletId === null ? undefined : outlets.get(r.outletId),
          ...rejectionDetails(details),
        })),
        nextCursor:
          rows.length > query.limit && last
            ? encodeRejectionCursor({ receivedAt: last.receivedAtExact, id: last.id })
            : null,
      },
    };
  }
}

const authorOf = (authors: Map<string, ProjectMember>, id: string): ProjectMember =>
  authors.get(id) ?? { id, name: formerMember() };

function outletOf(outlets: Map<string, OutletSummary>, v: VisitRow): OutletSummary {
  const outlet = outlets.get(v.outletId);
  // A visit references an outlet of its project (foreign key); outlets are never deleted (RFC-0).
  if (!outlet) throw new Error(`visit ${v.id}: outlet ${v.outletId} not visible in its project`);
  return outlet;
}
