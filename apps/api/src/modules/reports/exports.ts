// Exports of reports to Excel and of photos to ZIP (task 5.9, ADR-0076): the API checks the rights,
// compiles the query and writes a `report_export` row; the worker runs it into a file under
// `exports/…` of the photo bucket. Only the user who asked sees an export, for 7 days; the download
// link is presigned for 24 hours.
import type { ReportFilter } from "@sfa/config";
import {
  type AppDatabase,
  and,
  desc,
  eq,
  gt,
  inArray,
  PgDialect,
  type ReportExportJob,
  reportExport,
  type SQL,
  sql,
} from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { currentLocale, messages } from "../../i18n/index.ts";
import type { CurrentUser } from "../auth/index.ts";
import type { OrderExports, OrderFilter } from "../orders/index.ts";
import type { PhotoStorage } from "../visits/index.ts";
import { localDate } from "./dates.ts";
import { filterIds, filterLines, safeFileName, sheetNames } from "./export-text.ts";
import { type PhotoFilter, photoConditions } from "./photos.ts";
import type { ScreenFilters } from "./screen.ts";
import type { ReportFailure, ReportsService } from "./service.ts";

/** RFC-5: the file is deleted after 7 days; the list shows the exports of these days. */
export const EXPORT_DAYS = 7;
/** RFC-5: a download link lives 24 hours (never past the export's own end). */
export const EXPORT_LINK_SECONDS = 24 * 3600;
/** RFC-5: up to 1 million rows (Excel holds 1,048,576). */
export const EXCEL_MAX_ROWS = 1_000_000;
/** RFC-5: up to 2000 photos at once. */
export const ZIP_MAX_PHOTOS = 2000;
/**
 * Exports of one user in one project queued or running at once (ADR-0076 п. 4): the worker runs
 * one export at a time, so a series of heavy ones would hold the queue for everyone.
 */
export const EXPORT_MAX_ACTIVE = 3;
/** A link shorter than this is not given: the export is about to end (ADR-0076 п. 8). */
export const EXPORT_LINK_MIN_SECONDS = 60;

export type ExportKind = "excel" | "zip" | "orders";
export type ExportStatus = "queued" | "running" | "done" | "failed";

export type ExportRequest =
  | { kind: "excel"; reportId: string; screen: ScreenFilters }
  | { kind: "zip"; filter: PhotoFilter }
  /** The orders of the admin list by its filters (task O.10, ADR-0136); `orders` prepares it. */
  | { kind: "orders"; filter: OrderFilter };

export interface ExportEntry {
  id: string;
  kind: ExportKind;
  status: ExportStatus;
  title: string;
  /** Name the browser saves the file under. */
  fileName: string;
  /** Rows or photos written so far. */
  done: number;
  /** Photos of a ZIP; `null` for Excel (unknown until the end). */
  total: number | null;
  sizeBytes: number | null;
  /** Code of a failure. */
  error: string | null;
  createdAt: Date;
  finishedAt: Date | null;
  expiresAt: Date;
  downloaded: boolean;
}

export type ExportFailure =
  | ReportFailure
  /** More photos than ZIP_MAX_PHOTOS match the filters. */
  | "too_many_photos"
  /** No photo matches the filters. */
  | "no_photos"
  /** The file is not ready (queued, running or failed). */
  | "not_ready"
  /** No photo storage configured: exports have nowhere to go. */
  | "no_storage"
  /** EXPORT_MAX_ACTIVE exports of the user in the project are still queued or running. */
  | "too_many_active";

export type ExportResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      reason: ExportFailure;
      message?: string | undefined;
      missing?: string[] | undefined;
    };

export interface ExportsDeps {
  service: Pick<ReportsService, "allowed" | "compileExport" | "photoScope">;
  appDb: AppDatabase;
  storage: PhotoStorage | undefined;
  /** The order list of `orders` (task O.10): its rights, filters and frozen queries. */
  orders: OrderExports;
  now: () => Date;
}

const dialect = new PgDialect();

/** Parameterised text of a compiled query, as the worker runs it (ADR-0076 п. 2). */
export function frozenQuery(query: SQL): { text: string; params: unknown[] } {
  const { sql: text, params } = dialect.sqlToQuery(query);
  return { text, params };
}

const fail = (reason: ExportFailure, message?: string) => ({ ok: false, reason, message }) as const;

const EXTENSION: Record<ExportKind, string> = { excel: "xlsx", zip: "zip", orders: "xlsx" };

type Row = typeof reportExport.$inferSelect;

function entry(row: Row): ExportEntry {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    title: row.title,
    fileName: `${safeFileName(row.title)}.${EXTENSION[row.kind]}`,
    done: row.doneCount,
    total: row.totalCount,
    sizeBytes: row.sizeBytes,
    error: row.error,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
    expiresAt: row.expiresAt,
    downloaded: row.downloadedAt !== null,
  };
}

/** Local time `YYYY-MM-DD HH:mm` in the project's time zone. */
function localTime(at: Date, timezone: string): string {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
  return `${localDate(at, timezone)} ${time}`;
}

export class ReportExports {
  private readonly deps: ExportsDeps;

  constructor(deps: ExportsDeps) {
    this.deps = deps;
  }

  /** Checks and compiles what was asked and queues it for the worker. */
  async create(
    user: CurrentUser,
    projectId: string,
    request: ExportRequest,
    log: FastifyBaseLogger,
  ): Promise<ExportResult<ExportEntry>> {
    if (this.deps.storage === undefined) return fail("no_storage");
    const prepared =
      request.kind === "excel"
        ? await this.prepareExcel(user, projectId, request)
        : request.kind === "zip"
          ? await this.prepareZip(user, projectId, request.filter)
          : await this.prepareOrders(user, projectId, request.filter);
    if (!prepared.ok) return prepared;
    const { tenantId, title, params, job, total } = prepared.value;
    const now = this.deps.now();
    const row = await this.deps.appDb.withContext(
      { tenantId, projectId, userId: user.id },
      async (tx): Promise<Row | undefined> => {
        // One creation per user and project at a time, so that parallel requests count each other.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`report_export:${projectId}:${user.id}`}))`,
        );
        const [active] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(reportExport)
          .where(
            and(
              eq(reportExport.projectId, projectId),
              eq(reportExport.createdBy, user.id),
              inArray(reportExport.status, ["queued", "running"]),
              gt(reportExport.expiresAt, now),
            ),
          );
        if ((active?.n ?? 0) >= EXPORT_MAX_ACTIVE) return undefined;
        const [inserted] = await tx
          .insert(reportExport)
          .values({
            tenantId,
            projectId,
            createdBy: user.id,
            kind: request.kind,
            reportId: request.kind === "excel" ? request.reportId : null,
            title,
            params,
            job,
            // The worker writes the file in the language of the request (ADR-0094 п. 8).
            locale: currentLocale(),
            totalCount: total,
            createdAt: now,
            updatedAt: now,
            expiresAt: new Date(now.getTime() + EXPORT_DAYS * 86_400_000),
          })
          .returning();
        return inserted as Row;
      },
    );
    if (row === undefined) return fail("too_many_active");
    log.info(
      { event: "reports.export", user_id: user.id, project_id: projectId, export_id: row.id },
      "export queued",
    );
    return { ok: true, value: entry(row) };
  }

  /** The user's own exports of the project in the last 7 days, newest first. */
  async list(user: CurrentUser, projectId: string): Promise<ExportResult<ExportEntry[]>> {
    const allowed = await this.deps.service.allowed(user, projectId);
    if (!allowed.ok) return allowed;
    const rows = await this.deps.appDb.withContext(
      { tenantId: allowed.value.tenantId, projectId, userId: user.id },
      (tx) =>
        tx
          .select()
          .from(reportExport)
          .where(this.own(projectId, user))
          .orderBy(desc(reportExport.createdAt), desc(reportExport.id)),
      { accessMode: "read only" },
    );
    return { ok: true, value: rows.map(entry) };
  }

  /** One own export; another user's, project's or tenant's, or an expired one — not found. */
  async get(
    user: CurrentUser,
    projectId: string,
    exportId: string,
  ): Promise<ExportResult<ExportEntry>> {
    const found = await this.find(user, projectId, exportId);
    return found.ok ? { ok: true, value: entry(found.value.row) } : found;
  }

  /**
   * A presigned link to the file of a finished export: 24 hours, never past its end. The first
   * one marks the export downloaded (the badge of the header stops counting it).
   */
  async download(
    user: CurrentUser,
    projectId: string,
    exportId: string,
  ): Promise<ExportResult<{ url: string; expiresAt: Date }>> {
    const storage = this.deps.storage;
    if (storage === undefined) return fail("no_storage");
    const found = await this.find(user, projectId, exportId);
    if (!found.ok) return found;
    const { row, tenantId } = found.value;
    if (row.status !== "done" || row.storageKey === null) return fail("not_ready");
    const now = this.deps.now();
    const ttl = Math.min(
      EXPORT_LINK_SECONDS,
      Math.floor((row.expiresAt.getTime() - now.getTime()) / 1000),
    );
    // About to end: as good as expired (a link of a few seconds would be dead on arrival).
    if (ttl < EXPORT_LINK_MIN_SECONDS) return fail("not_found");
    const link = await storage.downloadUrl(row.storageKey, now, {
      ttlSeconds: ttl,
      fileName: entry(row).fileName,
    });
    if (row.downloadedAt === null) {
      await this.deps.appDb.withContext({ tenantId, projectId, userId: user.id }, (tx) =>
        tx
          .update(reportExport)
          .set({ downloadedAt: now })
          .where(and(eq(reportExport.id, row.id), eq(reportExport.projectId, projectId))),
      );
    }
    return { ok: true, value: link };
  }

  private own(projectId: string, user: CurrentUser, exportId?: string) {
    return and(
      eq(reportExport.projectId, projectId),
      eq(reportExport.createdBy, user.id),
      gt(reportExport.expiresAt, this.deps.now()),
      ...(exportId === undefined ? [] : [eq(reportExport.id, exportId)]),
    );
  }

  private async find(
    user: CurrentUser,
    projectId: string,
    exportId: string,
  ): Promise<ExportResult<{ row: Row; tenantId: string }>> {
    const allowed = await this.deps.service.allowed(user, projectId);
    if (!allowed.ok) return allowed;
    const tenantId = allowed.value.tenantId;
    const [row] = await this.deps.appDb.withContext(
      { tenantId, projectId, userId: user.id },
      (tx) =>
        tx
          .select()
          .from(reportExport)
          .where(this.own(projectId, user, exportId)),
      { accessMode: "read only" },
    );
    if (row === undefined) return fail("not_found");
    return { ok: true, value: { row, tenantId } };
  }

  private async prepareExcel(
    user: CurrentUser,
    projectId: string,
    request: Extract<ExportRequest, { kind: "excel" }>,
  ): Promise<ExportResult<Prepared>> {
    const compiled = await this.deps.service.compileExport(
      user,
      projectId,
      request.reportId,
      request.screen,
      EXCEL_MAX_ROWS,
    );
    if (!compiled.ok) return compiled;
    const { scope, title, views, catalog, timezone, today } = compiled.value;
    const now = this.deps.now();
    // Period and filters of the screen are the same in every view: those of the main view (or the
    // first one exported) describe them.
    const main = (views.find((v) => v.index === 0) ?? views[0]) as (typeof views)[number];
    const filters = main.definition.filters as ReportFilter | undefined;
    const { names, exporter } = await this.names(
      scope.tenantId,
      projectId,
      user,
      filterIds(filters),
    );
    const sheets = sheetNames(views.map((v) => v.definition.title));
    const m = messages().reportTexts.export;
    const parameters: [string, string][] = [
      [m.report, title],
      // A line per sheet: its name, and the view's title when the name is not the title.
      ...views.map((v, i): [string, string] => {
        const name = sheets[i] as string;
        return [m.sheet, name === v.definition.title ? name : `${name}: ${v.definition.title}`];
      }),
      ...filterLines(filters, { catalog, today, names }),
      [m.timeZone, timezone],
      [m.exportedBy, exporter],
      [m.exportedAt, localTime(now, timezone)],
    ];
    const job: ReportExportJob = {
      kind: "excel",
      sheets: views.map((v, i) => ({
        name: sheets[i] as string,
        query: frozenQuery(v.compiled.query),
        columns: v.compiled.columns.map((c) => ({
          field: c.field,
          label: c.label,
          type: c.type,
          ...(c.grain === undefined ? {} : { grain: c.grain }),
          ...(c.currency === undefined ? {} : { currency: c.currency }),
          ...(c.options === undefined ? {} : { options: c.options }),
          ...(c.hidden === true ? { hidden: true } : {}),
        })),
        labelled: v.compiled.labelled,
      })),
      maxRows: EXCEL_MAX_ROWS,
      timezone,
      parameters,
    };
    return {
      ok: true,
      value: {
        tenantId: scope.tenantId,
        title: `${title} ${localDate(now, timezone)}`,
        params: {
          report_id: request.reportId,
          ...(request.screen.period === undefined ? {} : { period: request.screen.period }),
          ...(request.screen.date === undefined ? {} : { date: request.screen.date }),
          ...(request.screen.filters === undefined ? {} : { filters: request.screen.filters }),
        },
        job,
        total: null,
      },
    };
  }

  /**
   * The orders of the admin list (task O.10, ADR-0136 п. 5): `orders` checks the rights and freezes
   * the queries of its sheets; the lines of who and when are the same as a report's.
   */
  private async prepareOrders(
    user: CurrentUser,
    projectId: string,
    filter: OrderFilter,
  ): Promise<ExportResult<Prepared>> {
    if (filter.from !== undefined && filter.to !== undefined && filter.from > filter.to) {
      return fail("invalid", `body/to: ${messages().common.beforeFrom}`);
    }
    const plan = await this.deps.orders.prepare(user, projectId, filter, EXCEL_MAX_ROWS);
    if (!plan.ok) {
      if (plan.reason === "hidden_filter") {
        return fail("invalid", `body/user_id: ${messages().common.namesHidden}`);
      }
      return fail(plan.reason === "forbidden" ? "forbidden" : "not_found");
    }
    const { tenantId, title, params, sheets, maxRows, timezone, parameters } = plan.value;
    const { exporter } = await this.names(tenantId, projectId, user, []);
    const m = messages().reportTexts.export;
    const now = this.deps.now();
    return {
      ok: true,
      value: {
        tenantId,
        title,
        params,
        job: {
          kind: "excel",
          sheets,
          maxRows,
          timezone,
          parameters: [
            ...parameters,
            [m.timeZone, timezone],
            [m.exportedBy, exporter],
            [m.exportedAt, localTime(now, timezone)],
          ],
        },
        total: null,
      },
    };
  }

  private async prepareZip(
    user: CurrentUser,
    projectId: string,
    filter: PhotoFilter,
  ): Promise<ExportResult<Prepared>> {
    if (filter.from > filter.to) return fail("invalid", `body/to: ${messages().common.beforeFrom}`);
    const allowed = await this.deps.service.photoScope(user, projectId);
    if (!allowed.ok) return allowed;
    const { scope, team, hideNames } = allowed.value;
    if (hideNames && filter.userId !== undefined) {
      // As the photo feed: names are hidden from the observer, no filter by a person either.
      return fail("invalid", `body/user_id: ${messages().common.namesHidden}`);
    }
    // The observer's ZIP has the photos of their feed: without photos of tasks (ADR-0074 п. 1).
    const observer = scope.role === "observer";
    const where = sql.join(photoConditions(projectId, filter, team, observer), sql` AND `);
    const from = sql`rpt.fact_photo fp LEFT JOIN rpt.dim_outlet o ON o.outlet_id = fp.outlet_id`;
    const [counted] = await this.deps.appDb.withContext(
      { tenantId: scope.tenantId, projectId, userId: user.id },
      async (tx) =>
        (
          await tx.execute<{ n: number }>(sql`
            SELECT count(*)::int AS n
              FROM (SELECT 1 FROM ${from} WHERE ${where} LIMIT ${ZIP_MAX_PHOTOS + 1}) AS s`)
        ).rows,
      { accessMode: "read only" },
    );
    const total = counted?.n ?? 0;
    if (total === 0) return fail("no_photos", messages().reports.noPhotos);
    if (total > ZIP_MAX_PHOTOS) {
      return fail("too_many_photos", messages().reports.morePhotosThan(ZIP_MAX_PHOTOS));
    }
    // Names `date_outlet_question_N.jpg` (RFC-5): the worker numbers photos of the same date, outlet
    // and question in this order.
    const query = sql`
      SELECT to_char(fp.visit_date, 'YYYY-MM-DD') AS visit_date,
             coalesce(o.name, o.external_code, fp.outlet_id::text) AS outlet_name,
             coalesce(fp.question_key, 'task') AS question_key, fp.storage_key
        FROM ${from}
       WHERE ${where}
       ORDER BY fp.visit_date, outlet_name, question_key, fp.taken_at, fp.photo_id
       LIMIT ${ZIP_MAX_PHOTOS}`;
    const { tenantId } = scope;
    return {
      ok: true,
      value: {
        tenantId,
        title: messages().reportTexts.export.photos(filter.from, filter.to),
        params: {
          from: filter.from,
          to: filter.to,
          ...(filter.chain === undefined ? {} : { chain: filter.chain }),
          ...(filter.outletId === undefined ? {} : { outlet_id: filter.outletId }),
          ...(filter.userId === undefined ? {} : { user_id: filter.userId }),
          ...(filter.questionKey === undefined ? {} : { question_key: filter.questionKey }),
          ...(filter.productId === undefined ? {} : { product_id: filter.productId }),
        },
        job: { kind: "zip", query: frozenQuery(query), maxPhotos: ZIP_MAX_PHOTOS },
        total,
      },
    };
  }

  /** Names of the ids in the filters (marts) and of the user who asks. */
  private names(tenantId: string, projectId: string, user: CurrentUser, ids: string[]) {
    return this.deps.appDb.withContext(
      { tenantId, projectId, userId: user.id },
      async (tx) => {
        const names = new Map<string, string>();
        if (ids.length > 0) {
          const list = sql`${`{${ids.join(",")}}`}::uuid[]`;
          const rows = await tx.execute<{ id: string; name: string }>(sql`
            SELECT user_id::text AS id, name FROM rpt.dim_user WHERE user_id = ANY(${list})
            UNION ALL
            SELECT outlet_id::text, name FROM rpt.dim_outlet WHERE outlet_id = ANY(${list})
            UNION ALL
            SELECT product_id::text, name FROM rpt.dim_product WHERE product_id = ANY(${list})`);
          for (const r of rows.rows) if (r.name !== null) names.set(r.id, r.name);
        }
        const [me] = (
          await tx.execute<{ name: string | null; email: string }>(
            sql`SELECT name, email FROM "user" WHERE id = ${user.id}`,
          )
        ).rows;
        return { names, exporter: me?.name ?? me?.email ?? user.id };
      },
      { accessMode: "read only" },
    );
  }
}

interface Prepared {
  tenantId: string;
  title: string;
  params: Record<string, unknown>;
  job: ReportExportJob;
  total: number | null;
}
