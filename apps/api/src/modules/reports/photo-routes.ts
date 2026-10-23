// HTTP of the photo report under the admin prefix (`/api/admin/v1`, task 5.6, ADR-0067 п. 5).
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import { PHOTO_PAGE_SIZE, type PhotoReport, type PhotoReportPhoto } from "./photos.ts";

const ProjectParams = z.object({ projectId: z.uuid() });

const PhotoReportQuery = z.object({
  /** Visit day (the outlet's local date), inclusive. */
  from: z.iso.date(),
  to: z.iso.date(),
  /** Current chain of the outlet. */
  chain: z.string().min(1).max(200).optional(),
  outlet_id: z.uuid().optional(),
  user_id: z.uuid().optional(),
  question_key: z.string().min(1).max(100).optional(),
  product_id: z.uuid().optional(),
  /** Opaque, `next_cursor` of the previous page. */
  cursor: z.string().max(500).optional(),
  limit: z.coerce.number().int().min(1).max(PHOTO_PAGE_SIZE).default(PHOTO_PAGE_SIZE),
});

const PhotoReportItem = z
  .object({
    id: z.uuid(),
    /** Question of the photo; `null` — a photo of a task result. */
    question_key: z.string().nullable(),
    /** Label from the latest published version that has the question. */
    question_label: z.string().nullable(),
    task_id: z.uuid().nullable(),
    /** SKU of a per-SKU question. */
    product: z.object({ id: z.uuid(), name: z.string().nullable() }).nullable(),
    taken_at: z.iso.datetime(),
    /** `gallery` — the «из галереи» mark. */
    source: z.enum(["camera", "gallery"]),
    /** Taken before the visit day (the «старое фото» mark, RFC-4). */
    old_photo: z.boolean(),
    /**
     * The file was deleted by the project's photo retention (ADR-0086): no links, the row stays so
     * the feed and the counts of reports do not change.
     */
    deleted_at: z.iso.datetime().nullable(),
    /** Presigned GET of the 400 px thumbnail, or of the original while there is none. */
    thumb_url: z.string().nullable(),
    /** Presigned GET of the original; `null` when storage is not configured or the file deleted. */
    url: z.string().nullable(),
    /** Both links expire then (15 minutes). */
    url_expires_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "PhotoReportItem" });

const PhotoReportVisit = z
  .object({
    visit_id: z.uuid(),
    visit_date: z.iso.date(),
    started_at: z.iso.datetime(),
    status: z.enum(["completed", "cancelled"]),
    outlet: z.object({
      id: z.uuid(),
      name: z.string().nullable(),
      address: z.string().nullable(),
      chain: z.string().nullable(),
      /** IANA zone of the outlet; times of the feed are shown in it, as in the visit card. */
      timezone: z.string().nullable(),
    }),
    user: z.object({ id: z.uuid(), name: z.string().nullable() }),
    /** By the time they were taken: «до» and «после» side by side. */
    photos: z.array(PhotoReportItem),
  })
  .meta({ id: "PhotoReportVisit" });

const PhotoReportPage = z
  .object({
    /** Newest visits first; a visit cut by the page goes on with the same visit_id on the next. */
    visits: z.array(PhotoReportVisit),
    next_cursor: z.string().nullable(),
  })
  .meta({ id: "PhotoReportPage" });

const FAILURES = (m: Messages) =>
  ({
    not_found: [404, "Not Found", m.common.notFound],
    forbidden: [403, "Forbidden", m.reports.forbidden],
    invalid: [400, "Bad Request", m.common.invalidQuery],
  }) as const;

const photoBody = (p: PhotoReportPhoto) => ({
  id: p.id,
  question_key: p.questionKey,
  question_label: p.questionLabel,
  task_id: p.taskId,
  product: p.product,
  taken_at: p.takenAt.toISOString(),
  source: p.source,
  old_photo: p.oldPhoto,
  deleted_at: p.deletedAt?.toISOString() ?? null,
  thumb_url: p.thumbUrl,
  url: p.url,
  url_expires_at: p.urlExpiresAt?.toISOString() ?? null,
});

export function photoRoutes(report: PhotoReport, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    app.get(
      "/projects/:projectId/photo-report",
      {
        preHandler: auth.guard("admin"),
        schema: {
          summary: "The photo report: photos of visits with filters, by pages of up to 60",
          description:
            "From the marts (RFC-5 «Фотоотчёт», ADR-0067 п. 5); photos deleted by retention come without links, with `deleted_at` (ADR-0086). Platform admin and the Project admin — the whole project; a supervisor — their subtree, whatever the filters; the observer — the whole project, with «Staff member» instead of names and no `user_id` filter if the project hides staff names (ADR-0074).",
          params: ProjectParams,
          querystring: PhotoReportQuery,
          response: {
            200: PhotoReportPage,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const result = await report.page(currentUser(request), request.params.projectId, {
          from: q.from,
          to: q.to,
          chain: q.chain,
          outletId: q.outlet_id,
          userId: q.user_id,
          questionKey: q.question_key,
          productId: q.product_id,
          cursor: q.cursor,
          limit: q.limit,
        });
        if (!result.ok) {
          const failures = FAILURES(messages());
          const reason = result.reason in failures ? result.reason : "invalid";
          const [status, error, standard] = failures[reason as keyof typeof failures];
          return reply
            .code(status)
            .send({ statusCode: status, error, message: result.message ?? standard });
        }
        return {
          visits: result.value.visits.map((v) => ({
            visit_id: v.visitId,
            visit_date: v.visitDate,
            started_at: v.startedAt.toISOString(),
            status: v.status,
            outlet: v.outlet,
            user: v.user,
            photos: v.photos.map(photoBody),
          })),
          next_cursor: result.value.nextCursor,
        };
      },
    );
  };
}
