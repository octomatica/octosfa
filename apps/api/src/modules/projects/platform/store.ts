// Platform part of `projects` (ADR-0001): the operations across tenants, through the sfa_platform
// pool — list and create tenants, find the tenant of a project, the project name for mobile sign-in.
// Everything inside one tenant goes through sfa_app with the tenant context (../repository.ts).
import { eq, project, tenant } from "@sfa/db";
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

/** Name of a project inside a transaction of the `auth` sign-in (same sfa_platform pool). */
export async function projectName(tx: Transaction, projectId: string) {
  const [row] = await tx
    .select({ name: project.name })
    .from(project)
    .where(eq(project.id, projectId));
  return row?.name;
}
