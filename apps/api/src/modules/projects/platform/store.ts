// Platform part of `projects` (ADR-0001): the operations across tenants, through the sfa_platform
// pool — list and create tenants, find the tenant of a project, the project name for mobile sign-in.
// Everything inside one tenant goes through sfa_app with the tenant context (../repository.ts).
import { and, eq, inArray, project, sql, tenant } from "@sfa/db";
import type { PlatformDatabase, Transaction } from "@sfa/db/platform";

export type { PlatformDatabase, Transaction };

export interface TenantRow {
  id: string;
  name: string;
  status: "active" | "archived";
  createdAt: Date;
}

const tenantColumns = {
  id: tenant.id,
  name: tenant.name,
  status: tenant.status,
  createdAt: tenant.createdAt,
};

export function listTenants(db: PlatformDatabase): Promise<TenantRow[]> {
  return db.transaction((tx) =>
    tx.select(tenantColumns).from(tenant).orderBy(tenant.name, tenant.id),
  );
}

/** Rejects with the Postgres unique violation `tenant_name_unique` if the name is taken. */
export async function createTenant(db: PlatformDatabase, name: string): Promise<TenantRow> {
  const [row] = await db.transaction((tx) =>
    tx.insert(tenant).values({ name }).returning(tenantColumns),
  );
  if (!row) throw new Error("tenant insert returned no row");
  return row;
}

/**
 * Projects of every tenant that are not archived, for background work over all of them (the daily
 * expansion of the visit plan, ADR-0039 п. 6).
 */
export function liveProjects(
  db: PlatformDatabase,
): Promise<{ id: string; tenantId: string; timezone: string }[]> {
  return db.transaction((tx) =>
    tx
      .select({ id: project.id, tenantId: project.tenantId, timezone: project.timezone })
      .from(project)
      .where(sql`${project.status} <> 'archived'`)
      .orderBy(project.id),
  );
}

/** Tenant of a project, for a Platform admin who opens a project by id. */
export async function tenantIdOfProject(
  db: PlatformDatabase,
  projectId: string,
): Promise<string | undefined> {
  const [row] = await db.transaction((tx) =>
    tx.select({ tenantId: project.tenantId }).from(project).where(eq(project.id, projectId)),
  );
  return row?.tenantId;
}

/** A project by id, or by the names of its client and the project (both unique ignoring case). */
export type ProjectRef = { id: string } | { tenant: string; name: string };

export interface ProjectSummary {
  id: string;
  tenantId: string;
  name: string;
}

/**
 * A project in any tenant, for the operator command that adds a user to a project (ADR-0004): the
 * operator knows the names or the id, not the tenant.
 */
export async function findProject(
  db: PlatformDatabase,
  ref: ProjectRef,
): Promise<ProjectSummary | undefined> {
  const [row] = await db.transaction((tx) =>
    tx
      .select({ id: project.id, tenantId: project.tenantId, name: project.name })
      .from(project)
      .innerJoin(tenant, eq(tenant.id, project.tenantId))
      .where(
        "id" in ref
          ? eq(project.id, ref.id)
          : and(
              sql`lower(${tenant.name}) = lower(${ref.tenant})`,
              sql`lower(${project.name}) = lower(${ref.name})`,
            ),
      ),
  );
  return row;
}

/** Name of a project inside a transaction of the `auth` sign-in (same sfa_platform pool). */
export async function projectName(tx: Transaction, projectId: string) {
  const [row] = await tx
    .select({ name: project.name })
    .from(project)
    .where(eq(project.id, projectId));
  return row?.name;
}

export interface ProjectName {
  id: string;
  name: string;
  tenantName: string;
}

/** Names of projects and their clients, by id (the section «App versions», task 7.7). */
export function projectNames(
  db: PlatformDatabase,
  projectIds: readonly string[],
): Promise<ProjectName[]> {
  if (projectIds.length === 0) return Promise.resolve([]);
  return db.transaction((tx) =>
    tx
      .select({ id: project.id, name: project.name, tenantName: tenant.name })
      .from(project)
      .innerJoin(tenant, eq(tenant.id, project.tenantId))
      .where(inArray(project.id, [...projectIds]))
      .orderBy(tenant.name, project.name, project.id),
  );
}
