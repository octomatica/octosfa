// Tables of slice 0 (ADR-0001, ADR-0003). Roles, grants and RLS policies are not expressed here:
// they live in hand-written SQL migrations (drizzle/*_rls.sql) so they can be reviewed as SQL.
// Rule: a new table with client data gets RLS + FORCE and a row in gate/seed.sql in the same PR.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/** ADR-0003: `active` works; `archived` — contract ended, users cannot sign in, data is kept. */
export const tenantStatus = pgEnum("tenant_status", ["active", "archived"]);

/** ADR-0003: transitions are defined in slices 1–2; slice 0 only creates projects in `draft`. */
export const projectStatus = pgEnum("project_status", ["draft", "active", "archived"]);

/**
 * System roles of RFC-0 that are granted per project. Platform admin is a flag on the account,
 * not a membership (ADR-0001).
 */
export const membershipRole = pgEnum("membership_role", [
  "project_admin",
  "observer",
  "supervisor",
  "field_worker",
]);

/** Client. Name is unique across the system; no limits in MVP (ADR-0003). */
export const tenant = pgTable("tenant", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique("tenant_name_unique"),
  status: tenantStatus("status").notNull().default("active"),
  ...timestamps,
});

/** Project of a client. Name is unique within the client (ADR-0003). */
export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenant.id),
    name: text("name").notNull(),
    status: projectStatus("status").notNull().default("draft"),
    /** IANA name, e.g. `Europe/Warsaw`. Validated against the IANA database by the API. */
    timezone: text("timezone").notNull(),
    language: text("language").notNull().default("en"),
    /** Current published visit-config version; empty until slice 1 adds config versions. */
    currentConfigVersionId: uuid("current_config_version_id"),
    photoRetentionMonths: integer("photo_retention_months").notNull().default(12),
    ...timestamps,
  },
  (t) => [
    unique("project_tenant_name_unique").on(t.tenantId, t.name),
    // Target of composite foreign keys: a child row cannot point to a project of another tenant.
    unique("project_tenant_id_id_unique").on(t.tenantId, t.id),
    check("project_photo_retention_positive", sql`${t.photoRetentionMonths} > 0`),
  ],
);

/**
 * Global account, no `tenant_id`: one person may be a member of projects of several clients.
 * Access to client data comes only from `project_membership` (ADR-0001).
 */
export const user = pgTable(
  "user",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex("user_email_unique").on(sql`lower(${t.email})`)],
);

/**
 * User ↔ project + system role. Tenant-level table (ADR-0008): RLS filters by `tenant_id` only.
 * Org structure ("reports to") comes in slice 4.
 */
export const projectMembership = pgTable(
  "project_membership",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    role: membershipRole("role").notNull(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "project_membership_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("project_membership_project_user_unique").on(t.projectId, t.userId),
    // Sign-in lookup and the `user` visibility policy go from the user to memberships.
    index("project_membership_user_idx").on(t.userId),
  ],
);
