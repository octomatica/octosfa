// The photo report (RFC-5 «Фотоотчёт», task 5.6, ADR-0067 п. 5): a feed of photos from the marts,
// newest visits first and the photos of a visit side by side, by pages of up to 60 with a cursor;
// presigned links to the thumbnail (or the original when there is none) and the original.
import { type AppDatabase, type SQL, sql } from "@sfa/db";
import { z } from "zod";
import { messages } from "../../i18n/index.ts";
import type { CurrentUser } from "../auth/index.ts";
import { hiddenStaffName } from "../projects/index.ts";
import type { PhotoStorage } from "../visits/index.ts";
import type { ReportsResult, ReportsService } from "./service.ts";

/** Photos on a page (RFC-5). */
export const PHOTO_PAGE_SIZE = 60;

export interface PhotoReportQuery {
  /** Visit day, inclusive. */
  from: string;
  to: string;
  /** Current chain of the outlet (`dim_outlet`). */
  chain?: string | undefined;
  outletId?: string | undefined;
  userId?: string | undefined;
  questionKey?: string | undefined;
  productId?: string | undefined;
  /** Opaque, from `nextCursor` of the previous page. */
  cursor?: string | undefined;
  limit: number;
}

export interface PhotoReportPhoto {
  id: string;
  questionKey: string | null;
  questionLabel: string | null;
  taskId: string | null;
  product: { id: string; name: string | null } | null;
  takenAt: Date;
  source: "camera" | "gallery";
  oldPhoto: boolean;
  /** Deleted by the project's photo retention (ADR-0086): no links, the feed shows a plate. */
  deletedAt: Date | null;
  /** The thumbnail, or the original when there is none yet. */
  thumbUrl: string | null;
  url: string | null;
  urlExpiresAt: Date | null;
}

export interface PhotoReportVisit {
  visitId: string;
  visitDate: string;
  startedAt: Date;
  status: "completed" | "cancelled";
  outlet: {
    id: string;
    name: string | null;
    address: string | null;
    chain: string | null;
    /** IANA zone of the outlet: times of the card read as in the visit card (task 5.8). */
    timezone: string | null;
  };
  user: { id: string; name: string | null };
  photos: PhotoReportPhoto[];
}

export interface PhotoReportPage {
  /** A visit cut by the page goes on with the same `visitId` on the next one. */
  visits: PhotoReportVisit[];
  nextCursor: string | null;
}

// Cursor: the position of the last photo of a page in the feed's order, base64url of a JSON array.
// Times are Postgres text, so the next page compares microseconds, not the milliseconds of a Date.
const TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;
const CursorShape = z.tuple([
  z.iso.date(),
  z.string().regex(TIMESTAMP),
  z.uuid(),
  z.string().regex(TIMESTAMP),
  z.uuid(),
]);
type Cursor = z.infer<typeof CursorShape>;

export function encodePhotoCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString("base64url");
}

/** `undefined` if `text` is not a cursor made by `encodePhotoCursor`. */
export function decodePhotoCursor(text: string): Cursor | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const parsed = CursorShape.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

interface Row extends Record<string, unknown> {
  photo_id: string;
  visit_id: string;
  visit_date: string;
  started_at: Date;
  started_text: string;
  status: "completed" | "cancelled";
  user_id: string;
  user_name: string | null;
  outlet_id: string;
  outlet_name: string | null;
  outlet_address: string | null;
  outlet_chain: string | null;
  outlet_timezone: string | null;
  question_key: string | null;
  task_id: string | null;
  product_id: string | null;
  product_name: string | null;
  taken_at: Date;
  taken_text: string;
  source: "camera" | "gallery";
  old_photo: boolean;
  storage_key: string;
  has_thumb: boolean;
  deleted_at: Date | null;
}

/** Key of the 400 px thumbnail next to the original (ADR-0067 п. 2), as the worker writes it. */
export function thumbKey(storageKey: string): string {
  return storageKey.endsWith(".jpg")
    ? `${storageKey.slice(0, -".jpg".length)}_400.jpg`
    : `${storageKey}_400`;
}

/** Filters of the feed (without the cursor). */
export type PhotoFilter = Omit<PhotoReportQuery, "cursor" | "limit">;

/**
 * Conditions of the feed's filters over `rpt.fact_photo fp` joined with `rpt.dim_outlet o`:
 * the period, the filters, the supervisor's team. The ZIP export packs the same photos (ADR-0076
 * п. 5) but those deleted by retention; the feed shows them as deleted (ADR-0086).
 */
export function photoConditions(
  projectId: string,
  query: PhotoFilter,
  team: readonly string[] | undefined,
  /** The client's observer: photos of tasks are not shown (ADR-0074 п. 1). */
  observer = false,
  /** Photos deleted by retention too (the feed, ADR-0086); the ZIP has no file to pack. */
  withDeleted = false,
): SQL[] {
  const conditions = [
    sql`fp.project_id = ${projectId}`,
    sql`fp.visit_date BETWEEN ${query.from}::date AND ${query.to}::date`,
  ];
  if (!withDeleted) conditions.push(sql`fp.deleted_at IS NULL`);
  if (query.chain !== undefined) conditions.push(sql`o.chain = ${query.chain}`);
  if (query.outletId !== undefined) conditions.push(sql`fp.outlet_id = ${query.outletId}`);
  if (query.userId !== undefined) conditions.push(sql`fp.user_id = ${query.userId}`);
  if (query.questionKey !== undefined) conditions.push(sql`fp.question_key = ${query.questionKey}`);
  if (query.productId !== undefined) conditions.push(sql`fp.product_id = ${query.productId}`);
  // Photos of tasks are the agency's own work: not in the observer's feed (ADR-0074 п. 1).
  if (observer) conditions.push(sql`fp.task_id IS NULL`);
  if (team !== undefined) {
    conditions.push(sql`fp.user_id = ANY(${`{${team.join(",")}}`}::uuid[])`);
  }
  return conditions;
}

export interface PhotoReportDeps {
  service: Pick<ReportsService, "photoScope">;
  appDb: AppDatabase;
  storage: PhotoStorage | undefined;
  now: () => Date;
}

export class PhotoReport {
  private readonly deps: PhotoReportDeps;

  constructor(deps: PhotoReportDeps) {
    this.deps = deps;
  }

  async page(
    user: CurrentUser,
    projectId: string,
    query: PhotoReportQuery,
  ): Promise<ReportsResult<PhotoReportPage>> {
    if (query.from > query.to) {
      return {
        ok: false,
        reason: "invalid",
        message: `querystring/to: ${messages().common.beforeFrom}`,
      };
    }
    const after = query.cursor === undefined ? undefined : decodePhotoCursor(query.cursor);
    if (query.cursor !== undefined && after === undefined) {
      return {
        ok: false,
        reason: "invalid",
        message: `querystring/cursor: ${messages().common.notCursor}`,
      };
    }
    const allowed = await this.deps.service.photoScope(user, projectId);
    if (!allowed.ok) return allowed;
    const { scope, team, hideNames, questions } = allowed.value;
    if (hideNames && query.userId !== undefined) {
      // Names are hidden from the observer: no filter by a person either (ADR-0074 п. 4).
      return {
        ok: false,
        reason: "invalid",
        message: `querystring/user_id: ${messages().common.namesHidden}`,
      };
    }
    if (team !== undefined && team.length === 0)
      return { ok: true, value: { visits: [], nextCursor: null } };

    const conditions = photoConditions(projectId, query, team, scope.role === "observer", true);
    if (after !== undefined) {
      const [d, s, v, t, p] = after;
      // Visits newest first, the photos of a visit by the time they were taken.
      conditions.push(sql`(fp.visit_date < ${d}::date
        OR (fp.visit_date = ${d}::date AND (fv.started_at < ${s}::timestamptz
        OR (fv.started_at = ${s}::timestamptz AND (fp.visit_id < ${v}::uuid
        OR (fp.visit_id = ${v}::uuid AND (fp.taken_at, fp.photo_id) > (${t}::timestamptz, ${p}::uuid)))))))`);
    }
    const rows = await this.deps.appDb.withContext(
      { tenantId: scope.tenantId, projectId, userId: user.id },
      async (tx) =>
        (
          await tx.execute<Row>(sql`
            SELECT fp.photo_id, fp.visit_id, fp.visit_date::text AS visit_date, fv.started_at,
                   fv.started_at::text AS started_text, fv.status, fp.user_id, u.name AS user_name,
                   fp.outlet_id, o.name AS outlet_name, o.address AS outlet_address,
                   o.chain AS outlet_chain, o.timezone AS outlet_timezone, fp.question_key, fp.task_id, fp.product_id,
                   pr.name AS product_name, fp.taken_at, fp.taken_at::text AS taken_text, fp.source,
                   fp.old_photo, fp.storage_key, fp.thumb_at IS NOT NULL AS has_thumb,
                   fp.deleted_at
              FROM rpt.fact_photo fp
              JOIN rpt.fact_visit fv ON fv.visit_id = fp.visit_id
              LEFT JOIN rpt.dim_outlet o ON o.outlet_id = fp.outlet_id
              LEFT JOIN rpt.dim_user u ON u.project_id = fp.project_id AND u.user_id = fp.user_id
              LEFT JOIN rpt.dim_product pr ON pr.product_id = fp.product_id
             WHERE ${sql.join(conditions, sql` AND `)}
             ORDER BY fp.visit_date DESC, fv.started_at DESC, fp.visit_id DESC, fp.taken_at,
                      fp.photo_id
             LIMIT ${query.limit + 1}`)
        ).rows,
      { accessMode: "read only" },
    );
    const more = rows.length > query.limit;
    const kept = more ? rows.slice(0, query.limit) : rows;
    const now = this.deps.now();
    const visits: PhotoReportVisit[] = [];
    for (const r of kept) {
      let visit = visits.at(-1);
      if (visit?.visitId !== r.visit_id) {
        visit = {
          visitId: r.visit_id,
          visitDate: r.visit_date,
          startedAt: new Date(r.started_at),
          status: r.status,
          outlet: {
            id: r.outlet_id,
            name: r.outlet_name,
            address: r.outlet_address,
            chain: r.outlet_chain,
            timezone: r.outlet_timezone,
          },
          user: { id: r.user_id, name: hideNames ? hiddenStaffName() : r.user_name },
          photos: [],
        };
        visits.push(visit);
      }
      visit.photos.push(await this.photo(r, questions, now));
    }
    const last = kept.at(-1);
    return {
      ok: true,
      value: {
        visits,
        nextCursor:
          more && last
            ? encodePhotoCursor([
                last.visit_date,
                last.started_text,
                last.visit_id,
                last.taken_text,
                last.photo_id,
              ])
            : null,
      },
    };
  }

  private async photo(
    r: Row,
    questions: Map<string, string>,
    now: Date,
  ): Promise<PhotoReportPhoto> {
    const deleted = r.deleted_at !== null;
    const storage = deleted ? undefined : this.deps.storage;
    const original = storage ? await storage.downloadUrl(r.storage_key, now) : undefined;
    const thumb =
      storage && r.has_thumb ? await storage.downloadUrl(thumbKey(r.storage_key), now) : original;
    return {
      id: r.photo_id,
      questionKey: r.question_key,
      questionLabel: r.question_key === null ? null : (questions.get(r.question_key) ?? null),
      taskId: r.task_id,
      product: r.product_id === null ? null : { id: r.product_id, name: r.product_name },
      takenAt: new Date(r.taken_at),
      source: r.source,
      oldPhoto: r.old_photo,
      deletedAt: r.deleted_at === null ? null : new Date(r.deleted_at),
      thumbUrl: thumb?.url ?? null,
      url: original?.url ?? null,
      urlExpiresAt: original?.expiresAt ?? null,
    };
  }
}
