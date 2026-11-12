// Tables `tenant`, `project` and `project_membership` inside one tenant, through the sfa_app pool: every query runs in
// `withContext` with the tenant of the request, so RLS hides the rows of other tenants (ADR-0001).
import {
  type AppDatabase,
  and,
  eq,
  inArray,
  project,
  projectMembership,
  type SessionContext,
  sql,
  type Transaction,
  tenant,
  user,
} from "@sfa/db";
import type { MembershipRole } from "../auth/index.ts";
import { insertMember } from "./members.ts";

/** A member of a project as other modules see it: no email, only what a list of people shows. */
export interface ProjectMember {
  id: string;
  name: string;
}

/** A member with the email of their account: only where a person is named by email. */
export interface ProjectAccount extends ProjectMember {
  email: string;
}

export interface ProjectRow {
  id: string;
  tenantId: string;
  name: string;
  status: "draft" | "active" | "archived";
  timezone: string;
  language: string;
  photoRetentionMonths: number;
  /** «Hide staff names from the client» (ADR-0074 п. 5). */
  hideStaffNames: boolean;
  /** «Журнал координат» (ADR-0124 п. 9): the admin shows «Карта дня» only while it is on (В6). */
  locationLogEnabled: boolean;
  /** «Orders» (ADR-0135): the admin shows «Orders» in the menu only while they are on (ADR-0136 п. 7). */
  ordersEnabled: boolean;
  createdAt: Date;
}

const projectColumns = {
  id: project.id,
  tenantId: project.tenantId,
  name: project.name,
  status: project.status,
  timezone: project.timezone,
  language: project.language,
  photoRetentionMonths: project.photoRetentionMonths,
  hideStaffNames: project.hideStaffNames,
  locationLogEnabled: project.locationLogEnabled,
  ordersEnabled: project.ordersEnabled,
  createdAt: project.createdAt,
};

export class ProjectRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  /** Whether the tenant of the context exists (sfa_app sees only the tenant of its context). */
  tenantExists(ctx: SessionContext & { tenantId: string }): Promise<boolean> {
    return this.db.withContext(ctx, async (tx) => {
      const rows = await tx
        .select({ id: tenant.id })
        .from(tenant)
        .where(eq(tenant.id, ctx.tenantId));
      return rows.length > 0;
    });
  }

  /** Projects of the context tenant; `ids` narrows them down. Ordered by name. */
  list(ctx: SessionContext, ids?: readonly string[]): Promise<ProjectRow[]> {
    return this.db.withContext(ctx, (tx) =>
      tx
        .select(projectColumns)
        .from(project)
        .where(ids ? inArray(project.id, [...ids]) : undefined)
        .orderBy(project.name, project.id),
    );
  }

  async get(ctx: SessionContext, projectId: string): Promise<ProjectRow | undefined> {
    const [row] = await this.db.withContext(ctx, (tx) =>
      tx.select(projectColumns).from(project).where(eq(project.id, projectId)),
    );
    return row;
  }

  /**
   * A new project in `draft` with the defaults of the table (ADR-0003); `undefined` if the time
   * zone is not a name of the tzdata of Postgres, spelled exactly (links such as `Europe/Kiev`
   * included). Rejects with the Postgres unique violation `project_tenant_name_unique` if the
   * tenant already has a project of that name.
   */
  async create(
    ctx: SessionContext & { tenantId: string },
    values: { name: string; timezone: string },
  ): Promise<ProjectRow | undefined> {
    return this.db.withContext(ctx, async (tx) => {
      const zone = await tx.execute(
        sql`SELECT 1 FROM pg_timezone_names WHERE name = ${values.timezone}`,
      );
      if (zone.rows.length === 0) return undefined;
      const [row] = await tx
        .insert(project)
        .values({ tenantId: ctx.tenantId, name: values.name, timezone: values.timezone })
        .returning(projectColumns);
      if (!row) throw new Error("project insert returned no row");
      return row;
    });
  }

  /**
   * Membership of a user in a project of the context tenant (tenant-level table, ADR-0008).
   * `false` if the user is already a member of the project (any role): nothing is changed.
   */
  async addMember(
    ctx: SessionContext & { tenantId: string },
    member: { projectId: string; userId: string; role: MembershipRole },
  ): Promise<boolean> {
    // The project in the context too: the mart event of the new member is project-level (ADR-0062).
    return this.db.withContext({ ...ctx, projectId: member.projectId }, (tx) =>
      insertMember(tx, { tenantId: ctx.tenantId, ...member, supervisorId: null }),
    );
  }

  /**
   * Field workers of a project of the context tenant, ordered by name. The account names come
   * from `user`, which sfa_app sees only for members of the context tenant (RLS).
   */
  fieldWorkers(ctx: SessionContext, projectId: string): Promise<ProjectMember[]> {
    return this.members(ctx, projectId, ["field_worker"]);
  }

  /**
   * Field workers of a project with their emails, for the plan rule file (task 3.2): a file names
   * people by email. Ordered by name.
   */
  fieldWorkerAccounts(ctx: SessionContext, projectId: string): Promise<ProjectAccount[]> {
    return this.db.withContext(ctx, (tx) =>
      tx
        .select({ id: user.id, name: user.name, email: user.email })
        .from(projectMembership)
        .innerJoin(user, eq(user.id, projectMembership.userId))
        .where(
          and(
            eq(projectMembership.projectId, projectId),
            eq(projectMembership.role, "field_worker"),
          ),
        )
        .orderBy(user.name, user.id),
    );
  }

  /** Members of a project of the context tenant with one of `roles`, ordered by name. */
  members(
    ctx: SessionContext,
    projectId: string,
    roles: readonly MembershipRole[],
  ): Promise<ProjectMember[]> {
    return this.db.withContext(ctx, (tx) =>
      tx
        .select({ id: user.id, name: user.name })
        .from(projectMembership)
        .innerJoin(user, eq(user.id, projectMembership.userId))
        .where(
          and(
            eq(projectMembership.projectId, projectId),
            inArray(projectMembership.role, [...roles]),
          ),
        )
        .orderBy(user.name, user.id),
    );
  }
}

/**
 * The project's current published visit-config version (RFC-0 «Версионирование»): `undefined` — no
 * such project under the context of `tx`; `null` — nothing published yet. With `lock`, the project
 * row stays locked until the end of `tx`, so that publications of one project run one after
 * another. Owned by `projects` because the column is in `project`; `config` calls it inside its
 * own transaction.
 */
export async function currentConfigVersionId(
  tx: Transaction,
  projectId: string,
  options: { lock?: boolean } = {},
): Promise<string | null | undefined> {
  const query = tx
    .select({ id: project.currentConfigVersionId })
    .from(project)
    .where(eq(project.id, projectId));
  const [row] = options.lock ? await query.for("update") : await query;
  return row === undefined ? undefined : row.id;
}

/** Points the project to `versionId` (a row of `config_version` of the same project). */
export async function setCurrentConfigVersion(
  tx: Transaction,
  projectId: string,
  versionId: string,
): Promise<void> {
  await tx
    .update(project)
    .set({ currentConfigVersionId: versionId, updatedAt: sql`now()` })
    .where(eq(project.id, projectId));
}
