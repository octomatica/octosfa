// Visits of a project in the admin app (task 1.11, RFC-0 «Исполнение», ADR-0003): the list with
// filters by local date and author, page by page, and the card of a visit with its answers by
// blocks and photos. Results are plain values; admin-routes.ts turns them into HTTP responses.
import { parseVisitConfig, type Template } from "@sfa/config";
import type { AppDatabase } from "@sfa/db";
import { z } from "zod";
import type { CurrentUser } from "../auth/index.ts";
import type { OutletSummary, VisitOutlets } from "../catalog/index.ts";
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
}

export interface CardBlock {
  key: string;
  title: string;
  questions: CardQuestion[];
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

/**
 * The template the visit was filled by: by `template_key` (ADR-0017); a visit stored before the
 * column existed has none, then the only template of the version, if there is exactly one.
 */
export function visitTemplate(document: unknown, templateKey: string | null): Template | undefined {
  const parsed = parseVisitConfig(document);
  if (!parsed.ok) return undefined;
  const { templates } = parsed.config;
  if (templateKey !== null) return templates.find((t) => t.key === templateKey);
  return templates.length === 1 ? templates[0] : undefined;
}

const cardTemplate = (t: Template) => ({
  key: t.key,
  title: t.title,
  blocks: t.blocks.map((b) => ({
    key: b.key,
    title: b.title,
    questions: b.questions.map((q) => ({ key: q.key, label: q.label, type: q.type })),
  })),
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
    const template = visitTemplate(document, visit.templateKey);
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
        template: template && cardTemplate(template),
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
