// Tables of slices 0–2 (ADR-0001, ADR-0003, RFC-0). Roles, grants and RLS policies are not
// expressed here: they live in hand-written SQL migrations (drizzle/*_rls.sql) so they can be
// reviewed as SQL.
// Rule: a new table with client data gets RLS + FORCE and a row in gate/seed.sql in the same PR.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  type ExtraConfigColumn,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
  pgTable,
  primaryKey,
  real,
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
    /**
     * Current published visit-config version (RFC-0); empty until the first publication. Foreign
     * key `project_current_config_version_fk` (id, current_config_version_id) → config_version
     * (project_id, id) is in the hand-written migration: drizzle cannot type the cycle.
     */
    currentConfigVersionId: uuid("current_config_version_id"),
    photoRetentionMonths: integer("photo_retention_months").notNull().default(12),
    /**
     * «Отметить остальные: есть на полке» (RFC-4 «Быстрые действия», ADR-0031 п. 8): a project flag
     * for devices, sent in every pull; off by default.
     */
    markRestOnShelf: boolean("mark_rest_on_shelf").notNull().default(false),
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
    /**
     * Deactivation time (RFC-1 «Аутентификация», ADR-0037): no sign-in and no normal refresh; the
     * mobile outbox is accepted for 7 days after it. Empty: the account is active.
     */
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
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
    /**
     * Revoked by an admin (RFC-1 «Привязка к устройству», ADR-0037): its refresh tells the app to
     * wipe local data. A new sign-in on the device clears it.
     */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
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

// ---------------------------------------------------------------------------------------------
// Slice 1 (task 1.3): catalog, config versions and visits. All are project-level tables
// (ADR-0001): RLS matches both `tenant_id` and `project_id`. Child rows reach their parent through
// composite foreign keys that include `tenant_id` and `project_id`, so a row can never point into
// another project.

/**
 * Shared sequence of the synchronisable tables (RFC-1 «Синхронизация вниз»): a trigger sets
 * `change_seq` from it on every insert and on every update that changes the row.
 */
export const changeSeq = pgSequence("change_seq");

const changeSeqColumn = () =>
  bigint("change_seq", { mode: "number" }).notNull().default(sql`nextval('change_seq')`);

const coordinatesChecks = (name: string, lat: ExtraConfigColumn, lon: ExtraConfigColumn) => [
  check(`${name}_coordinates_pair`, sql`(${lat} IS NULL) = (${lon} IS NULL)`),
  check(
    `${name}_coordinates_range`,
    sql`${lat} BETWEEN -90 AND 90 AND ${lon} BETWEEN -180 AND 180`,
  ),
];

/**
 * Outlet (RFC-0 «Справочники проекта»). Never deleted, only deactivated (`active = false`).
 * `external_code` is the key of repeated imports. Time zone per outlet: ADR-0003.
 */
export const outlet = pgTable(
  "outlet",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    address: text("address"),
    city: text("city"),
    region: text("region"),
    chain: text("chain"),
    channel: text("channel"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    /** Empty: the radius of the visit template applies (RFC-2 `gps.radius_m`). */
    geofenceRadiusM: integer("geofence_radius_m"),
    /** IANA name; filled at import from the file, the coordinates or the project (ADR-0003). */
    timezone: text("timezone").notNull(),
    /** Values of the extra fields described by `outlet_attribute`, by attribute key. */
    attributes: jsonb("attributes").notNull().default({}),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "outlet_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("outlet_project_external_code_unique").on(t.projectId, t.externalCode),
    unique("outlet_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("outlet_project_change_seq_idx").on(t.projectId, t.changeSeq),
    check("outlet_geofence_radius_positive", sql`${t.geofenceRadiusM} > 0`),
    check("outlet_attributes_object", sql`jsonb_typeof(${t.attributes}) = 'object'`),
    ...coordinatesChecks("outlet", t.latitude, t.longitude),
  ],
);

/**
 * Description of an extra outlet field (RFC-0): its key in `outlet.attributes` and display name,
 * so that visits and reports can be filtered by it. Created by the outlet import from a column
 * header; deactivated, not deleted.
 */
export const outletAttribute = pgTable(
  "outlet_attribute",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "outlet_attribute_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("outlet_attribute_project_key_unique").on(t.projectId, t.key),
  ],
);

/**
 * Which field worker serves which outlet (RFC-0). Removing an assignment deactivates it, so that
 * the change reaches devices through `change_seq` like any other.
 */
export const assignment = pgTable(
  "assignment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    outletId: uuid("outlet_id").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "assignment_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    unique("assignment_outlet_user_unique").on(t.outletId, t.userId),
    index("assignment_project_user_idx").on(t.projectId, t.userId),
    index("assignment_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/**
 * Published visit configuration (RFC-0 «Версионирование», RFC-2). Immutable: a trigger rejects
 * UPDATE, DELETE and TRUNCATE for every role, and `sfa_app` may only insert and read.
 */
export const configVersion = pgTable(
  "config_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    /** 1, 2, … within the project; visits refer to it by this number. */
    version: integer("version").notNull(),
    document: jsonb("document").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
    publishedBy: uuid("published_by")
      .notNull()
      .references(() => user.id),
  },
  (t) => [
    foreignKey({
      name: "config_version_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("config_version_project_version_unique").on(t.projectId, t.version),
    unique("config_version_tenant_project_version_unique").on(t.tenantId, t.projectId, t.version),
    // Target of the project's link to its current version.
    unique("config_version_project_id_unique").on(t.projectId, t.id),
    check("config_version_version_positive", sql`${t.version} > 0`),
  ],
);

/** RFC-0 «Исполнение». The server stores only visits sent by devices, i.e. completed ones. */
export const visitStatus = pgEnum("visit_status", ["in_progress", "completed", "cancelled"]);

/**
 * Visit (RFC-0 «Исполнение», RFC-1 «Синхронизация вверх»). The id is generated on the device.
 * `local_date` is the outlet's local date at the start of the visit (ADR-0003); answers and photos
 * copy it as their partition key.
 */
export const visit = pgTable(
  "visit",
  {
    id: uuid("id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    outletId: uuid("outlet_id").notNull(),
    configVersion: integer("config_version").notNull(),
    /** Key of the template of `config_version` the visit was filled by (ADR-0017). */
    templateKey: text("template_key").notNull(),
    status: visitStatus("status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    startedLatitude: doublePrecision("started_latitude"),
    startedLongitude: doublePrecision("started_longitude"),
    /** Accuracy reported by the device, metres. */
    startedAccuracyM: real("started_accuracy_m"),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    finishedLatitude: doublePrecision("finished_latitude"),
    finishedLongitude: doublePrecision("finished_longitude"),
    finishedAccuracyM: real("finished_accuracy_m"),
    localDate: date("local_date").notNull(),
    /** Device clock when it sent the visit (RFC-1 «Время»); the skew is `device_time - received_at`. */
    deviceTime: timestamp("device_time", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    /** Starts at 1, grows on the device with every correction (RFC-1). */
    revision: integer("revision").notNull().default(1),
    /** Hash of the sent content: same hash is a repeat, another hash is a conflict (RFC-1). */
    contentHash: text("content_hash").notNull(),
    /**
     * What the device evaluated conditions by (ADR-0027): `{ outlet?, snapshots? }` as sent — the
     * outlet attributes and the SKU snapshot of each per_product block. `null` for a visit without it.
     */
    context: jsonb("context"),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "visit_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    foreignKey({
      name: "visit_config_version_fk",
      columns: [t.tenantId, t.projectId, t.configVersion],
      foreignColumns: [configVersion.tenantId, configVersion.projectId, configVersion.version],
    }),
    // Target of answers and photos: same project and same partition key as the visit.
    unique("visit_tenant_project_id_date_unique").on(t.tenantId, t.projectId, t.id, t.localDate),
    index("visit_project_date_idx").on(t.projectId, t.localDate),
    index("visit_project_user_date_idx").on(t.projectId, t.userId, t.localDate),
    check("visit_revision_positive", sql`${t.revision} > 0`),
    check(
      "visit_finished_if_completed",
      sql`${t.status} <> 'completed' OR ${t.finishedAt} IS NOT NULL`,
    ),
    ...coordinatesChecks("visit_started", t.startedLatitude, t.startedLongitude),
    ...coordinatesChecks("visit_finished", t.finishedLatitude, t.finishedLongitude),
  ],
);

/**
 * One row per answer (RFC-0: narrow table). Partitioned by month of `local_date` (RFC-0 «Масштаб»);
 * the partitioning is in the migration, drizzle does not model it. `product_id` — the SKU of an
 * answer in a per_product block (ADR-0027); task answers (`task_id`) arrive in slice 4.
 */
export const answer = pgTable(
  "answer",
  {
    id: uuid("id").notNull().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    visitId: uuid("visit_id").notNull(),
    localDate: date("local_date").notNull(),
    questionKey: text("question_key").notNull(),
    /** SKU of an answer in a per_product block (ADR-0027); `null` in a single block. */
    productId: uuid("product_id"),
    /** JSON value of the answer in the format of its question type (RFC-2). */
    value: jsonb("value").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "answer_pk", columns: [t.localDate, t.id] }),
    foreignKey({
      name: "answer_visit_fk",
      columns: [t.tenantId, t.projectId, t.visitId, t.localDate],
      foreignColumns: [visit.tenantId, visit.projectId, visit.id, visit.localDate],
    }),
    foreignKey({
      name: "answer_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    // One answer per question and SKU; answers of a single block (no SKU) clash too (ADR-0027).
    unique("answer_visit_question_product_unique")
      .on(t.visitId, t.questionKey, t.productId, t.localDate)
      .nullsNotDistinct(),
  ],
);

/** RFC-2 `allow_gallery`: `gallery` only for a question that allows it (ADR-0017, ADR-0027). */
export const photoSource = pgEnum("photo_source", ["camera", "gallery"]);

/** RFC-1 «Фото»: metadata arrive with the visit, the file later. */
export const photoUploadStatus = pgEnum("photo_upload_status", ["pending", "uploaded"]);

/**
 * Photo metadata (RFC-0, RFC-1 «Фото»); the file is in object storage under `storage_key`. The id is
 * generated on the device. Partitioned by month of `local_date`, like `answer`.
 */
export const photo = pgTable(
  "photo",
  {
    id: uuid("id").notNull(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    visitId: uuid("visit_id").notNull(),
    localDate: date("local_date").notNull(),
    questionKey: text("question_key").notNull(),
    /** SKU of the answer the photo is in (ADR-0027 п. 5); `null` in a single block. */
    productId: uuid("product_id"),
    /** `{project}/{yyyy}/{mm}/{visit}/{photo}.jpg` (RFC-1). */
    storageKey: text("storage_key").notNull(),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull(),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    accuracyM: real("accuracy_m"),
    source: photoSource("source").notNull(),
    uploadStatus: photoUploadStatus("upload_status").notNull().default("pending"),
    /** Size and SHA-256 (hex) of the uploaded file, set by `complete` after checking the object. */
    sizeBytes: integer("size_bytes"),
    sha256: text("sha256"),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }),
    /** Upload time + the project's photo retention (RFC-1). */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "photo_pk", columns: [t.localDate, t.id] }),
    foreignKey({
      name: "photo_visit_fk",
      columns: [t.tenantId, t.projectId, t.visitId, t.localDate],
      foreignColumns: [visit.tenantId, visit.projectId, visit.id, visit.localDate],
    }),
    foreignKey({
      name: "photo_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    index("photo_visit_idx").on(t.visitId),
    index("photo_id_idx").on(t.id),
    check(
      "photo_uploaded_complete",
      sql`${t.uploadStatus} <> 'uploaded' OR (${t.sizeBytes} IS NOT NULL AND ${t.sha256} IS NOT NULL
        AND ${t.uploadedAt} IS NOT NULL AND ${t.expiresAt} IS NOT NULL)`,
    ),
    check("photo_size_positive", sql`${t.sizeBytes} > 0`),
    check("photo_sha256_hex", sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
    ...coordinatesChecks("photo", t.latitude, t.longitude),
  ],
);

// ---------------------------------------------------------------------------------------------
// Slice 2 (task 2.4): SKU, SKU lists, outlet assortment and the visit-config draft. Project-level
// tables like those of slice 1; children reach parents through composite keys with `tenant_id` and
// `project_id`.

/**
 * Product, SKU (RFC-0 «Справочники проекта»). Never deleted, only deactivated. No reference photo
 * in the MVP (ADR-0023, В3). Brand, category and attribute values are strings (ADR-0026): they are
 * compared in `product_filter` conditions as strings.
 */
export const product = pgTable(
  "product",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    brand: text("brand"),
    category: text("category"),
    /** Values of the extra fields described by `product_attribute`, by attribute key. */
    attributes: jsonb("attributes").notNull().default({}),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "product_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("product_project_external_code_unique").on(t.projectId, t.externalCode),
    unique("product_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("product_project_change_seq_idx").on(t.projectId, t.changeSeq),
    check("product_attributes_object", sql`jsonb_typeof(${t.attributes}) = 'object'`),
    check(
      "product_attributes_strings",
      sql`NOT jsonb_path_exists(${t.attributes}, 'strict $.* ? (@.type() != "string")')`,
    ),
  ],
);

/** Description of an extra SKU field, like `outlet_attribute`: key in `product.attributes`. */
export const productAttribute = pgTable(
  "product_attribute",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "product_attribute_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("product_attribute_project_key_unique").on(t.projectId, t.key),
  ],
);

/**
 * RFC-2 «Ассортиментная матрица»: `static` — one set of SKU for every outlet
 * (`product_list_item`); `matrix` — rules (`product_list_rule`) the server turns into the
 * assortment of each outlet (`outlet_assortment`).
 */
export const productListKind = pgEnum("product_list_kind", ["static", "matrix"]);

/**
 * Named set of SKU (RFC-0); visit questions refer to it by `key` (RFC-2 `product_list`). Filled
 * only by file import (ADR-0023, В4). Deactivated, not deleted.
 */
export const productList = pgTable(
  "product_list",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    kind: productListKind("kind").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "product_list_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("product_list_project_key_unique").on(t.projectId, t.key),
    unique("product_list_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("product_list_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/**
 * SKU of a `static` list. A SKU removed from the list by a new import is deactivated, so the
 * change reaches devices through `change_seq`.
 */
export const productListItem = pgTable(
  "product_list_item",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    listId: uuid("list_id").notNull(),
    productId: uuid("product_id").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "product_list_item_list_fk",
      columns: [t.tenantId, t.projectId, t.listId],
      foreignColumns: [productList.tenantId, productList.projectId, productList.id],
    }),
    foreignKey({
      name: "product_list_item_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    unique("product_list_item_list_product_unique").on(t.listId, t.productId),
    index("product_list_item_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/**
 * Rule of a `matrix` list (ADR-0023, В4): one row of the matrix file. Either a concrete outlet
 * (`outlet_id`) or equality on outlet fields (`outlet_match`: field or attribute key → string
 * value; a key left out matches any value, an empty object matches every outlet) → SKU. Rules are
 * an input of the assortment, not a directory: devices never receive them and visits never refer
 * to them, so a repeated import replaces the rules of the list.
 */
export const productListRule = pgTable(
  "product_list_rule",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    listId: uuid("list_id").notNull(),
    productId: uuid("product_id").notNull(),
    outletId: uuid("outlet_id"),
    outletMatch: jsonb("outlet_match").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "product_list_rule_list_fk",
      columns: [t.tenantId, t.projectId, t.listId],
      foreignColumns: [productList.tenantId, productList.projectId, productList.id],
    }),
    foreignKey({
      name: "product_list_rule_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    foreignKey({
      name: "product_list_rule_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    index("product_list_rule_list_idx").on(t.listId),
    check("product_list_rule_match_object", sql`jsonb_typeof(${t.outletMatch}) = 'object'`),
    check(
      "product_list_rule_match_strings",
      sql`NOT jsonb_path_exists(${t.outletMatch}, 'strict $.* ? (@.type() != "string")')`,
    ),
    check(
      "product_list_rule_outlet_or_match",
      sql`${t.outletId} IS NULL OR ${t.outletMatch} = '{}'::jsonb`,
    ),
  ],
);

/**
 * Assortment «list × outlet → SKU» (RFC-2): computed by the server (for `matrix`, the union of
 * matching rules; when and for which lists it is computed is decided in task 2.6, Г2) and sent to
 * devices by the `outlet_assortment` stream (RFC-1). A SKU that leaves the assortment is
 * deactivated, not deleted.
 */
export const outletAssortment = pgTable(
  "outlet_assortment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    listId: uuid("list_id").notNull(),
    outletId: uuid("outlet_id").notNull(),
    productId: uuid("product_id").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "outlet_assortment_list_fk",
      columns: [t.tenantId, t.projectId, t.listId],
      foreignColumns: [productList.tenantId, productList.projectId, productList.id],
    }),
    foreignKey({
      name: "outlet_assortment_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    foreignKey({
      name: "outlet_assortment_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    unique("outlet_assortment_list_outlet_product_unique").on(t.listId, t.outletId, t.productId),
    index("outlet_assortment_outlet_idx").on(t.outletId),
    index("outlet_assortment_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/**
 * Draft of the visit configuration (RFC-0 «Версионирование», RFC-4 «Конструктор визита»): one per
 * project, edited by Project admin and published as a new `config_version`. `revision` grows with
 * every save; a save based on an older revision is refused (plan of slice 2, Г6; decided in task 2.8).
 */
export const configDraft = pgTable(
  "config_draft",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    document: jsonb("document").notNull(),
    revision: integer("revision").notNull().default(1),
    savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
    savedBy: uuid("saved_by")
      .notNull()
      .references(() => user.id),
  },
  (t) => [
    foreignKey({
      name: "config_draft_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("config_draft_project_unique").on(t.projectId),
    check("config_draft_document_object", sql`jsonb_typeof(${t.document}) = 'object'`),
    check("config_draft_revision_positive", sql`${t.revision} > 0`),
  ],
);
