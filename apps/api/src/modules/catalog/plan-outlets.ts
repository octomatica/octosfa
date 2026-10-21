// What the visit plan (`plans`, task 3.2, ADR-0039) needs from the catalog, inside its transaction
// of the sfa_app pool with the project context: outlets by code and id, and the assignment a plan
// rule makes (ADR-0034 п. 2).
import { assignment, inArray, outlet, sql, type Transaction } from "@sfa/db";

/** An outlet as the plan shows and expands it. */
export interface PlanOutlet {
  id: string;
  externalCode: string;
  name: string;
  address: string | null;
  city: string | null;
  active: boolean;
  timezone: string;
}

const CHUNK = 500;

const columns = {
  id: outlet.id,
  externalCode: outlet.externalCode,
  name: outlet.name,
  address: outlet.address,
  city: outlet.city,
  active: outlet.active,
  timezone: outlet.timezone,
};

async function chunked(
  values: readonly string[],
  read: (chunk: string[]) => Promise<PlanOutlet[]>,
): Promise<PlanOutlet[]> {
  const unique = [...new Set(values)];
  const rows: PlanOutlet[] = [];
  for (let i = 0; i < unique.length; i += CHUNK)
    rows.push(...(await read(unique.slice(i, i + CHUNK))));
  return rows;
}

/** Outlets of the project by code, deactivated ones included. */
export async function planOutletsByCode(
  tx: Transaction,
  codes: readonly string[],
): Promise<Map<string, PlanOutlet>> {
  const rows = await chunked(codes, (chunk) =>
    tx.select(columns).from(outlet).where(inArray(outlet.externalCode, chunk)),
  );
  return new Map(rows.map((r) => [r.externalCode, r]));
}

/** Outlets of the project by id, deactivated ones included. */
export async function planOutletsById(
  tx: Transaction,
  ids: readonly string[],
): Promise<Map<string, PlanOutlet>> {
  const rows = await chunked(ids, (chunk) =>
    tx.select(columns).from(outlet).where(inArray(outlet.id, chunk)),
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Assigns each user to the outlet of their pair; an active assignment is not written again. The
 * caller holds the `change_seq` lock (ADR-0019 п. 1) and has checked that the outlets are active
 * and the users are field workers of the project.
 */
export async function assignPlanOutlets(
  tx: Transaction,
  ctx: { tenantId: string; projectId: string },
  pairs: readonly { userId: string; outletId: string }[],
): Promise<void> {
  const unique = [...new Map(pairs.map((p) => [`${p.userId}|${p.outletId}`, p])).values()];
  for (let i = 0; i < unique.length; i += CHUNK) {
    await tx
      .insert(assignment)
      .values(
        unique.slice(i, i + CHUNK).map((p) => ({
          tenantId: ctx.tenantId,
          projectId: ctx.projectId,
          userId: p.userId,
          outletId: p.outletId,
        })),
      )
      .onConflictDoUpdate({
        target: [assignment.outletId, assignment.userId],
        set: { active: true, updatedAt: sql`now()` },
        setWhere: sql`NOT ${assignment.active}`,
      });
  }
}
