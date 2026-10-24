// Which questions in visits go to the provider (RFC-6 «Архитектура» п. 1, ADR-0113 п. 5–6). The
// dispatcher reads the working tables of a project with its context and writes a
// `shelf_recognition` row per question in a visit that an active rule covers: `queued` within the
// month's limit, `over_limit` beyond it, `bad_photo` when not one photo arrived in time. The rows,
// not Valkey, are the queue: every queued row is (re)added to BullMQ by its id.
import { randomUUID } from "node:crypto";
import {
  MAX_REQUEST_PHOTOS,
  normalizeRecognition,
  type RecognitionRequest,
  type SkippedPhoto,
} from "@sfa/config";
import { type AppDatabase, sql, type Transaction } from "@sfa/db";
import type { ProjectContext } from "../marts/outbox.ts";

/** A question waits for its photos this long after the visit was received (RFC-6: 48 hours). */
export const WAIT_FOR_PHOTOS_HOURS = 48;
/**
 * Visits received in these days are looked at: a rule switched on later does not reach back (that
 * is the recount command of RFC-6, not the dispatcher), and the scan stays small.
 */
export const RECEIVED_WITHIN_DAYS = 7;
/** …and of these local days, so that only the recent partitions of `photo` are read. */
export const LOCAL_DATE_WITHIN_DAYS = 40;
/** Questions planned per project and round; the rest wait for the next round. */
export const PLAN_BATCH = 200;
/** Own brands sent from the SKU catalogue (the contract's limit). */
export const MAX_OWN_BRANDS = 200;

export interface PlanResult {
  /** Another worker plans the project right now. */
  busy: boolean;
  /** Rows written in this round, by status. */
  planned: { queued: number; over_limit: number; bad_photo: number };
  /** Every queued row of the project, new and old: their jobs (re)go to the queue. */
  queued: string[];
}

/** Lock of the project's planning: two workers would charge the limit twice. */
const planLock = (projectId: string) => sql`hashtextextended(${`recognition:${projectId}`}, 0)`;

export async function planProject(db: AppDatabase, project: ProjectContext): Promise<PlanResult> {
  return db.withContext(project, async (tx) => {
    const planned = { queued: 0, over_limit: 0, bad_photo: 0 };
    const locked = await tx.execute<{ locked: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock(${planLock(project.projectId)}) AS locked`,
    );
    if (!locked.rows[0]?.locked) return { busy: true, planned, queued: [] };
    const [settings] = (
      await tx.execute<{ photo_limit: number }>(sql`
        SELECT recognition_monthly_photo_limit AS photo_limit
          FROM project WHERE id = sfa_current_project_id()`)
    ).rows;
    const limit = settings?.photo_limit ?? 0;
    // A limit of 0 turns recognition off: nothing new is planned, rows queued before still run.
    if (limit > 0) {
      let used = await usedThisMonth(tx);
      const brands = new Map<string, string[]>();
      for (const c of await candidates(tx)) {
        let own = brands.get(c.rule_id);
        if (own === undefined) {
          own = await ownBrands(tx, c.category);
          brands.set(c.rule_id, own);
        }
        const id = randomUUID();
        const sent = c.uploaded.slice(0, MAX_REQUEST_PHOTOS);
        const skipped: SkippedPhoto[] = [
          ...c.pending.map((photo_id) => ({ photo_id, issue: "not_uploaded" as const })),
          ...c.uploaded
            .slice(MAX_REQUEST_PHOTOS)
            .map((photo_id) => ({ photo_id, issue: "not_sent" as const })),
        ];
        const request: RecognitionRequest = {
          request_id: id,
          category: c.category,
          own_brands: own,
          competitor_brands: c.competitor_brands,
          photos: sent.map((photo_id) => ({ photo_id, content_type: "image/jpeg" })),
        };
        let status: "queued" | "over_limit" | "bad_photo";
        let result: unknown = null;
        if (sent.length === 0) {
          status = "bad_photo";
          result = noPhotoResult(request, skipped);
        } else if (used + sent.length > limit) {
          status = "over_limit";
        } else {
          status = "queued";
          used += sent.length;
        }
        await tx.execute(sql`
          INSERT INTO shelf_recognition
                 (id, tenant_id, project_id, visit_id, local_date, question_key, rule_id,
                  rule_version, status, request, skipped_photos, charged_photos, result, finished_at)
          VALUES (${id}, sfa_current_tenant_id(), sfa_current_project_id(), ${c.visit_id},
                  ${c.local_date}, ${c.question_key}, ${c.rule_id}, ${c.rule_version}, ${status},
                  ${JSON.stringify(request)}::jsonb, ${JSON.stringify(skipped)}::jsonb,
                  ${status === "queued" ? sent.length : 0},
                  ${result === null ? null : JSON.stringify(result)}::jsonb,
                  ${status === "queued" ? null : sql`now()`})`);
        planned[status] += 1;
      }
    }
    const queued = (
      await tx.execute<{ id: string }>(sql`
        SELECT id FROM shelf_recognition WHERE status = 'queued' ORDER BY created_at, id`)
    ).rows.map((r) => r.id);
    return { busy: false, planned, queued };
  });
}

/** Photos charged this UTC month (RFC-6 «Стоимость»: the limit is per month). */
async function usedThisMonth(tx: Transaction): Promise<number> {
  const [row] = (
    await tx.execute<{ used: number }>(sql`
      SELECT coalesce(sum(charged_photos), 0)::int AS used
        FROM shelf_recognition
       WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`)
  ).rows;
  return row?.used ?? 0;
}

type Candidate = {
  visit_id: string;
  local_date: string;
  question_key: string;
  rule_id: string;
  rule_version: number;
  category: string | null;
  competitor_brands: string[];
  /** Uploaded photos in the order they were taken. */
  uploaded: string[];
  /** Photos still not uploaded. */
  pending: string[];
};

/**
 * Questions in completed visits with a photo answer (single block, not removed by a correction)
 * that an active rule covers and that have no row yet; ready when every photo is uploaded or the
 * visit waited 48 hours. A question in two active rules goes by the older rule.
 */
async function candidates(tx: Transaction): Promise<Candidate[]> {
  const rows = await tx.execute<Candidate>(sql`
    WITH covered AS (
      SELECT DISTINCT ON (p.visit_id, p.question_key)
             p.visit_id, v.local_date, p.question_key, r.id AS rule_id, v.received_at
        FROM photo p
        JOIN visit v ON v.id = p.visit_id AND v.local_date = p.local_date
        JOIN recognition_rule r
          ON r.active AND p.question_key = ANY(r.question_keys) AND v.local_date >= r.active_from
       WHERE p.local_date >= current_date - ${LOCAL_DATE_WITHIN_DAYS}::int
         AND v.status = 'completed'
         AND v.received_at > now() - make_interval(days => ${RECEIVED_WITHIN_DAYS}::int)
         AND p.question_key IS NOT NULL AND p.product_id IS NULL AND p.removed_at IS NULL
         AND NOT EXISTS (
               SELECT 1 FROM shelf_recognition s
                WHERE s.visit_id = p.visit_id AND s.question_key = p.question_key)
       ORDER BY p.visit_id, p.question_key, r.created_at, r.id
    )
    SELECT c.visit_id, c.local_date::text AS local_date, c.question_key, r.id AS rule_id,
           r.version AS rule_version, r.category, r.competitor_brands,
           coalesce(array_agg(p.id::text ORDER BY p.taken_at, p.id)
                      FILTER (WHERE p.upload_status = 'uploaded'), '{}') AS uploaded,
           coalesce(array_agg(p.id::text ORDER BY p.taken_at, p.id)
                      FILTER (WHERE p.upload_status <> 'uploaded'), '{}') AS pending
      FROM covered c
      JOIN recognition_rule r ON r.id = c.rule_id
      JOIN photo p
        ON p.visit_id = c.visit_id AND p.local_date = c.local_date
       AND p.question_key = c.question_key AND p.product_id IS NULL AND p.removed_at IS NULL
     GROUP BY c.visit_id, c.local_date, c.question_key, c.received_at, r.id
    HAVING count(*) FILTER (WHERE p.upload_status <> 'uploaded') = 0
        OR c.received_at < now() - make_interval(hours => ${WAIT_FOR_PHOTOS_HOURS}::int)
     ORDER BY c.received_at, c.visit_id, c.question_key
     LIMIT ${PLAN_BATCH}::int`);
  return rows.rows;
}

/**
 * Own brands of a rule (RFC-6: «свои бренды — из справочника SKU проекта»): active SKU of the
 * category, any category when the rule names none. Distinct by spelling, alphabetical.
 */
async function ownBrands(tx: Transaction, category: string | null): Promise<string[]> {
  const rows = await tx.execute<{ brand: string }>(sql`
    SELECT DISTINCT btrim(brand) AS brand
      FROM product
     WHERE active AND btrim(coalesce(brand, '')) <> ''
       ${category === null ? sql`` : sql`AND lower(btrim(category)) = lower(btrim(${category}))`}
     ORDER BY 1
     LIMIT ${MAX_OWN_BRANDS}::int`);
  return rows.rows.map((r) => r.brand);
}

/** The result of a question none of whose photos arrived in time: every brand at 0, `bad_photo`. */
function noPhotoResult(request: RecognitionRequest, skipped: SkippedPhoto[]) {
  return normalizeRecognition(
    request,
    { status: "bad_photo", brands: [], other_facings: 0, photos: [], model: "none" },
    skipped,
  ).result;
}
