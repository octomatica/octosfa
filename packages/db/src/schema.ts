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

/**
 * Client. Name is unique across the system ignoring case: `Demo` and `demo` are one client
 * (ADR-0003). No limits in MVP.
 */
export const tenant = pgTable(
  "tenant",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    status: tenantStatus("status").notNull().default("active"),
    ...timestamps,
  },
  (t) => [uniqueIndex("tenant_name_unique").on(sql`lower(${t.name})`)],
);

/** Project of a client. Name is unique within the client, ignoring case (ADR-0003). */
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
    // ADR-0003 addendum: unique within the tenant ignoring case.
    uniqueIndex("project_tenant_name_unique").on(t.tenantId, sql`lower(${t.name})`),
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
    /** argon2id hash in PHC format (ADR-0002). Empty: the account cannot sign in. */
    passwordHash: text("password_hash"),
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

/** Application a sign-in session belongs to (ADR-0002). */
export const authApp = pgEnum("auth_app", ["mobile", "admin"]);

/**
 * Phone of a user, registered at mobile sign-in (RFC-1 «Аутентификация»). Belongs to the global
 * account, not to a client: no `tenant_id`, only the `auth` module reads it (via `sfa_platform`).
 */
export const device = pgTable(
  "device",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    /** `device_id` sent by the app: stable per installation. */
    clientDeviceId: text("client_device_id").notNull(),
    model: text("model").notNull(),
    osVersion: text("os_version").notNull(),
    appVersion: text("app_version").notNull(),
    ...timestamps,
  },
  (t) => [unique("device_user_client_device_unique").on(t.userId, t.clientDeviceId)],
);

/**
 * Sign-in session: a mobile device or an admin browser session (ADR-0002). Revoking it revokes all
 * its refresh tokens.
 */
export const authSession = pgTable(
  "auth_session",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    app: authApp("app").notNull(),
    /** Set for mobile sessions only. */
    deviceId: uuid("device_id").references(() => device.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "auth_session_device_iff_mobile",
      sql`(${t.app} = 'mobile') = (${t.deviceId} IS NOT NULL)`,
    ),
    index("auth_session_user_idx").on(t.userId),
    index("auth_session_device_idx").on(t.deviceId),
  ],
);

/**
 * Refresh token of a session, rotated on every refresh (ADR-0002). Only the SHA-256 of the token is
 * stored. A token with `used_at` set has been exchanged; presenting it again revokes the session,
 * unless the reply to that exchange was evidently lost (ADR-0014): then the head of the chain is
 * voided (`voided_at`) and a new token is issued for the same parent.
 */
export const refreshToken = pgTable(
  "refresh_token",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => authSession.id),
    tokenHash: text("token_hash").notNull().unique("refresh_token_hash_unique"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** The token this one was issued in exchange for; null for the first token of a session. */
    parentId: uuid("parent_id"),
    /** Set when a forgiven retry of the parent replaced this token (ADR-0014). */
    voidedAt: timestamp("voided_at", { withTimezone: true }),
  },
  (t) => [
    index("refresh_token_session_idx").on(t.sessionId),
    foreignKey({
      name: "refresh_token_parent_id_refresh_token_id_fk",
      columns: [t.parentId],
      foreignColumns: [t.id],
    }),
  ],
);
