// Tables `outlet`, `outlet_attribute` and `assignment` of one project, through the sfa_app pool:
// every query runs in `withContext` with the tenant and project of the request, so RLS hides the
// rows of other projects and tenants (ADR-0001).
import {
  type AppDatabase,
  and,
  assignment,
  eq,
  inArray,
  lockChangeSeq,
  outlet,
  outletAttribute,
  type SessionContext,
  type SQL,
  sql,
} from "@sfa/db";
import { reportsOutbox } from "../reports/index.ts";
import { type AssortmentChange, recomputeAssortment } from "./assortment.ts";
import type { OutletValues } from "./merge.ts";

export type ProjectContext = SessionContext & {
  tenantId: string;
  projectId: string;
  userId: string;
};

type Transaction = Parameters<Parameters<AppDatabase["withContext"]>[1]>[0];

export interface StoredOutlet extends OutletValues {
  id: string;
  externalCode: string;
}

export interface OutletListRow extends StoredOutlet {
  /** Field workers with an active assignment to the outlet. */
  assigneeIds: string[];
}

export interface OutletFilter {
  /** Part of the code, name, address or city, ignoring case. */
  search?: string | undefined;
  /** Only active outlets without an active assignment. */
  unassigned?: boolean | undefined;
  offset: number;
  limit: number;
}

const storedColumns = {
  id: outlet.id,
  externalCode: outlet.externalCode,
  name: outlet.name,
  publicName: outlet.publicName,
  address: outlet.address,
  city: outlet.city,
  region: outlet.region,
  chain: outlet.chain,
  channel: outlet.channel,
  latitude: outlet.latitude,
  longitude: outlet.longitude,
  geofenceRadiusM: outlet.geofenceRadiusM,
  timezone: outlet.timezone,
  attributes: outlet.attributes,
  active: outlet.active,
};

const asStored = (row: Omit<StoredOutlet, "attributes"> & { attributes: unknown }) =>
  ({ ...row, attributes: row.attributes as Record<string, string> }) as StoredOutlet;

/** `%`, `_` and `\` of the search text match themselves. */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const INSERT_CHUNK = 500;

export class CatalogRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  /** One transaction under the project context: an import is all of its rows or none. */
  transaction<T>(ctx: ProjectContext, fn: (tx: ImportTransaction) => Promise<T>): Promise<T> {
    return this.db.withContext(ctx, (tx) => fn(new ImportTransaction(tx, ctx)));
  }

  async list(
    ctx: ProjectContext,
    filter: OutletFilter,
  ): Promise<{ total: number; rows: OutletListRow[] }> {
    return this.db.withContext(ctx, async (tx) => {
      const conditions: SQL[] = [];
      const search = filter.search?.trim();
      if (search) {
        const pattern = likePattern(search);
        conditions.push(
          sql`(${outlet.externalCode} ILIKE ${pattern} OR ${outlet.name} ILIKE ${pattern}
            OR ${outlet.address} ILIKE ${pattern} OR ${outlet.city} ILIKE ${pattern})`,
        );
      }
      if (filter.unassigned) {
        // An inactive outlet needs no field worker: it is never offered for assignment.
        conditions.push(eq(outlet.active, true));
        conditions.push(
          sql`NOT EXISTS (SELECT 1 FROM ${assignment} WHERE ${assignment.outletId} = ${outlet.id}
            AND ${assignment.active})`,
        );
      }
      const where = conditions.length > 0 ? and(...conditions) : undefined;
      const [count] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(outlet)
        .where(where);
      const rows = await tx
        .select(storedColumns)
        .from(outlet)
        .where(where)
        .orderBy(outlet.externalCode, outlet.id)
        .offset(filter.offset)
        .limit(filter.limit);
      const ids = rows.map((r) => r.id);
      const assigned =
        ids.length === 0
          ? []
          : await tx
              .select({ outletId: assignment.outletId, userId: assignment.userId })
              .from(assignment)
              .where(and(inArray(assignment.outletId, ids), eq(assignment.active, true)))
              .orderBy(assignment.createdAt, assignment.id);
      return {
        total: count?.total ?? 0,
        rows: rows.map((r) => ({
          ...asStored(r),
          assigneeIds: assigned.filter((a) => a.outletId === r.id).map((a) => a.userId),
        })),
      };
    });
  }

  /** One outlet of the project with its assignees; `undefined` if there is none. */
  async outlet(ctx: ProjectContext, outletId: string): Promise<OutletListRow | undefined> {
    return this.db.withContext(ctx, async (tx) => {
      const [row] = await tx.select(storedColumns).from(outlet).where(eq(outlet.id, outletId));
      if (!row) return undefined;
      const assigned = await tx
        .select({ userId: assignment.userId })
        .from(assignment)
        .where(and(eq(assignment.outletId, outletId), eq(assignment.active, true)))
        .orderBy(assignment.createdAt, assignment.id);
      return { ...asStored(row), assigneeIds: assigned.map((a) => a.userId) };
    });
  }

  /**
   * Assigns the field worker to the outlets. `undefined` if one of the outlets is not in the
   * project, `"inactive"` if one is deactivated (owner's decision 2026-10-18): nothing is changed.
   * Otherwise the number of outlets newly assigned to them; an outlet already assigned to them is
   * not written again.
   */
  assign(
    ctx: ProjectContext,
    userId: string,
    outletIds: readonly string[],
  ): Promise<number | "inactive" | undefined> {
    const unique = [...new Set(outletIds)];
    return this.db.withContext(ctx, async (tx) => {
      // ADR-0019 п. 1: first, before reading anything the decision depends on.
      await lockChangeSeq(tx, ctx.projectId);
      if (!(await allOutletsExist(tx, unique))) return undefined;
      const [inactive] = await tx
        .select({ id: outlet.id })
        .from(outlet)
        .where(and(inArray(outlet.id, unique), eq(outlet.active, false)))
        .limit(1);
      if (inactive) return "inactive";
      const rows = await tx
        .insert(assignment)
        .values(
          unique.map((outletId) => ({
            tenantId: ctx.tenantId,
            projectId: ctx.projectId,
            userId,
            outletId,
          })),
        )
        .onConflictDoUpdate({
          target: [assignment.outletId, assignment.userId],
          set: { active: true, updatedAt: sql`now()` },
          setWhere: sql`NOT ${assignment.active}`,
        })
        .returning({ id: assignment.id });
      return rows.length;
    });
  }

  /**
   * Removes every active assignment of the outlets: assignments are deactivated, not deleted, so
   * that devices learn about it (RFC-1). `undefined` if one of the outlets is not in the project.
   */
  unassign(ctx: ProjectContext, outletIds: readonly string[]): Promise<number | undefined> {
    return this.db.withContext(ctx, async (tx) => {
      await lockChangeSeq(tx, ctx.projectId);
      if (!(await allOutletsExist(tx, outletIds))) return undefined;
      const rows = await tx
        .update(assignment)
        .set({ active: false, updatedAt: sql`now()` })
        .where(and(inArray(assignment.outletId, [...outletIds]), eq(assignment.active, true)))
        .returning({ outletId: assignment.outletId });
      return new Set(rows.map((r) => r.outletId)).size;
    });
  }
}

async function allOutletsExist(tx: Transaction, ids: readonly string[]): Promise<boolean> {
  const unique = [...new Set(ids)];
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(outlet)
    .where(inArray(outlet.id, unique));
  return row?.n === unique.length;
}

/** Writes of one import or one save of the admin form, inside its transaction. */
export class ImportTransaction {
  private readonly tx: Transaction;
  private readonly ctx: ProjectContext;

  constructor(tx: Transaction, ctx: ProjectContext) {
    this.tx = tx;
    this.ctx = ctx;
  }

  /**
   * The first action of an import. Takes the `change_seq` lock of the project (ADR-0019 п. 1):
   * other writes to the outlets and assignments of the project wait for the commit, so devices
   * never skip a row of the import; two imports of one project, which would insert the same new
   * codes, run one after another as well.
   */
  async lockProject(): Promise<void> {
    await lockChangeSeq(this.tx, this.ctx.projectId);
  }

  /** The names among `names` that are time zones of the tzdata of Postgres, spelled exactly. */
  async knownTimezones(names: readonly string[]): Promise<Set<string>> {
    if (names.length === 0) return new Set();
    const result = await this.tx.execute<{ name: string }>(
      sql`SELECT name FROM pg_timezone_names WHERE name IN (${sql.join(
        names.map((n) => sql`${n}`),
        sql`, `,
      )})`,
    );
    return new Set(result.rows.map((r) => r.name));
  }

  async outletsByCode(codes: readonly string[]): Promise<Map<string, StoredOutlet>> {
    const found = new Map<string, StoredOutlet>();
    for (let i = 0; i < codes.length; i += INSERT_CHUNK) {
      const rows = await this.tx
        .select(storedColumns)
        .from(outlet)
        .where(inArray(outlet.externalCode, codes.slice(i, i + INSERT_CHUNK)));
      for (const row of rows) found.set(row.externalCode, asStored(row));
    }
    return found;
  }

  /** The outlet of the project with this id; `undefined` if there is none. */
  async outletById(id: string): Promise<StoredOutlet | undefined> {
    const [row] = await this.tx.select(storedColumns).from(outlet).where(eq(outlet.id, id));
    return row ? asStored(row) : undefined;
  }

  /** A new outlet of the admin form (task 3.5); its id. */
  async insertOutlet(externalCode: string, values: OutletValues): Promise<string> {
    const [row] = await this.tx
      .insert(outlet)
      .values({
        tenantId: this.ctx.tenantId,
        projectId: this.ctx.projectId,
        externalCode,
        ...values,
      })
      .returning({ id: outlet.id });
    if (!row) throw new Error("The outlet was not inserted");
    return row.id;
  }

  async insertOutlets(rows: { externalCode: string; values: OutletValues }[]): Promise<void> {
    for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
      await this.tx.insert(outlet).values(
        rows.slice(i, i + INSERT_CHUNK).map(({ externalCode, values }) => ({
          tenantId: this.ctx.tenantId,
          projectId: this.ctx.projectId,
          externalCode,
          ...values,
        })),
      );
    }
  }

  /** `externalCode` — only the admin form changes the code (task 3.5); an import matches by it. */
  async updateOutlet(id: string, values: OutletValues, externalCode?: string): Promise<void> {
    await this.tx
      .update(outlet)
      .set({ ...values, ...(externalCode ? { externalCode } : {}), updatedAt: sql`now()` })
      .where(eq(outlet.id, id));
  }

  /** Tells the marts the outlets changed (ADR-0062 п. 8); no ids — every outlet of the project. */
  outletsChanged(outletIds?: readonly string[]): Promise<void> {
    return reportsOutbox.enqueue(this.tx, { kind: "outlet_changed", outletIds });
  }

  /**
   * Recomputes the assortment of every `matrix` list (ADR-0030 п. 6): new outlets, their fields,
   * attributes and activity change which rules match them.
   */
  recomputeAssortment(): Promise<AssortmentChange> {
    return recomputeAssortment(this.tx, this.ctx);
  }

  /** Descriptions of the extra columns; one that was deactivated becomes active again. */
  async upsertAttributes(attributes: readonly { key: string; name: string }[]): Promise<void> {
    if (attributes.length === 0) return;
    await this.tx
      .insert(outletAttribute)
      .values(
        attributes.map((a) => ({
          tenantId: this.ctx.tenantId,
          projectId: this.ctx.projectId,
          ...a,
        })),
      )
      .onConflictDoUpdate({
        target: [outletAttribute.projectId, outletAttribute.key],
        set: { active: true, updatedAt: sql`now()` },
        setWhere: sql`NOT ${outletAttribute.active}`,
      });
  }
}
