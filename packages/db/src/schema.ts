// Tables of slices 0–5 and 7 and of the messenger (ADR-0001, ADR-0003, RFC-0). Roles, grants and
// RLS policies are not expressed here: they live in hand-written SQL migrations (drizzle/*_rls.sql)
// so they can be reviewed as SQL.
// Rule: a new table with client data gets RLS + FORCE and a row in gate/seed.sql in the same PR.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  doublePrecision,
  type ExtraConfigColumn,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgSchema,
  pgSequence,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** A VAT rate, %: from 0 up to, not including, 100 (ADR-0128 п. 3). */
const vatRateRange = (rate: ExtraConfigColumn) =>
  sql`${rate} IS NULL OR (${rate} >= 0 AND ${rate} < 100)`;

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
    /**
     * «Подсказка прошлой цены» (RFC-4 «Блок по SKU», ADR-0068): a project flag for devices, sent in
     * every pull; on — stream `last_prices` is filled. Off by default.
     */
    priceHint: boolean("price_hint").notNull().default(false),
    /**
     * «Скрыть имена сотрудников от клиента» (В2, ADR-0074 п. 5): the observer sees no staff and
     * supervisor fields in reports and «Staff member» instead of a name. Off by default.
     */
    hideStaffNames: boolean("hide_staff_names").notNull().default(false),
    /**
     * Correction window (ADR-0036 п. 7, Г5): a visit can be corrected until this many hours after
     * the local midnight that ends the visit day.
     */
    editWindowHours: integer("edit_window_hours").notNull().default(0),
    /** Local time of the evening «not sent» reminder on devices (ADR-0036 п. 7, Г9). */
    syncReminderTime: time("sync_reminder_time").notNull().default("19:00"),
    /**
     * Questions and the SKU attribute of standard reports (ADR-0061 п. 4, ADR-0066 п. 2): template
     * parameter → question or attribute key. An absent parameter may still be chosen automatically;
     * `null` — cleared by the Project admin, never chosen automatically.
     */
    reportParams: jsonb("report_params").notNull().default({}),
    /** «Мессенджер» (ADR-0100 п. 8, В3): off in a new project; off hides chats and closes routes. */
    messengerEnabled: boolean("messenger_enabled").notNull().default(false),
    /**
     * Months chat messages and their photos and files are kept (ADR-0100 п. 7): 1–120, media never
     * longer than messages.
     */
    chatRetentionMonths: integer("chat_retention_months").notNull().default(12),
    chatMediaRetentionMonths: integer("chat_media_retention_months").notNull().default(3),
    /**
     * Flags «Team chats» and «Announcements» (task M.9, ADR-0111): off hides those chats from
     * everyone and closes their routes; the chats and their messages stay until their term.
     */
    chatTeamEnabled: boolean("chat_team_enabled").notNull().default(true),
    chatAnnouncementsEnabled: boolean("chat_announcements_enabled").notNull().default(true),
    /**
     * «Журнал координат» (ADR-0124 п. 9, В1): off in a new project; off — devices stop recording,
     * the server stores no points and the admin screen is hidden; stored points stay until their term.
     */
    locationLogEnabled: boolean("location_log_enabled").notNull().default(false),
    /** Days journal points are kept by their measurement time (ADR-0124 п. 10, В2): 7–365. */
    locationRetentionDays: integer("location_retention_days").notNull().default(90),
    /**
     * «Заказы» (RFC-7 «Настройки проекта», ADR-0128 п. 6): off in a new project; off — the order
     * streams are empty and devices show no tab and no buttons; accepted orders stay. Needs a VAT
     * rate (`project_orders_vat_rate`).
     */
    ordersEnabled: boolean("orders_enabled").notNull().default(false),
    /** Spec `allowPriceTypeEdit`: the staff member may pick the price list of the order and lines. */
    orderAllowPriceListEdit: boolean("order_allow_price_list_edit").notNull().default(false),
    /** Spec `allowStockEdit`: the staff member may pick the warehouse. */
    orderAllowWarehouseEdit: boolean("order_allow_warehouse_edit").notNull().default(true),
    /** Spec `discountEdit`: order and line discounts. */
    orderDiscountEdit: boolean("order_discount_edit").notNull().default(false),
    /** Spec `deliveryTypeEnabled`: delivery method, required when on. */
    orderDeliveryTypeEnabled: boolean("order_delivery_type_enabled").notNull().default(false),
    /** Spec `promoActionsEnabled`: a promo of the outlet instead of the yes/no participation. */
    orderPromoEnabled: boolean("order_promo_enabled").notNull().default(false),
    /** VAT rate of the project, % (ADR-0127 п. 5); a rate of the SKU wins. Prices include VAT. */
    orderVatRate: numeric("order_vat_rate", { precision: 5, scale: 2 }),
    /** Last order number given out in the project (ADR-0128 п. 4); the next order takes +1. */
    orderLastNumber: integer("order_last_number").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    // ADR-0003 addendum: unique within the tenant ignoring case.
    uniqueIndex("project_tenant_name_unique").on(t.tenantId, sql`lower(${t.name})`),
    // Target of composite foreign keys: a child row cannot point to a project of another tenant.
    unique("project_tenant_id_id_unique").on(t.tenantId, t.id),
    check("project_photo_retention_positive", sql`${t.photoRetentionMonths} > 0`),
    check("project_edit_window_hours_range", sql`${t.editWindowHours} BETWEEN 0 AND 23`),
    check("project_report_params_object", sql`jsonb_typeof(${t.reportParams}) = 'object'`),
    check("project_chat_retention_range", sql`${t.chatRetentionMonths} BETWEEN 1 AND 120`),
    check(
      "project_chat_media_retention_range",
      sql`${t.chatMediaRetentionMonths} BETWEEN 1 AND ${t.chatRetentionMonths}`,
    ),
    check("project_location_retention_range", sql`${t.locationRetentionDays} BETWEEN 7 AND 365`),
    check("project_order_vat_rate_range", vatRateRange(t.orderVatRate)),
    check("project_orders_vat_rate", sql`NOT ${t.ordersEnabled} OR ${t.orderVatRate} IS NOT NULL`),
    check("project_order_last_number", sql`${t.orderLastNumber} >= 0`),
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
     * Deactivation time (RFC-1 «Аутентификация», ADR-0038): no sign-in and no normal refresh; the
     * mobile outbox is accepted for 7 days after it. Empty: the account is active.
     */
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("user_email_unique").on(sql`lower(${t.email})`)],
);

/**
 * User ↔ project + system role. Tenant-level table (ADR-0008): RLS filters by `tenant_id` only.
 * Org structure (RFC-0 «кому подчиняется», ADR-0050 п. 2): `supervisor_id` — a member of the same
 * project with the role `supervisor`; any number of levels, cycles are refused by the service.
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
    /** User the member reports to; empty — reports to nobody. */
    supervisorId: uuid("supervisor_id"),
    /**
     * Always `supervisor`: the role side of the key to the supervisor's membership, so that the
     * supervisor has that role, and keeps it while someone reports to them (ADR-0050 п. 2).
     */
    supervisorRole: membershipRole("supervisor_role")
      .notNull()
      .generatedAlwaysAs(sql`'supervisor'::membership_role`),
    /**
     * «Может создавать заказы» (ADR-0127 п. 3): a field worker of a project with orders enabled
     * creates orders; off by default. Supervisors never order (checked by the service).
     */
    canOrder: boolean("can_order").notNull().default(false),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "project_membership_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    foreignKey({
      name: "project_membership_supervisor_fk",
      columns: [t.projectId, t.supervisorId, t.supervisorRole],
      foreignColumns: [t.projectId, t.userId, t.role],
    }),
    unique("project_membership_project_user_unique").on(t.projectId, t.userId),
    // Target of the supervisor key.
    unique("project_membership_project_user_role_unique").on(t.projectId, t.userId, t.role),
    // Sign-in lookup and the `user` visibility policy go from the user to memberships.
    index("project_membership_user_idx").on(t.userId),
    // Subtree of a supervisor (slice 4, Г1): from a supervisor to the members reporting to them.
    index("project_membership_supervisor_idx").on(t.projectId, t.supervisorId),
    check(
      "project_membership_supervisor_role",
      sql`${t.supervisorId} IS NULL OR ${t.role} IN ('field_worker', 'supervisor')`,
    ),
    check("project_membership_supervisor_not_self", sql`${t.supervisorId} <> ${t.userId}`),
  ],
);

/** Application a sign-in session belongs to (ADR-0002). */
export const authApp = pgEnum("auth_app", ["mobile", "admin"]);

/** Store platforms of a release build (ADR-0069 п. 7) and of a push token (ADR-0116 п. 3). */
export const appPlatform = pgEnum("app_platform", ["android", "ios"]);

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
     * Highest visit-config `schema_version` the app on the device understands, as it last told the
     * API (header `X-Config-Schema-Version` of pull, ADR-0044). `null` — not told yet (builds before
     * task 3.8): such an app understands version 1.
     */
    maxSchemaVersion: integer("max_schema_version"),
    /**
     * Revoked by an admin (RFC-1 «Привязка к устройству», ADR-0038): its refresh tells the app to
     * wipe local data. A new sign-in on the device clears it.
     */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /**
     * FCM registration token of the installation (ADR-0116 п. 3), sent by the app after sign-in.
     * One owner per token: saving it on this row clears it on any other. Cleared on sign-out,
     * revocation, deactivation, anonymization and by FCM `UNREGISTERED`. Never logged.
     */
    pushToken: text("push_token"),
    pushPlatform: appPlatform("push_platform"),
    /** Language of the app's interface: the language of the notification text. */
    pushLocale: text("push_locale").$type<"en" | "ru">(),
    /** Last save of the token by the app: tokens not saved for 60 days are cleared (retention). */
    pushTokenUpdatedAt: timestamp("push_token_updated_at", { withTimezone: true }),
    /**
     * Notification settings of the device (ADR-0116 п. 8, plan В3): `{ tasks?, chat_messages? }`, booleans;
     * a missing key is on. Kept when the token is cleared.
     */
    pushPrefs: jsonb("push_prefs").$type<PushPrefs>().notNull().default({}),
    ...timestamps,
  },
  (t) => [
    unique("device_user_client_device_unique").on(t.userId, t.clientDeviceId),
    uniqueIndex("device_push_token_unique").on(t.pushToken).where(sql`${t.pushToken} IS NOT NULL`),
    check(
      "device_push_token_fields",
      sql`(${t.pushToken} IS NULL) = (${t.pushPlatform} IS NULL) AND (${t.pushToken} IS NULL) = (${t.pushLocale} IS NULL) AND (${t.pushToken} IS NULL) = (${t.pushTokenUpdatedAt} IS NULL)`,
    ),
    check("device_push_locale", sql`${t.pushLocale} IN ('en', 'ru')`),
    check("device_push_token_length", sql`length(${t.pushToken}) BETWEEN 1 AND 4096`),
    check("device_push_prefs_object", sql`jsonb_typeof(${t.pushPrefs}) = 'object'`),
  ],
);

/** Switchable kinds of visible notifications of a device (ADR-0116 п. 8, plan В3). */
export interface PushPrefs {
  /** «Задачи»: a new task. */
  tasks?: boolean;
  /** «Сообщения в чатах»: direct, group and team chats; announcements are not switchable. */
  chat_messages?: boolean;
}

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

/** Binary column (`bytea`); node-postgres reads it as a Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * Copy of the key of a phone's local database (ADR-0012 п. 2, ADR-0042): `db_id` is the open id of
 * the database file, the key is encrypted with AES-256-GCM under `DB_KEY_SECRET` (AAD — `db_id` and
 * `user_id`). One copy per database and user: after a change of user the database keeps the outbox
 * of the previous one. `device_id` — the device the copy was last saved from; `seen_at` — its last
 * sign-in or refresh (the copy goes after 30 days without one).
 */
export const dbKeyCopy = pgTable(
  "db_key_copy",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dbId: uuid("db_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => device.id),
    nonce: bytea("nonce").notNull(),
    ciphertext: bytea("ciphertext").notNull(),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [
    unique("db_key_copy_db_user_unique").on(t.dbId, t.userId),
    index("db_key_copy_device_idx").on(t.deviceId),
    index("db_key_copy_user_idx").on(t.userId),
    check("db_key_copy_nonce_length", sql`octet_length(${t.nonce}) = 12`),
    // 32 bytes of key and the 16-byte GCM tag.
    check("db_key_copy_ciphertext_length", sql`octet_length(${t.ciphertext}) = 48`),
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
    /** Name for customers (spec «public name»): orders list and PDF (RFC-7 «Данные»). */
    publicName: text("public_name"),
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

/**
 * Cancellation reasons of a project (ADR-0034 п. 4, ADR-0036 п. 5). Deactivated, never deleted:
 * visits refer to a reason by key. A trigger gives every new project the standard reasons; devices
 * receive the active ones in `settings` of every pull.
 */
export const cancelReason = pgTable(
  "cancel_reason",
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
      name: "cancel_reason_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    // Unique within the project; also the target of the visit's reason, so that a visit refers to
    // a reason of its own project.
    unique("cancel_reason_tenant_project_key_unique").on(t.tenantId, t.projectId, t.key),
    check("cancel_reason_key_format", sql`${t.key} ~ '^[a-z][a-z0-9_]*$'`),
    check("cancel_reason_name_not_blank", sql`btrim(${t.name}) <> ''`),
  ],
);

/** `a[1] < a[2] < …` up to `max` elements: distinct values in one canonical order, no subquery. */
const strictlyAscending = (a: ExtraConfigColumn, max: number) =>
  sql.join(
    Array.from(
      { length: max - 1 },
      (_, i) =>
        sql`coalesce(${a}[${sql.raw(String(i + 1))}] < ${a}[${sql.raw(String(i + 2))}], true)`,
    ),
    sql` AND `,
  );

/**
 * Rule of the visit plan (ADR-0034 п. 1, ADR-0036 п. 3): «user, outlet — these weekdays every N
 * weeks from … to …», or a one-off visit on `valid_from` when `weekdays` is empty. An input of the
 * expansion into `visit_plan` (task 3.2); devices never receive it. Deactivated, never deleted.
 */
export const visitPlanRule = pgTable(
  "visit_plan_rule",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    outletId: uuid("outlet_id").notNull(),
    /** ISO days of week in ascending order, 1 = Monday … 7 = Sunday. Empty: a one-off visit on `valid_from`. */
    weekdays: smallint("weekdays").array(),
    /** 1 — every week, 2 — every other week…; weeks are counted from the week of `valid_from`. */
    cycleWeeks: integer("cycle_weeks").notNull().default(1),
    validFrom: date("valid_from").notNull(),
    /** Empty: open-ended. */
    validTo: date("valid_to"),
    /** Template of the planned visit; empty — chosen by `applies_to` (ADR-0033, Г2). */
    templateKey: text("template_key"),
    /** Order in the day; empty — after the ordered ones. */
    position: integer("position"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "visit_plan_rule_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    unique("visit_plan_rule_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("visit_plan_rule_project_user_idx").on(t.projectId, t.userId),
    index("visit_plan_rule_outlet_idx").on(t.outletId),
    check(
      "visit_plan_rule_weekdays_valid",
      sql`${t.weekdays} IS NULL OR (coalesce(array_ndims(${t.weekdays}), 0) = 1
        AND cardinality(${t.weekdays}) <= 7
        AND ${t.weekdays} <@ '{1,2,3,4,5,6,7}'::smallint[]
        AND ${strictlyAscending(t.weekdays, 7)})`,
    ),
    check(
      "visit_plan_rule_one_off_single_day",
      sql`${t.weekdays} IS NOT NULL OR ${t.validTo} IS NOT DISTINCT FROM ${t.validFrom}`,
    ),
    check("visit_plan_rule_cycle_range", sql`${t.cycleWeeks} BETWEEN 1 AND 52`),
    check("visit_plan_rule_dates_order", sql`${t.validTo} >= ${t.validFrom}`),
    check("visit_plan_rule_position_not_negative", sql`${t.position} >= 0`),
  ],
);

/**
 * Planned visit (RFC-0 `VisitPlan`): one row per «user × outlet × date», expanded from rules for
 * the window «yesterday … +7 days» (task 3.2) and sent to devices by the `plans` stream (RFC-1).
 * The date is a calendar day in the outlet's time zone, like `visit.local_date`; the server links
 * visits to it (ADR-0036 п. 1). Removed from the plan — deactivated, so devices learn it by change_seq.
 */
export const visitPlan = pgTable(
  "visit_plan",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    outletId: uuid("outlet_id").notNull(),
    planDate: date("plan_date").notNull(),
    /** The rule the row was expanded from; its template and position as of the expansion. */
    ruleId: uuid("rule_id").notNull(),
    templateKey: text("template_key"),
    position: integer("position"),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "visit_plan_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    foreignKey({
      name: "visit_plan_rule_fk",
      columns: [t.tenantId, t.projectId, t.ruleId],
      foreignColumns: [visitPlanRule.tenantId, visitPlanRule.projectId, visitPlanRule.id],
    }),
    unique("visit_plan_user_outlet_date_unique").on(t.userId, t.outletId, t.planDate),
    // Target of the visit's link: a visit refers to a planned visit of its own project, user,
    // outlet and date (ADR-0036 п. 1).
    unique("visit_plan_link_target_unique").on(
      t.tenantId,
      t.projectId,
      t.id,
      t.userId,
      t.outletId,
      t.planDate,
    ),
    index("visit_plan_project_user_date_idx").on(t.projectId, t.userId, t.planDate),
    index("visit_plan_project_change_seq_idx").on(t.projectId, t.changeSeq),
    index("visit_plan_rule_id_idx").on(t.ruleId),
    check("visit_plan_position_not_negative", sql`${t.position} >= 0`),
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
    /** Planned visit of the same user, outlet and date (the key enforces it); set by the server (ADR-0036 п. 1). */
    visitPlanId: uuid("visit_plan_id"),
    /** Cancellation (ADR-0034 п. 4): reason and time are set exactly when the status is cancelled. */
    cancelReasonKey: text("cancel_reason_key"),
    cancelComment: text("cancel_comment"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** By the device's monotonic clock (Г4). */
    durationSeconds: integer("duration_seconds"),
    /** Computed by the server at reception from the start and the outlet (Г3); empty — unknown. */
    distanceM: integer("distance_m"),
    outsideGeofence: boolean("outside_geofence"),
    /** Reception of the latest correction (RFC-1 п. 4); empty — never corrected. */
    correctedAt: timestamp("corrected_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "visit_visit_plan_fk",
      columns: [t.tenantId, t.projectId, t.visitPlanId, t.userId, t.outletId, t.localDate],
      foreignColumns: [
        visitPlan.tenantId,
        visitPlan.projectId,
        visitPlan.id,
        visitPlan.userId,
        visitPlan.outletId,
        visitPlan.planDate,
      ],
    }),
    foreignKey({
      name: "visit_cancel_reason_fk",
      columns: [t.tenantId, t.projectId, t.cancelReasonKey],
      foreignColumns: [cancelReason.tenantId, cancelReason.projectId, cancelReason.key],
    }),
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
    index("visit_visit_plan_idx").on(t.visitPlanId),
    check(
      "visit_cancelled_has_reason",
      sql`CASE WHEN ${t.status} = 'cancelled'
        THEN ${t.cancelReasonKey} IS NOT NULL AND ${t.cancelledAt} IS NOT NULL
        ELSE ${t.cancelReasonKey} IS NULL AND ${t.cancelledAt} IS NULL AND ${t.cancelComment} IS NULL
        END`,
    ),
    check("visit_duration_not_negative", sql`${t.durationSeconds} >= 0`),
    check("visit_distance_not_negative", sql`${t.distanceM} >= 0`),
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
 * answer in a per_product block (ADR-0027). Either `question_key` or `task_id` (RFC-0, ADR-0050 п. 4):
 * an answer to a question of the template, or the result of a supervisor's task.
 */
export const answer = pgTable(
  "answer",
  {
    id: uuid("id").notNull().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    visitId: uuid("visit_id").notNull(),
    localDate: date("local_date").notNull(),
    /** Question of the template; empty in the result of a task. */
    questionKey: text("question_key"),
    /** Task the answer is the result of (ADR-0050 п. 4); empty in an answer to a question. */
    taskId: uuid("task_id"),
    /** SKU of an answer in a per_product block (ADR-0027); `null` in a single block. */
    productId: uuid("product_id"),
    /** JSON value of the answer in the format of its question type (RFC-2); a task result — `{done, comment}`. */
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
    foreignKey({
      name: "answer_task_fk",
      columns: [t.tenantId, t.projectId, t.taskId],
      foreignColumns: [visitTask.tenantId, visitTask.projectId, visitTask.id],
    }),
    // One answer per question and SKU, answers of a single block (no SKU) clash too (ADR-0027); one
    // result per task (ADR-0050 п. 4).
    unique("answer_visit_question_task_product_unique")
      .on(t.visitId, t.questionKey, t.taskId, t.productId, t.localDate)
      .nullsNotDistinct(),
    index("answer_task_idx").on(t.taskId).where(sql`${t.taskId} IS NOT NULL`),
    ...questionOrTaskChecks("answer", t.questionKey, t.taskId, t.productId),
  ],
);

/**
 * RFC-0 «Answer», «Photo»: a row belongs either to a question of the template or to a task
 * (ADR-0050 п. 4); a task result has no SKU.
 */
const questionOrTaskChecks = (
  name: string,
  questionKey: ExtraConfigColumn,
  taskId: ExtraConfigColumn,
  productId: ExtraConfigColumn,
) => [
  check(`${name}_question_or_task`, sql`num_nonnulls(${questionKey}, ${taskId}) = 1`),
  check(`${name}_task_without_product`, sql`${taskId} IS NULL OR ${productId} IS NULL`),
];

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
    /** Question of the answer the photo is in; empty in the result of a task. */
    questionKey: text("question_key"),
    /** Task whose result the photo is in (ADR-0050 п. 4); empty in an answer to a question. */
    taskId: uuid("task_id"),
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
    /**
     * Not in the latest revision of its visit (ADR-0040 п. 3): hidden and never uploaded; the file of
     * an uploaded one stays until `expires_at`. Empty — the photo is in the visit.
     */
    removedAt: timestamp("removed_at", { withTimezone: true }),
    /**
     * When the worker deleted the file and its thumbnail by retention (task 7.4, ADR-0086): the row
     * stays, so visits and reports keep counting it. Only an uploaded photo is deleted.
     */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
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
    foreignKey({
      name: "photo_task_fk",
      columns: [t.tenantId, t.projectId, t.taskId],
      foreignColumns: [visitTask.tenantId, visitTask.projectId, visitTask.id],
    }),
    index("photo_visit_idx").on(t.visitId),
    index("photo_id_idx").on(t.id),
    index("photo_task_idx").on(t.taskId).where(sql`${t.taskId} IS NOT NULL`),
    // Photos still to be deleted by retention: the worker's batches and the «next deletion» summary.
    index("photo_retention_idx")
      .on(t.projectId, t.expiresAt)
      .where(sql`${t.expiresAt} IS NOT NULL AND ${t.deletedAt} IS NULL`),
    // «Has the project's deletion started» without scanning its photos (the reminder of В3).
    index("photo_deleted_idx").on(t.projectId).where(sql`${t.deletedAt} IS NOT NULL`),
    ...questionOrTaskChecks("photo", t.questionKey, t.taskId, t.productId),
    check(
      "photo_uploaded_complete",
      sql`${t.uploadStatus} <> 'uploaded' OR (${t.sizeBytes} IS NOT NULL AND ${t.sha256} IS NOT NULL
        AND ${t.uploadedAt} IS NOT NULL AND ${t.expiresAt} IS NOT NULL)`,
    ),
    check("photo_deleted_uploaded", sql`${t.deletedAt} IS NULL OR ${t.uploadStatus} = 'uploaded'`),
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
    /** Weight of one unit, kg (spec §5.2: 0 when absent); order weight in the PDF. */
    weightKg: numeric("weight_kg", { precision: 12, scale: 3 }).notNull().default("0"),
    /** VAT rate of the SKU, % (ADR-0127 п. 5); empty — the rate of the project. */
    vatRate: numeric("vat_rate", { precision: 5, scale: 2 }),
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
    check("product_weight_kg", sql`${t.weightKg} >= 0`),
    check("product_vat_rate_range", vatRateRange(t.vatRate)),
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

/**
 * Journal of refused visit uploads (ADR-0040 п. 9, Г8): every 400, 409 and 422 of `PUT /visits/{uuid}`
 * with the reason; the visit itself is not stored. Read by the worker's sync status (task 3.13) and
 * the supervisor (slice 4).
 */
export const visitRejection = pgTable(
  "visit_rejection",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    visitId: uuid("visit_id").notNull(),
    /** As sent; no foreign key: an unknown outlet is a reason of refusal too. */
    outletId: uuid("outlet_id"),
    revision: integer("revision"),
    /** 400, 409 or 422. */
    statusCode: integer("status_code").notNull(),
    /** `code` of `VisitRejected`, or `bad_request` for a body not by the schema. */
    code: text("code").notNull(),
    /** `errors` of `invalid_answers`, or `{ message }` of a 400. */
    details: jsonb("details"),
    deviceTime: timestamp("device_time", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "visit_rejection_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    index("visit_rejection_project_user_idx").on(t.projectId, t.userId, t.receivedAt),
    check("visit_rejection_status_code", sql`${t.statusCode} IN (400, 409, 422)`),
  ],
);

// ---------------------------------------------------------------------------------------------
// Slice 4 (task 4.1, ADR-0050): supervisor tasks and the time of the last pull. Project-level
// tables like those of slices 1–3.

/**
 * Stored status of a task (ADR-0050 п. 1, Г5): `cancelled` is an addition to RFC-0; `expired` is not
 * stored — an `open` task after the end of `due_date` in the project's time zone.
 */
export const taskStatus = pgEnum("task_status", ["open", "done", "cancelled"]);

/**
 * Task of a supervisor (RFC-0 `VisitTask`, ADR-0049 п. 2): one outlet, one assignee, a due date. The id
 * is generated on the device (`PUT /tasks/{uuid}`, RFC-1) or by the server for the admin. Sent to
 * devices by the `tasks` stream; never deleted, a cancellation is a status. Done by the visit that
 * sent its result: `done_visit_*` refer to it.
 */
export const visitTask = pgTable(
  "visit_task",
  {
    id: uuid("id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    /** Supervisor, Project admin or Platform admin (not a member, hence a key to the account). */
    authorId: uuid("author_id")
      .notNull()
      .references(() => user.id),
    /** Member of the project who does the task. */
    assigneeId: uuid("assignee_id").notNull(),
    outletId: uuid("outlet_id").notNull(),
    /** Last day of the task in the project's time zone. */
    dueDate: date("due_date").notNull(),
    description: text("description").notNull(),
    /** At least one photo in the result (ADR-0049 п. 2). */
    photoRequired: boolean("photo_required").notNull().default(false),
    status: taskStatus("status").notNull().default("open"),
    /** Server time of the result that closed the task, and that visit. Set exactly when `done`. */
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneVisitId: uuid("done_visit_id"),
    doneVisitLocalDate: date("done_visit_local_date"),
    /** Set exactly when `cancelled`. */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /**
     * Example photo (Г6): one per task, the id and object key are known before the upload; size,
     * SHA-256 and time are set by `complete`, like those of a visit photo.
     */
    examplePhotoId: uuid("example_photo_id"),
    examplePhotoStorageKey: text("example_photo_storage_key"),
    examplePhotoSizeBytes: integer("example_photo_size_bytes"),
    examplePhotoSha256: text("example_photo_sha256"),
    examplePhotoUploadedAt: timestamp("example_photo_uploaded_at", { withTimezone: true }),
    /**
     * Upload time + the project's photo retention, moved by a change of the retention like that of a
     * visit photo; the worker deletes the file after it and sets `example_photo_deleted_at`
     * (task 7.4, ADR-0086).
     */
    examplePhotoExpiresAt: timestamp("example_photo_expires_at", { withTimezone: true }),
    examplePhotoDeletedAt: timestamp("example_photo_deleted_at", { withTimezone: true }),
    /**
     * SHA-256 of the canonical body of `PUT /tasks/{uuid}` (ADR-0054 п. 2): a repeat with the same
     * body is accepted, another body is 409. Empty for tasks set in the admin app.
     */
    contentHash: text("content_hash"),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "visit_task_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    foreignKey({
      name: "visit_task_assignee_fk",
      columns: [t.projectId, t.assigneeId],
      foreignColumns: [projectMembership.projectId, projectMembership.userId],
    }),
    foreignKey({
      name: "visit_task_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    foreignKey({
      name: "visit_task_done_visit_fk",
      columns: [t.tenantId, t.projectId, t.doneVisitId, t.doneVisitLocalDate],
      foreignColumns: [visit.tenantId, visit.projectId, visit.id, visit.localDate],
    }),
    // Target of task results in answers and photos.
    unique("visit_task_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("visit_task_project_change_seq_idx").on(t.projectId, t.changeSeq),
    index("visit_task_project_assignee_idx").on(t.projectId, t.assigneeId, t.status),
    index("visit_task_project_author_idx").on(t.projectId, t.authorId),
    index("visit_task_outlet_idx").on(t.outletId),
    check("visit_task_description_not_blank", sql`btrim(${t.description}) <> ''`),
    check(
      "visit_task_done_fields",
      sql`(${t.status} = 'done') = (${t.doneAt} IS NOT NULL)
        AND (${t.status} = 'done') = (${t.doneVisitId} IS NOT NULL)
        AND (${t.doneVisitId} IS NULL) = (${t.doneVisitLocalDate} IS NULL)`,
    ),
    check(
      "visit_task_cancelled_fields",
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} IS NOT NULL)`,
    ),
    check(
      "visit_task_example_photo_key",
      sql`(${t.examplePhotoId} IS NULL) = (${t.examplePhotoStorageKey} IS NULL)`,
    ),
    check(
      "visit_task_example_photo_uploaded",
      sql`(${t.examplePhotoUploadedAt} IS NULL) = (${t.examplePhotoSizeBytes} IS NULL)
        AND (${t.examplePhotoUploadedAt} IS NULL) = (${t.examplePhotoSha256} IS NULL)
        AND (${t.examplePhotoUploadedAt} IS NULL OR ${t.examplePhotoId} IS NOT NULL)`,
    ),
    check(
      "visit_task_example_photo_retention",
      sql`(${t.examplePhotoExpiresAt} IS NULL OR ${t.examplePhotoUploadedAt} IS NOT NULL)
        AND (${t.examplePhotoDeletedAt} IS NULL OR ${t.examplePhotoExpiresAt} IS NOT NULL)`,
    ),
    check("visit_task_example_photo_size_positive", sql`${t.examplePhotoSizeBytes} > 0`),
    check("visit_task_example_photo_sha256_hex", sql`${t.examplePhotoSha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

/**
 * Sync state of a user in a project (ADR-0050 п. 5, Г9): the time of the last pull, for «последняя
 * синхронизация» of `team_status` (task 4.8). Written by `sync`; not synchronised itself.
 */
export const userSyncState = pgTable(
  "user_sync_state",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    lastPullAt: timestamp("last_pull_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "user_sync_state_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("user_sync_state_project_user_unique").on(t.projectId, t.userId),
  ],
);

// ---------------------------------------------------------------------------------------------
// Slice 5 (task 5.1, ADR-0062): the queue of mart events, reports, and the marts of schema `rpt`.
// Project-level tables like those of slices 1–4. The marts are derived data the worker rebuilds
// from the working tables (task 5.2): no keys to working tables, only to the project.

/** Kinds of events of `rpt_outbox` (ADR-0062 п. 8). */
export const rptEventKind = pgEnum("rpt_event_kind", [
  "visit_accepted",
  "photo_completed",
  "plan_changed",
  "task_changed",
  "outlet_changed",
  "product_changed",
  "member_changed",
  /** A photo of a chat is uploaded: the worker makes its thumbnail (ADR-0106 п. 7). */
  "chat_photo_uploaded",
  /** An order is accepted: its rows of `fact_order` and `fact_order_line` (task O.16, ADR-0140). */
  "order_accepted",
]);

/**
 * Queue of mart events (RFC-5 «Обновление витрин», ADR-0062 п. 7): written by `reportsOutbox.enqueue`
 * in the writer's transaction, read and deleted by the worker. `payload` holds ids and dates only.
 */
export const rptOutbox = pgTable(
  "rpt_outbox",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    kind: rptEventKind("kind").notNull(),
    payload: jsonb("payload").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Failed attempts of the worker; a retry waits until `available_at`. */
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "rpt_outbox_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    index("rpt_outbox_project_available_idx").on(t.projectId, t.availableAt, t.id),
    check("rpt_outbox_payload_object", sql`jsonb_typeof(${t.payload}) = 'object'`),
    check("rpt_outbox_attempts_not_negative", sql`${t.attempts} >= 0`),
  ],
);

/**
 * Report of a project (RFC-5 «ReportDefinition», ADR-0062 п. 10): a standard one from a template of
 * `contracts/report-templates/` (`template_key`), or an own one of slice 6 (no key). `views` — its
 * 1–3 `ReportDefinition`s, the first is the main one (ADR-0063 п. 4).
 */
export const report = pgTable(
  "report",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    templateKey: text("template_key"),
    views: jsonb("views").notNull(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "report_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    unique("report_project_template_unique").on(t.projectId, t.templateKey),
    check(
      "report_views_array",
      sql`jsonb_typeof(${t.views}) = 'array' AND jsonb_array_length(${t.views}) BETWEEN 1 AND 3`,
    ),
    check("report_template_key_format", sql`${t.templateKey} ~ '^[a-z][a-z0-9_]*$'`),
  ],
);

/**
 * What a file of `report_export` is (ADR-0076): a report in Excel, photos in a ZIP archive, or the
 * orders of the admin list in Excel (task O.10, ADR-0136).
 */
export const reportExportKind = pgEnum("report_export_kind", ["excel", "zip", "orders"]);

/** `queued` → `running` → `done` | `failed`; a stalled `running` is picked up again (ADR-0076 п. 3). */
export const reportExportStatus = pgEnum("report_export_status", [
  "queued",
  "running",
  "done",
  "failed",
]);

/** A column of the Excel sheet «Data»: the column of the compiled report (ADR-0065 п. 10). */
export interface ExportColumn {
  field: string;
  label: string;
  /** Field type of the catalog or metric type (`money`, `percent`, `datetime`…). */
  type: string;
  grain?: string | undefined;
  /** ISO 4217 code of a money metric (Г11). */
  currency?: string | undefined;
  /** Labels of values by key: options of a question, names of cancellation reasons. */
  options?: Record<string, string> | undefined;
  /**
   * Data of the row, not written as a column (ADR-0087 п. 4): `answer.type` of «Answers» tells how
   * to read the `answer` value of the same row.
   */
  hidden?: boolean | undefined;
}

/**
 * What the worker runs (ADR-0076 п. 2), written by the API when the export is created: the query of
 * the compiler (or of the photo report) as parameterised SQL text, never built from user text.
 */
/** One sheet of an Excel export: a view of the report (ADR-0076 п. 3). */
export interface ExportSheet {
  /** Name of the sheet: the view's title, or «Data», «Data 2»… */
  name: string;
  /** SQL text with `$n` placeholders and the values of the parameters, in their order. */
  query: { text: string; params: unknown[] };
  columns: ExportColumn[];
  /** Columns whose values are ids with a name in `l<i>`. */
  labelled: number[];
}

export type ReportExportJob =
  | {
      kind: "excel";
      /** Views of the report in the order of the screen, a sheet each. */
      sheets: ExportSheet[];
      /** Rows all sheets may take together; each query asks for one more. */
      maxRows: number;
      /** IANA zone of the project: times of the sheet are its wall clock. */
      timezone: string;
      /** Lines of the sheet «Parameters»: report, sheets, period, filters, who and when. */
      parameters: [string, string][];
    }
  | {
      kind: "zip";
      /** Photos to pack: `visit_date`, `outlet_name`, `question_key`, `storage_key`, in order. */
      query: { text: string; params: unknown[] };
      maxPhotos: number;
    };

/**
 * A file a user asked for (task 5.9, ADR-0076, Г10): a report in Excel or photos in a ZIP. The row
 * is the source of truth of the job — the worker's queue in Valkey is rebuilt from it. The file
 * lives in the photo bucket under `exports/…` and is removed by the bucket's lifecycle rule after
 * 7 days; the row is not deleted.
 */
export const reportExport = pgTable(
  "report_export",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    /** Who asked: only they see the export. */
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    kind: reportExportKind("kind").notNull(),
    /** The report of an Excel export; a ZIP has none. */
    reportId: uuid("report_id").references(() => report.id),
    /** Name of the file without extension: the report title or «Photos», and the date. */
    title: text("title").notNull(),
    /** The screen's filters as the API received them (shown again by the admin app). */
    params: jsonb("params").notNull().default({}),
    job: jsonb("job").$type<ReportExportJob>().notNull(),
    /**
     * Language of the request that created the export (ADR-0094 п. 8): the worker writes the sheet
     * «Parameters» and the values it names itself in it; the API wrote the rest of the texts.
     */
    locale: text("locale").$type<"en" | "ru">().notNull().default("en"),
    status: reportExportStatus("status").notNull().default("queued"),
    /** Rows (Excel) or photos (ZIP) written so far. */
    doneCount: integer("done_count").notNull().default(0),
    /** Photos of a ZIP, counted when created; Excel — unknown until the end. */
    totalCount: integer("total_count"),
    storageKey: text("storage_key"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    /** Code of the failure: `too_many_rows`, `too_heavy`, `failed`. */
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Heartbeat of a running job: progress writes it; a stale one is picked up again. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** First download link given: the badge of the header counts ready exports without it. */
    downloadedAt: timestamp("downloaded_at", { withTimezone: true }),
    /** Created + 7 days: the file is gone by then (lifecycle rule), the API shows nothing after. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    foreignKey({
      name: "report_export_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    index("report_export_owner_idx").on(t.projectId, t.createdBy, t.createdAt),
    index("report_export_pending_idx")
      .on(t.status, t.updatedAt)
      .where(sql`${t.status} IN ('queued', 'running')`),
    check("report_export_excel_report", sql`(${t.kind} = 'excel') = (${t.reportId} IS NOT NULL)`),
    check(
      "report_export_done_file",
      sql`(${t.status} = 'done') = (${t.storageKey} IS NOT NULL AND ${t.sizeBytes} IS NOT NULL)`,
    ),
    check("report_export_failed_error", sql`(${t.status} = 'failed') = (${t.error} IS NOT NULL)`),
    check("report_export_counts", sql`${t.doneCount} >= 0 AND ${t.attempts} >= 0`),
    check("report_export_job_object", sql`jsonb_typeof(${t.job}) = 'object'`),
    check("report_export_expires", sql`${t.expiresAt} > ${t.createdAt}`),
    check("report_export_locale", sql`${t.locale} IN ('en', 'ru')`),
  ],
);

/** Marts (RFC-5 «Витрины»): same RLS as the working tables, own schema. */
export const rpt = pgSchema("rpt");

const martColumns = () => ({
  tenantId: uuid("tenant_id").notNull(),
  projectId: uuid("project_id").notNull(),
  /** When the worker last wrote the row. */
  refreshedAt: timestamp("refreshed_at", { withTimezone: true }).notNull().defaultNow(),
});

const martProject = (
  name: string,
  t: { tenantId: ExtraConfigColumn; projectId: ExtraConfigColumn },
) =>
  foreignKey({
    name: `${name}_project_fk`,
    columns: [t.tenantId, t.projectId],
    foreignColumns: [project.tenantId, project.id],
  });

/** Outlet with its current fields and attributes (RFC-5: no history of attributes in the MVP). */
export const dimOutlet = rpt.table(
  "dim_outlet",
  {
    outletId: uuid("outlet_id").primaryKey(),
    ...martColumns(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    address: text("address"),
    city: text("city"),
    region: text("region"),
    chain: text("chain"),
    channel: text("channel"),
    timezone: text("timezone").notNull(),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    attributes: jsonb("attributes").notNull().default({}),
    active: boolean("active").notNull(),
  },
  (t) => [
    martProject("dim_outlet", t),
    index("dim_outlet_project_idx").on(t.projectId),
    index("dim_outlet_attributes_idx").using("gin", t.attributes),
  ],
);

/** SKU with its current fields and attributes. */
export const dimProduct = rpt.table(
  "dim_product",
  {
    productId: uuid("product_id").primaryKey(),
    ...martColumns(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    brand: text("brand"),
    category: text("category"),
    attributes: jsonb("attributes").notNull().default({}),
    active: boolean("active").notNull(),
  },
  (t) => [
    martProject("dim_product", t),
    index("dim_product_project_idx").on(t.projectId),
    index("dim_product_attributes_idx").using("gin", t.attributes),
  ],
);

/**
 * Member of a project (ADR-0062 п. 3): the account name and deactivation, the role and supervisor of
 * the membership. A removed member stays with `is_member = false`, so old reports keep the name.
 */
export const dimUser = rpt.table(
  "dim_user",
  {
    userId: uuid("user_id").notNull(),
    ...martColumns(),
    name: text("name").notNull(),
    role: membershipRole("role").notNull(),
    supervisorId: uuid("supervisor_id"),
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    isMember: boolean("is_member").notNull().default(true),
  },
  (t) => [
    primaryKey({ name: "dim_user_pk", columns: [t.projectId, t.userId] }),
    martProject("dim_user", t),
    index("dim_user_project_supervisor_idx").on(t.projectId, t.supervisorId),
  ],
);

/** Visit (ADR-0062 п. 4): completed or cancelled, the latest revision. */
export const factVisit = rpt.table(
  "fact_visit",
  {
    visitId: uuid("visit_id").primaryKey(),
    ...martColumns(),
    visitDate: date("visit_date").notNull(),
    userId: uuid("user_id").notNull(),
    /** Supervisor of the user when the worker wrote the visit (grouping «по супервайзеру», Г6). */
    supervisorId: uuid("supervisor_id"),
    outletId: uuid("outlet_id").notNull(),
    configVersion: integer("config_version").notNull(),
    templateKey: text("template_key").notNull(),
    visitPlanId: uuid("visit_plan_id"),
    planned: boolean("planned").notNull().generatedAlwaysAs(sql`visit_plan_id IS NOT NULL`),
    status: visitStatus("status").notNull(),
    cancelReasonKey: text("cancel_reason_key"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    durationSeconds: integer("duration_seconds"),
    distanceM: integer("distance_m"),
    outsideGeofence: boolean("outside_geofence"),
    revision: integer("revision").notNull(),
    correctedAt: timestamp("corrected_at", { withTimezone: true }),
    corrected: boolean("corrected").notNull().generatedAlwaysAs(sql`corrected_at IS NOT NULL`),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    martProject("fact_visit", t),
    index("fact_visit_project_date_idx").on(t.projectId, t.visitDate),
    index("fact_visit_project_user_date_idx").on(t.projectId, t.userId, t.visitDate),
    index("fact_visit_project_outlet_date_idx").on(t.projectId, t.outletId, t.visitDate),
    check("fact_visit_status_stored", sql`${t.status} IN ('completed', 'cancelled')`),
    check(
      "fact_visit_cancelled_has_reason",
      sql`(${t.status} = 'cancelled') = (${t.cancelReasonKey} IS NOT NULL)`,
    ),
  ],
);

/**
 * Answer (RFC-5): one row per answer, per question × SKU in a per_product block, per chosen option
 * of a multiselect. Partitioned by month of `visit_date` (the partitioning is in the migration). No
 * key: the worker deletes the rows of a visit and inserts them again.
 */
export const factAnswer = rpt.table(
  "fact_answer",
  {
    ...martColumns(),
    visitId: uuid("visit_id").notNull(),
    visitDate: date("visit_date").notNull(),
    userId: uuid("user_id").notNull(),
    outletId: uuid("outlet_id").notNull(),
    productId: uuid("product_id"),
    questionKey: text("question_key").notNull(),
    valBool: boolean("val_bool"),
    /** `number` and `money` (a string like «12.50» in the answer). */
    valNum: numeric("val_num"),
    valText: text("val_text"),
    valDateFrom: date("val_date_from"),
    valDateTo: date("val_date_to"),
    valOption: text("val_option"),
  },
  (t) => [
    martProject("fact_answer", t),
    index("fact_answer_project_question_date_idx").on(t.projectId, t.questionKey, t.visitDate),
    index("fact_answer_project_product_date_idx").on(t.projectId, t.productId, t.visitDate),
    index("fact_answer_visit_idx").on(t.visitId),
    /** Last prices of outlets (ADR-0068 п. 2). */
    index("fact_answer_outlet_date_idx").on(t.outletId, t.visitDate),
  ],
);

/**
 * Photo (RFC-5): written at `complete`, independently of its visit. A photo deleted by retention
 * keeps its row with `deleted_at`, so counts never change backwards. Partitioned like `fact_answer`.
 */
export const factPhoto = rpt.table(
  "fact_photo",
  {
    photoId: uuid("photo_id").notNull(),
    ...martColumns(),
    visitId: uuid("visit_id").notNull(),
    visitDate: date("visit_date").notNull(),
    userId: uuid("user_id").notNull(),
    outletId: uuid("outlet_id").notNull(),
    /** Question of the photo; empty for a photo of a task result. */
    questionKey: text("question_key"),
    taskId: uuid("task_id"),
    productId: uuid("product_id"),
    source: photoSource("source").notNull(),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull(),
    /** Taken before the visit day (RFC-4 «старое фото»). */
    oldPhoto: boolean("old_photo").notNull().default(false),
    storageKey: text("storage_key").notNull(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /**
     * When the worker stored the 400 px thumbnail (ADR-0067 п. 2–3); empty — none, the photo report
     * shows the original. Kept when the worker deletes and inserts the row again.
     */
    thumbAt: timestamp("thumb_at", { withTimezone: true }),
    /** The stored file differs from the SHA-256 checked at `complete` (ADR-0020, ADR-0067 п. 2). */
    sha256Mismatch: boolean("sha256_mismatch").notNull().default(false),
  },
  (t) => [
    primaryKey({ name: "fact_photo_pk", columns: [t.visitDate, t.photoId] }),
    martProject("fact_photo", t),
    index("fact_photo_project_date_idx").on(t.projectId, t.visitDate),
    index("fact_photo_visit_idx").on(t.visitId),
    check("fact_photo_question_or_task", sql`num_nonnulls(question_key, task_id) = 1`),
  ],
);

/**
 * Active planned visit (ADR-0062 п. 5): only the link to its visit is stored; «не выполнен» is
 * computed by the compiler (a past date without a visit that is not cancelled).
 */
export const factPlan = rpt.table(
  "fact_plan",
  {
    planId: uuid("plan_id").primaryKey(),
    ...martColumns(),
    planDate: date("plan_date").notNull(),
    userId: uuid("user_id").notNull(),
    outletId: uuid("outlet_id").notNull(),
    visitId: uuid("visit_id"),
    visitStatus: visitStatus("visit_status"),
  },
  (t) => [
    martProject("fact_plan", t),
    index("fact_plan_project_date_idx").on(t.projectId, t.planDate),
    index("fact_plan_project_user_date_idx").on(t.projectId, t.userId, t.planDate),
    index("fact_plan_visit_idx").on(t.visitId),
    check("fact_plan_visit_status", sql`(${t.visitId} IS NULL) = (${t.visitStatus} IS NULL)`),
  ],
);

/** Task of a supervisor (ADR-0062 п. 6): stored status and due date; «просрочена» is computed. */
export const factTask = rpt.table(
  "fact_task",
  {
    taskId: uuid("task_id").primaryKey(),
    ...martColumns(),
    authorId: uuid("author_id").notNull(),
    assigneeId: uuid("assignee_id").notNull(),
    outletId: uuid("outlet_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    /** Day the task was set, in the project's time zone: the report date of a task (ADR-0063 п. 2). */
    createdDate: date("created_date").notNull(),
    dueDate: date("due_date").notNull(),
    status: taskStatus("status").notNull(),
    photoRequired: boolean("photo_required").notNull(),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneVisitId: uuid("done_visit_id"),
    doneVisitDate: date("done_visit_date"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [
    martProject("fact_task", t),
    index("fact_task_project_created_idx").on(t.projectId, t.createdDate),
    index("fact_task_project_due_idx").on(t.projectId, t.dueDate),
    index("fact_task_project_assignee_due_idx").on(t.projectId, t.assigneeId, t.dueDate),
  ],
);

/** Days of answers stream `last_prices` looks back over, today included (ADR-0068 п. 1). */
export const LAST_PRICE_DAYS = 90;

/**
 * The last price of a SKU in an outlet (ADR-0068): the latest answer to each per-SKU `money` question
 * of the last {@link LAST_PRICE_DAYS} days, from `fact_answer`. Written by the worker, synchronised
 * to devices as stream `last_prices` (`change_seq`); never deleted — `active = false` when no answer
 * is left in the window. The worker writes a row only when it changes, so `change_seq` moves only then.
 */
export const lastPrice = rpt.table(
  "last_price",
  {
    ...martColumns(),
    outletId: uuid("outlet_id").notNull(),
    productId: uuid("product_id").notNull(),
    questionKey: text("question_key").notNull(),
    value: numeric("value").notNull(),
    visitDate: date("visit_date").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
  },
  (t) => [
    primaryKey({
      name: "last_price_pk",
      columns: [t.projectId, t.outletId, t.productId, t.questionKey],
    }),
    martProject("last_price", t),
    index("last_price_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

// ---------------------------------------------------------------------------------------------
// Slice 7 (task 7.6, ADR-0069 п. 4–7): releases of the mobile app. A platform table shared by every
// client — no `tenant_id`; only `sfa_platform` reads and writes it (the `releases` module).

/**
 * ADR-0069 п. 7: `testing` — testers only; `released` — out to users, the highest such version is
 * the latest one (`X-Latest-App-Version`); `withdrawn` — pulled back, rows are never deleted.
 */
export const appReleaseStatus = pgEnum("app_release_status", ["testing", "released", "withdrawn"]);

/**
 * A version of the mobile app (ADR-0069 п. 7): the source of the admin section «App versions», of
 * the minimum version (`min_supported`, at most one row, only a released one — п. 4, 15) and of the
 * latest released version (п. 6). Written by Platform admin in the admin.
 */
export const appRelease = pgTable(
  "app_release",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** `MAJOR.MINOR.PATCH` without the build (ADR-0069 п. 1), as in the tag `mobile/vX.Y.Z`. */
    version: text("version").notNull(),
    /** `BUILD` of pubspec.yaml: one counter over every version and both platforms. */
    build: integer("build").notNull(),
    platforms: appPlatform("platforms").array().notNull(),
    status: appReleaseStatus("status").notNull().default("testing"),
    /** Day the version went out to users; required once it is `released`. */
    releasedAt: date("released_at"),
    /** Release notes for users, Markdown in English (from apps/mobile/CHANGELOG.md). */
    notes: text("notes").notNull().default(""),
    minSupported: boolean("min_supported").notNull().default(false),
    /** Store links; empty until the store publication (#272). */
    playStoreUrl: text("play_store_url"),
    appStoreUrl: text("app_store_url"),
    ...timestamps,
  },
  (t) => [
    unique("app_release_version_unique").on(t.version),
    unique("app_release_build_unique").on(t.build),
    uniqueIndex("app_release_min_supported_idx").on(t.minSupported).where(sql`${t.minSupported}`),
    check(
      "app_release_version_format",
      // SemVer without leading zeros: `01.2.0` and `1.2.0` would be two rows of one version.
      sql`${t.version} ~ '^(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})\\.(0|[1-9][0-9]{0,3})$'`,
    ),
    check("app_release_build_positive", sql`${t.build} > 0`),
    check("app_release_platforms", sql`cardinality(${t.platforms}) BETWEEN 1 AND 2`),
    check("app_release_released_at", sql`${t.status} <> 'released' OR ${t.releasedAt} IS NOT NULL`),
    check("app_release_min_released", sql`NOT ${t.minSupported} OR ${t.status} = 'released'`),
    check("app_release_notes_length", sql`length(${t.notes}) <= 20000`),
  ],
);

/** Months a row of {@link platformAccessLog} is kept (RFC-3 «GDPR», slice 7 В5). */
export const ACCESS_LOG_RETENTION_MONTHS = 24;

/**
 * Journal of Platform admin access to client data (task 7.3, ADR-0005, slice 7 В5, Г3): one row per
 * HTTP request of a Platform admin and client context (tenant, and project when the request has one)
 * the request read or wrote under. Written by the API as `sfa_app` in the same transaction as the
 * access — no row, no access; read and cleaned up only through `sfa_platform`. No request bodies.
 * No keys to `tenant` and `project`: the journal outlives the data it describes (deletion of a
 * project's data on request, RFC-3 «GDPR»).
 */
export const platformAccessLog = pgTable(
  "platform_access_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    /** Made by the API for each HTTP request: the client's `X-Request-Id` can repeat. */
    requestKey: uuid("request_key").notNull(),
    /** `X-Request-Id` of the response: finds the request in the logs. */
    requestId: text("request_id").notNull(),
    /** The Platform admin of the request; empty — the request of a connector (`api_key_id`). */
    userId: uuid("user_id").references(() => user.id),
    /**
     * The API key of a project the connector's request came with (task O.5, ADR-0133 п. 5). No key
     * to `project_api_key`: the journal outlives the data of the project, the key included.
     */
    apiKeyId: uuid("api_key_id"),
    /** `prefix` of that key, kept here for the same reason: the journal names it after deletion. */
    apiKeyPrefix: text("api_key_prefix"),
    tenantId: uuid("tenant_id").notNull(),
    /** Empty: the request worked at the level of the client (its projects, its users). */
    projectId: uuid("project_id"),
    method: text("method").notNull(),
    /** Route template, e.g. `/api/admin/v1/projects/:projectId/visits`: no ids, no query. */
    route: text("route").notNull(),
    /** HTTP status of the response, set once when it is sent; empty — not known (lost). */
    status: smallint("status"),
  },
  (t) => [
    unique("platform_access_log_request_unique")
      .on(t.requestKey, t.tenantId, t.projectId)
      .nullsNotDistinct(),
    index("platform_access_log_at_idx").on(t.at, t.id),
    index("platform_access_log_tenant_at_idx").on(t.tenantId, t.at),
    index("platform_access_log_user_at_idx").on(t.userId, t.at),
    check("platform_access_log_status", sql`${t.status} BETWEEN 100 AND 599`),
    // ADR-0133 п. 5: a row is of a Platform admin or of an API key, never both or neither.
    check("platform_access_log_actor", sql`(${t.userId} IS NULL) <> (${t.apiKeyId} IS NULL)`),
    check(
      "platform_access_log_api_key_prefix",
      sql`(${t.apiKeyId} IS NULL) = (${t.apiKeyPrefix} IS NULL)`,
    ),
  ],
);

// ---------------------------------------------------------------------------------------------
// Messenger (task M.2, ADR-0100 п. 3, ADR-0101): chats of a project, online only — not synchronised
// (no `change_seq`). Project-level like every table with client data; who may talk to whom is
// checked by the `chat` module (ADR-0100 п. 4), not by RLS.

/**
 * ADR-0100 п. 3: `direct` — two people; `group` — made by hand; `team` — a supervisor's team, its
 * members follow the org structure; `announcements` — one per project, only Project admin writes.
 */
export const chatKind = pgEnum("chat_kind", ["direct", "group", "team", "announcements"]);

/** What a message card opens (ADR-0100 п. 3): an outlet, a visit or a task of the project. */
export const chatEntityKind = pgEnum("chat_entity_kind", ["outlet", "visit", "task"]);

/** A photo (compressed on the device, a `_400` preview by the worker) or a PDF/Excel file. */
export const chatAttachmentKind = pgEnum("chat_attachment_kind", ["photo", "file"]);

/** ADR-0100 п. 3, 6: text of a message, attachments of a message, size of a file. */
export const CHAT_MESSAGE_MAX_LENGTH = 4000;
export const CHAT_MAX_ATTACHMENTS = 10;
export const CHAT_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;

/**
 * A chat of a project (ADR-0101 п. 1). Team chats and «Announcements» are made by the server, so
 * they have no author. `last_seq` hands out the numbers of its messages: the sender increments it
 * in the transaction of the message, so numbers have no gaps and follow the order of commits.
 */
export const chat = pgTable(
  "chat",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    kind: chatKind("kind").notNull(),
    /** Name of a group; other chats are named by the apps (the other person, the supervisor). */
    title: text("title"),
    /** Who made a direct chat or a group. */
    createdBy: uuid("created_by").references(() => user.id),
    /** The supervisor of a team chat: an account, so that removing the member is not blocked. */
    teamSupervisorId: uuid("team_supervisor_id").references(() => user.id),
    /** The two people of a direct chat, the smaller id first: one chat per pair. */
    directUserA: uuid("direct_user_a").references(() => user.id),
    directUserB: uuid("direct_user_b").references(() => user.id),
    /** Number of the last message; 0 — no messages yet. */
    lastSeq: bigint("last_seq", { mode: "number" }).notNull().default(0),
    /** Server time of the last message: the order of the chat list. */
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    /** A team chat of someone who no longer leads a team, a group closed by its author. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "chat_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    // Target of the keys of members, messages and attachments.
    unique("chat_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    uniqueIndex("chat_team_unique")
      .on(t.projectId, t.teamSupervisorId)
      .where(sql`${t.kind} = 'team'`),
    uniqueIndex("chat_announcements_unique")
      .on(t.projectId)
      .where(sql`${t.kind} = 'announcements'`),
    uniqueIndex("chat_direct_unique")
      .on(t.projectId, t.directUserA, t.directUserB)
      .where(sql`${t.kind} = 'direct'`),
    check(
      "chat_title",
      sql`(${t.kind} = 'group') = (${t.title} IS NOT NULL)
        AND (${t.title} IS NULL OR (btrim(${t.title}) <> '' AND length(${t.title}) <= 100))`,
    ),
    check(
      "chat_created_by",
      sql`(${t.kind} IN ('direct', 'group')) = (${t.createdBy} IS NOT NULL)`,
    ),
    check("chat_team_supervisor", sql`(${t.kind} = 'team') = (${t.teamSupervisorId} IS NOT NULL)`),
    check(
      "chat_direct_users",
      sql`(${t.kind} = 'direct') = (${t.directUserA} IS NOT NULL)
        AND (${t.directUserA} IS NULL) = (${t.directUserB} IS NULL)
        AND ${t.directUserA} < ${t.directUserB}`,
    ),
    check("chat_last_seq", sql`${t.lastSeq} >= 0`),
  ],
);

/**
 * A member of a chat (ADR-0100 п. 3): one row per chat and account, kept after leaving. Who rejoins
 * gets the same row back and sees the whole history (В1). Read marks are one number per member.
 */
export const chatMember = pgTable(
  "chat_member",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    chatId: uuid("chat_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    /** `seq` of the last message the member has read; 0 — none. */
    readSeq: bigint("read_seq", { mode: "number" }).notNull().default(0),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    /** Left the chat (moved to another team, deactivated, removed from a group); empty — in it. */
    leftAt: timestamp("left_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "chat_member_chat_fk",
      columns: [t.tenantId, t.projectId, t.chatId],
      foreignColumns: [chat.tenantId, chat.projectId, chat.id],
    }),
    unique("chat_member_chat_user_unique").on(t.chatId, t.userId),
    // The chat list of a person.
    index("chat_member_project_user_idx").on(t.projectId, t.userId),
    check("chat_member_read_seq", sql`${t.readSeq} >= 0`),
    check("chat_member_left_after_join", sql`${t.leftAt} IS NULL OR ${t.leftAt} >= ${t.joinedAt}`),
  ],
);

/**
 * A message (ADR-0100 п. 3). The id comes from the client: a repeated send is the same request.
 * `seq` is the number in the chat — the cursor of the history and of read marks. A message deleted
 * by its author or by retention keeps its row, loses its text and card (ADR-0100 п. 7).
 * `reply_to_id` points to a message of the same chat: key `chat_message_reply_fk` (tenant_id,
 * project_id, chat_id, reply_to_id) → chat_message is in the hand-written migration, because
 * `ON DELETE SET NULL (reply_to_id)` lets the erasure of a project delete messages in batches.
 */
export const chatMessage = pgTable(
  "chat_message",
  {
    id: uuid("id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    chatId: uuid("chat_id").notNull(),
    seq: bigint("seq", { mode: "number" }).notNull(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => user.id),
    /** Empty — a message of attachments or of a card only, or a deleted one. */
    text: text("text").notNull().default(""),
    replyToId: uuid("reply_to_id"),
    /** The card: an outlet, visit or task of the project, checked by the service. */
    entityKind: chatEntityKind("entity_kind"),
    entityId: uuid("entity_id"),
    /** Server time. */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /** Created + the project's retention of messages; moved by a change of the retention. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    foreignKey({
      name: "chat_message_chat_fk",
      columns: [t.tenantId, t.projectId, t.chatId],
      foreignColumns: [chat.tenantId, chat.projectId, chat.id],
    }),
    // History by number; also the target of replies and attachments of the same chat.
    unique("chat_message_chat_seq_unique").on(t.chatId, t.seq),
    unique("chat_message_tenant_project_chat_id_unique").on(
      t.tenantId,
      t.projectId,
      t.chatId,
      t.id,
    ),
    // Target side of the reply key: the erasure of a project sets replies null per deleted message.
    index("chat_message_reply_idx")
      .on(t.tenantId, t.projectId, t.chatId, t.replyToId)
      .where(sql`${t.replyToId} IS NOT NULL`),
    // Messages of a person: GDPR export and anonymization (ADR-0100 п. 10).
    index("chat_message_project_author_idx").on(t.projectId, t.authorId),
    index("chat_message_retention_idx")
      .on(t.projectId, t.expiresAt)
      .where(sql`${t.deletedAt} IS NULL`),
    check("chat_message_seq_positive", sql`${t.seq} > 0`),
    check("chat_message_text_length", sql`length(${t.text}) <= 4000`),
    check("chat_message_entity", sql`(${t.entityKind} IS NULL) = (${t.entityId} IS NULL)`),
    check(
      "chat_message_deleted_empty",
      sql`${t.deletedAt} IS NULL OR (${t.text} = '' AND ${t.entityKind} IS NULL)`,
    ),
    check("chat_message_reply_not_self", sql`${t.replyToId} <> ${t.id}`),
    check("chat_message_expires", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

/**
 * A photo or file of a message (ADR-0100 п. 6). The row is written when the upload link is issued,
 * before the message exists; sending the message sets `message_id` and the place in it (0–9, so at
 * most 10 per message). The object lives in B2 under `{project}/chat/`; the worker deletes it after
 * `expires_at` and sets `deleted_at` (ADR-0100 п. 7). An attachment never sent expires the same way.
 */
export const chatAttachment = pgTable(
  "chat_attachment",
  {
    id: uuid("id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    chatId: uuid("chat_id").notNull(),
    messageId: uuid("message_id"),
    position: smallint("position"),
    kind: chatAttachmentKind("kind").notNull(),
    storageKey: text("storage_key").notNull(),
    contentType: text("content_type").notNull(),
    /** Size declared for the upload link; the link accepts only this size. */
    sizeBytes: integer("size_bytes").notNull(),
    fileName: text("file_name").notNull(),
    /**
     * Who uploaded it (ADR-0106 п. 1): only they may attach it to a message. Empty only in rows
     * from before migration 0040 that were never sent.
     */
    createdBy: uuid("created_by").references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set by `complete`: the object is in the bucket. */
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }),
    /** The worker stored the 400 px thumbnail of a photo next to it (ADR-0106 п. 7). */
    thumbAt: timestamp("thumb_at", { withTimezone: true }),
    /** Created + the project's retention of media; the service keeps it within the message's term. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** The object is gone (retention, or the message was deleted); the row stays. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "chat_attachment_chat_fk",
      columns: [t.tenantId, t.projectId, t.chatId],
      foreignColumns: [chat.tenantId, chat.projectId, chat.id],
    }),
    foreignKey({
      name: "chat_attachment_message_fk",
      columns: [t.tenantId, t.projectId, t.chatId, t.messageId],
      foreignColumns: [
        chatMessage.tenantId,
        chatMessage.projectId,
        chatMessage.chatId,
        chatMessage.id,
      ],
    }),
    unique("chat_attachment_message_position_unique").on(t.messageId, t.position),
    // Attachments of a chat: the key to the chat on deletion, uploads not sent yet.
    index("chat_attachment_chat_idx").on(t.tenantId, t.projectId, t.chatId),
    // Attachments of a person: the GDPR commands (ADR-0091).
    index("chat_attachment_project_creator_idx").on(t.projectId, t.createdBy),
    unique("chat_attachment_storage_key_unique").on(t.storageKey),
    index("chat_attachment_retention_idx")
      .on(t.projectId, t.expiresAt)
      .where(sql`${t.deletedAt} IS NULL`),
    check(
      "chat_attachment_position",
      sql`(${t.messageId} IS NULL) = (${t.position} IS NULL) AND ${t.position} BETWEEN 0 AND 9`,
    ),
    check(
      "chat_attachment_storage_key",
      sql`starts_with(${t.storageKey}, ${t.projectId}::text || '/chat/')`,
    ),
    check("chat_attachment_size", sql`${t.sizeBytes} BETWEEN 1 AND 20971520`),
    check(
      "chat_attachment_file_name",
      sql`btrim(${t.fileName}) <> '' AND length(${t.fileName}) <= 255`,
    ),
    check("chat_attachment_expires", sql`${t.expiresAt} > ${t.createdAt}`),
    check(
      "chat_attachment_thumb",
      sql`${t.thumbAt} IS NULL OR (${t.kind} = 'photo' AND ${t.uploadedAt} IS NOT NULL)`,
    ),
  ],
);

// ---------------------------------------------------------------------------------------------
// Push notifications (#42, task P.2, ADR-0116 п. 4): the queue of push events. Project-level like
// `rpt_outbox`; the device tokens and settings live on `device`.

/** Kinds of push events (ADR-0116 п. 6); the payload of each is `contracts/push.schema.json`. */
export const pushKind = pgEnum("push_kind", [
  "task.assigned",
  "chat.message",
  "chat.announcement",
  "sync",
]);

/**
 * Queue of push events (ADR-0116 п. 4): the writer of the event adds a row in its transaction, the
 * worker takes it, queues one job per recipient and deletes it; rows older than an hour are dropped
 * unsent. Ids only — no text, no names: the worker reads them when it sends. `entity_id` — the task
 * or the chat message; `sync` has none. The author is not among the recipients.
 */
export const pushOutbox = pgTable(
  "push_outbox",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    kind: pushKind("kind").notNull(),
    entityId: uuid("entity_id"),
    recipients: uuid("recipients").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "push_outbox_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    index("push_outbox_created_idx").on(t.createdAt, t.id),
    index("push_outbox_project_idx").on(t.tenantId, t.projectId),
    check("push_outbox_entity", sql`(${t.kind} = 'sync') = (${t.entityId} IS NULL)`),
    check(
      "push_outbox_recipients",
      sql`cardinality(${t.recipients}) >= 1 AND array_position(${t.recipients}, NULL) IS NULL`,
    ),
  ],
);

// ---------------------------------------------------------------------------------------------
// Alerts (ADR-0092 п. 3, ADR-0123): when the alerts job of the worker last sent each crossed
// threshold of a project. Kept in the database, not in the worker process, so a restart (every
// deploy) does not send a crossed threshold again before its window ends.

/**
 * A crossed threshold of a project and when the alerts job last sent it to Sentry: one row per
 * project and threshold while it stays crossed; the row of a threshold that cleared is deleted, so
 * its next crossing is sent at once. Written by the worker as sfa_app with the project context.
 */
export const alertSent = pgTable(
  "alert_sent",
  {
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    /** Name of the threshold (`apps/worker/src/alerts/thresholds.ts`). */
    threshold: text("threshold").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ name: "alert_sent_pk", columns: [t.projectId, t.threshold] }),
    foreignKey({
      name: "alert_sent_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    check("alert_sent_threshold", sql`${t.threshold} ~ '^[a-z_]{1,64}$'`),
  ],
);

// ---------------------------------------------------------------------------------------------
// Lazy location log (ADR-0124 п. 3, 8): a point each time the app already asked for the location.
// Not synchronized: points go up only.

/** Where in the app a point was measured (ADR-0124 п. 2); an unknown value is skipped by the API. */
export const LOCATION_SOURCES = [
  "visit_start",
  "visit_finish",
  "photo",
  "task_photo",
  "day_map",
] as const;

/**
 * A point of the location log. The id is generated on the device (repeats are ignored). The user
 * is a key on the account, not the membership: points outlive the membership and are deleted by
 * their term or by `anonymize-user`. `visit_id` has no key: the start point may come before the visit.
 */
export const locationPoint = pgTable(
  "location_point",
  {
    id: uuid("id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    source: text("source").notNull(),
    lat: doublePrecision("lat").notNull(),
    lon: doublePrecision("lon").notNull(),
    /** Accuracy reported by the device, metres. */
    accuracyM: real("accuracy_m").notNull(),
    /** Device clock at the measurement, corrected by `clock_skew_ms` (ADR-0124 п. 7). */
    measuredAt: timestamp("measured_at", { withTimezone: true }).notNull(),
    /** Device clock minus server clock of the request that brought the point (RFC-1 «Время»). */
    clockSkewMs: bigint("clock_skew_ms", { mode: "number" }).notNull(),
    visitId: uuid("visit_id"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "location_point_project_fk",
      columns: [t.tenantId, t.projectId],
      foreignColumns: [project.tenantId, project.id],
    }),
    // «Карта дня»: points of one staff member for a day.
    index("location_point_user_idx").on(t.projectId, t.userId, t.measuredAt),
    // The retention job deletes by the term of the project.
    index("location_point_measured_idx").on(t.projectId, t.measuredAt),
    check(
      "location_point_source",
      sql`${t.source} IN ('visit_start', 'visit_finish', 'photo', 'task_photo', 'day_map')`,
    ),
    check(
      "location_point_coordinates_range",
      sql`${t.lat} BETWEEN -90 AND 90 AND ${t.lon} BETWEEN -180 AND 180`,
    ),
    check("location_point_accuracy", sql`${t.accuracyM} >= 0`),
  ],
);

// Field orders (RFC-7, ADR-0127, ADR-0128). Directories are synchronized (`change_seq`) and never
// deleted, only deactivated (`active = false`); entities carry `external_code`, the key of repeated
// imports and of the connector, links and values are keyed by what they connect (ADR-0128 п. 2).
// Money is a decimal with 4 fractional digits, rounded to the currency by the calculation (п. 3).

/** Money of orders: prices, sums and VAT (ADR-0128 п. 3). */
const money = (name: string) => numeric(name, { precision: 18, scale: 4 });
/** Weight, kg. */
const weight = (name: string) => numeric(name, { precision: 12, scale: 3 });
/** A discount, %: 0.5–99 in steps of 0.5 (spec §11.3); no discount is stored as empty. */
const discountRange = (discount: ExtraConfigColumn) =>
  sql`${discount} IS NULL OR (${discount} BETWEEN 0.5 AND 99 AND ${discount} * 2 = trunc(${discount} * 2))`;
const discount = (name: string) => numeric(name, { precision: 3, scale: 1 });
/** Longest order comment (spec §7 «limit set by the backend»). */
export const ORDER_COMMENT_MAX_LENGTH = 1000;

const projectKey = (
  name: string,
  t: { tenantId: ExtraConfigColumn; projectId: ExtraConfigColumn },
) =>
  foreignKey({
    name,
    columns: [t.tenantId, t.projectId],
    foreignColumns: [project.tenantId, project.id],
  });

/**
 * Node of the SKU group tree (spec §5.2), any depth. The parent key `product_group_parent_fk`
 * (tenant, project, parent) → this table is in the hand-written migration with
 * `ON DELETE SET NULL (parent_id)`, so that erasure of a project deletes the tree in batches;
 * the application never deletes groups. Cycles are refused by the import service.
 */
export const productGroup = pgTable(
  "product_group",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    parentId: uuid("parent_id"),
    /** Order among siblings; empty — after the numbered ones, by name. */
    sortIndex: integer("sort_index"),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    projectKey("product_group_project_fk", t),
    unique("product_group_project_external_code_unique").on(t.projectId, t.externalCode),
    unique("product_group_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("product_group_parent_idx")
      .on(t.tenantId, t.projectId, t.parentId)
      .where(sql`${t.parentId} IS NOT NULL`),
    index("product_group_project_change_seq_idx").on(t.projectId, t.changeSeq),
    check("product_group_parent_not_self", sql`${t.parentId} <> ${t.id}`),
  ],
);

/** SKU ↔ group (spec §5.2): a SKU may be in several groups. */
export const productGroupMember = pgTable(
  "product_group_member",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    groupId: uuid("group_id").notNull(),
    productId: uuid("product_id").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "product_group_member_group_fk",
      columns: [t.tenantId, t.projectId, t.groupId],
      foreignColumns: [productGroup.tenantId, productGroup.projectId, productGroup.id],
    }),
    foreignKey({
      name: "product_group_member_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    unique("product_group_member_group_product_unique").on(t.groupId, t.productId),
    index("product_group_member_product_idx").on(t.productId),
    index("product_group_member_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/** Price type of the spec, «Прайс-лист» in the admin (ADR-0127 п. 1). */
export const priceList = pgTable(
  "price_list",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    projectKey("price_list_project_fk", t),
    unique("price_list_project_external_code_unique").on(t.projectId, t.externalCode),
    unique("price_list_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("price_list_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/** Unit price of a SKU under a price list, VAT included (spec §2); at most one per pair. */
export const productPrice = pgTable(
  "product_price",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    priceListId: uuid("price_list_id").notNull(),
    productId: uuid("product_id").notNull(),
    price: money("price").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "product_price_price_list_fk",
      columns: [t.tenantId, t.projectId, t.priceListId],
      foreignColumns: [priceList.tenantId, priceList.projectId, priceList.id],
    }),
    foreignKey({
      name: "product_price_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    unique("product_price_price_list_product_unique").on(t.priceListId, t.productId),
    index("product_price_project_change_seq_idx").on(t.projectId, t.changeSeq),
    check("product_price_not_negative", sql`${t.price} >= 0`),
  ],
);

/** Warehouse goods ship from (spec §2). */
export const warehouse = pgTable(
  "warehouse",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    projectKey("warehouse_project_fk", t),
    unique("warehouse_project_external_code_unique").on(t.projectId, t.externalCode),
    unique("warehouse_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("warehouse_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/**
 * Whole quantity of a SKU at a warehouse (spec §2); at most one per pair. `updated_at` is the time
 * of the last import that changed it.
 */
export const stock = pgTable(
  "stock",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    productId: uuid("product_id").notNull(),
    quantity: integer("quantity").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "stock_warehouse_fk",
      columns: [t.tenantId, t.projectId, t.warehouseId],
      foreignColumns: [warehouse.tenantId, warehouse.projectId, warehouse.id],
    }),
    foreignKey({
      name: "stock_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    unique("stock_warehouse_product_unique").on(t.warehouseId, t.productId),
    index("stock_project_change_seq_idx").on(t.projectId, t.changeSeq),
    check("stock_quantity_not_negative", sql`${t.quantity} >= 0`),
  ],
);

/** Legal entity an outlet's contract is with (spec §2). */
export const counterparty = pgTable(
  "counterparty",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    projectKey("counterparty_project_fk", t),
    unique("counterparty_project_external_code_unique").on(t.projectId, t.externalCode),
    unique("counterparty_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("counterparty_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/**
 * Contract of an outlet with a counterparty (spec §2): one outlet, 0..N contracts (ADR-0128 п. 1).
 * Default price list required, default warehouse optional.
 */
export const contract = pgTable(
  "contract",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    outletId: uuid("outlet_id").notNull(),
    counterpartyId: uuid("counterparty_id").notNull(),
    priceListId: uuid("price_list_id").notNull(),
    warehouseId: uuid("warehouse_id"),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "contract_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    foreignKey({
      name: "contract_counterparty_fk",
      columns: [t.tenantId, t.projectId, t.counterpartyId],
      foreignColumns: [counterparty.tenantId, counterparty.projectId, counterparty.id],
    }),
    foreignKey({
      name: "contract_price_list_fk",
      columns: [t.tenantId, t.projectId, t.priceListId],
      foreignColumns: [priceList.tenantId, priceList.projectId, priceList.id],
    }),
    foreignKey({
      name: "contract_warehouse_fk",
      columns: [t.tenantId, t.projectId, t.warehouseId],
      foreignColumns: [warehouse.tenantId, warehouse.projectId, warehouse.id],
    }),
    unique("contract_project_external_code_unique").on(t.projectId, t.externalCode),
    unique("contract_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    // Target of the order's key: the contract of an order is a contract of its outlet.
    unique("contract_tenant_project_outlet_id_unique").on(
      t.tenantId,
      t.projectId,
      t.outletId,
      t.id,
    ),
    index("contract_outlet_idx").on(t.outletId),
    index("contract_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/**
 * Individual price of a contract (spec §2, §8): a SKU **or** a group → price list. It overrides
 * the price list, not the amount. One rule per contract × SKU and per contract × group.
 */
export const contractPriceRule = pgTable(
  "contract_price_rule",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    contractId: uuid("contract_id").notNull(),
    productId: uuid("product_id"),
    groupId: uuid("group_id"),
    priceListId: uuid("price_list_id").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "contract_price_rule_contract_fk",
      columns: [t.tenantId, t.projectId, t.contractId],
      foreignColumns: [contract.tenantId, contract.projectId, contract.id],
    }),
    foreignKey({
      name: "contract_price_rule_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    foreignKey({
      name: "contract_price_rule_group_fk",
      columns: [t.tenantId, t.projectId, t.groupId],
      foreignColumns: [productGroup.tenantId, productGroup.projectId, productGroup.id],
    }),
    foreignKey({
      name: "contract_price_rule_price_list_fk",
      columns: [t.tenantId, t.projectId, t.priceListId],
      foreignColumns: [priceList.tenantId, priceList.projectId, priceList.id],
    }),
    uniqueIndex("contract_price_rule_product_unique")
      .on(t.contractId, t.productId)
      .where(sql`${t.productId} IS NOT NULL`),
    uniqueIndex("contract_price_rule_group_unique")
      .on(t.contractId, t.groupId)
      .where(sql`${t.groupId} IS NOT NULL`),
    index("contract_price_rule_project_change_seq_idx").on(t.projectId, t.changeSeq),
    check(
      "contract_price_rule_product_or_group",
      sql`(${t.productId} IS NULL) <> (${t.groupId} IS NULL)`,
    ),
  ],
);

/** Promo action (spec §2): name and dates, both inclusive; available in the linked outlets. */
export const promo = pgTable(
  "promo",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    externalCode: text("external_code").notNull(),
    name: text("name").notNull(),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    projectKey("promo_project_fk", t),
    unique("promo_project_external_code_unique").on(t.projectId, t.externalCode),
    unique("promo_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    index("promo_project_change_seq_idx").on(t.projectId, t.changeSeq),
    check("promo_dates", sql`${t.endsOn} >= ${t.startsOn}`),
  ],
);

/** Promo ↔ outlet. */
export const promoOutlet = pgTable(
  "promo_outlet",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    promoId: uuid("promo_id").notNull(),
    outletId: uuid("outlet_id").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "promo_outlet_promo_fk",
      columns: [t.tenantId, t.projectId, t.promoId],
      foreignColumns: [promo.tenantId, promo.projectId, promo.id],
    }),
    foreignKey({
      name: "promo_outlet_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    unique("promo_outlet_promo_outlet_unique").on(t.promoId, t.outletId),
    index("promo_outlet_outlet_idx").on(t.outletId),
    index("promo_outlet_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/** Day off of an outlet: a calendar date, not a weekday (spec §7.4). */
export const outletClosedDay = pgTable(
  "outlet_closed_day",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    outletId: uuid("outlet_id").notNull(),
    day: date("day").notNull(),
    active: boolean("active").notNull().default(true),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "outlet_closed_day_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    unique("outlet_closed_day_outlet_day_unique").on(t.outletId, t.day),
    index("outlet_closed_day_project_change_seq_idx").on(t.projectId, t.changeSeq),
  ],
);

/** Delivery method (spec §2): the supplier delivers, or the customer collects. */
export const orderDeliveryMethod = pgEnum("order_delivery_method", ["shipment", "pickup"]);

/**
 * Status of an order (RFC-7 «Данные»): `accepted` by our server; statuses of the accounting system
 * come later as new values without a contract break (ADR-0127 п. 4).
 */
export const orderStatus = pgEnum("order_status", ["accepted"]);

/** Hand-over to the connector (RFC-7 «Коннекторы»); empty on the order — connector «Нет». */
export const orderTransferStatus = pgEnum("order_transfer_status", ["pending", "sent", "failed"]);

/**
 * Accepted order (RFC-7 «Приём заказа на сервере»). Table `sales_order`, not `order`: a reserved
 * word of SQL (ADR-0128 п. 1). The id is the UUID from the device; the number is the counter of the
 * project (`project.order_last_number`). Content never changes after acceptance; only the status,
 * the hand-over and the arrival of final lines do. Sums are computed by the server; the device
 * total is kept for reference. The staff member is a key on the account (orders outlive the
 * membership); `visit_id` has no key, the visit may come later (scenario O-7).
 */
export const salesOrder = pgTable(
  "sales_order",
  {
    id: uuid("id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    number: integer("number").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id),
    outletId: uuid("outlet_id").notNull(),
    visitId: uuid("visit_id"),
    contractId: uuid("contract_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    priceListId: uuid("price_list_id").notNull(),
    deliveryDate: date("delivery_date").notNull(),
    deliveryMethod: orderDeliveryMethod("delivery_method"),
    promoId: uuid("promo_id"),
    /** Yes/no «participates in promotion» (spec §12.1); false when a promo is chosen instead. */
    promoParticipation: boolean("promo_participation").notNull().default(false),
    discountPercent: discount("discount_percent"),
    comment: text("comment"),
    /** ISO 4217 code of the project's configuration at acceptance (RFC-2 `currency`). */
    currency: text("currency").notNull(),
    lineCount: integer("line_count").notNull(),
    totalQuantity: integer("total_quantity").notNull(),
    totalSum: money("total_sum").notNull(),
    totalVat: money("total_vat").notNull(),
    totalWeightKg: weight("total_weight_kg").notNull(),
    /** Total the staff member saw (spec §11.6: informational). */
    deviceTotalSum: money("device_total_sum"),
    /** «Цены изменились»: the server total differs from the device total (RFC-7). */
    pricesChanged: boolean("prices_changed").notNull().default(false),
    /** Hash of the body of `PUT /orders/{uuid}`: a repeat with another body is 409. */
    contentHash: text("content_hash").notNull(),
    createdOnDeviceAt: timestamp("created_on_device_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
    status: orderStatus("status").notNull().default("accepted"),
    transferStatus: orderTransferStatus("transfer_status"),
    transferAttempts: integer("transfer_attempts").notNull().default(0),
    transferError: text("transfer_error"),
    transferredAt: timestamp("transferred_at", { withTimezone: true }),
    /**
     * When the worker sends the order next (task O.8, ADR-0134 п. 3): the first attempt, a retry by
     * the schedule or «Повторить»; while an attempt runs — the end of its lease. Empty — nothing
     * scheduled (sent, given up, or connector «Нет»).
     */
    transferNextAt: timestamp("transfer_next_at", { withTimezone: true }),
    /** When the connector last returned the final lines; empty — none yet. */
    finalLinesAt: timestamp("final_lines_at", { withTimezone: true }),
    changeSeq: changeSeqColumn(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "sales_order_outlet_fk",
      columns: [t.tenantId, t.projectId, t.outletId],
      foreignColumns: [outlet.tenantId, outlet.projectId, outlet.id],
    }),
    // The contract belongs to the outlet of the order (RFC-7 «Приём заказа», ADR-0128 п. 7).
    foreignKey({
      name: "sales_order_contract_fk",
      columns: [t.tenantId, t.projectId, t.outletId, t.contractId],
      foreignColumns: [contract.tenantId, contract.projectId, contract.outletId, contract.id],
    }),
    foreignKey({
      name: "sales_order_warehouse_fk",
      columns: [t.tenantId, t.projectId, t.warehouseId],
      foreignColumns: [warehouse.tenantId, warehouse.projectId, warehouse.id],
    }),
    foreignKey({
      name: "sales_order_price_list_fk",
      columns: [t.tenantId, t.projectId, t.priceListId],
      foreignColumns: [priceList.tenantId, priceList.projectId, priceList.id],
    }),
    foreignKey({
      name: "sales_order_promo_fk",
      columns: [t.tenantId, t.projectId, t.promoId],
      foreignColumns: [promo.tenantId, promo.projectId, promo.id],
    }),
    unique("sales_order_project_number_unique").on(t.projectId, t.number),
    unique("sales_order_tenant_project_id_unique").on(t.tenantId, t.projectId, t.id),
    // Stream `orders`: orders of a staff member for 90 days; the admin list by date.
    index("sales_order_user_idx").on(t.projectId, t.userId, t.acceptedAt),
    index("sales_order_accepted_idx").on(t.projectId, t.acceptedAt),
    index("sales_order_outlet_idx").on(t.projectId, t.outletId),
    index("sales_order_visit_idx").on(t.projectId, t.visitId).where(sql`${t.visitId} IS NOT NULL`),
    index("sales_order_project_change_seq_idx").on(t.projectId, t.changeSeq),
    check("sales_order_number_positive", sql`${t.number} > 0`),
    check("sales_order_promo", sql`${t.promoId} IS NULL OR NOT ${t.promoParticipation}`),
    check("sales_order_discount", discountRange(t.discountPercent)),
    check(
      "sales_order_comment",
      sql`${t.comment} IS NULL OR (btrim(${t.comment}) <> '' AND length(${t.comment}) <= ${sql.raw(String(ORDER_COMMENT_MAX_LENGTH))})`,
    ),
    check("sales_order_currency", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      "sales_order_totals",
      sql`${t.lineCount} > 0 AND ${t.totalQuantity} > 0 AND ${t.totalSum} >= 0 AND ${t.totalVat} >= 0 AND ${t.totalWeightKg} >= 0`,
    ),
    check("sales_order_transfer_attempts", sql`${t.transferAttempts} >= 0`),
    check(
      "sales_order_transfer_error",
      sql`${t.transferError} IS NULL OR ${t.transferStatus} = 'failed'`,
    ),
    check(
      "sales_order_transferred",
      sql`${t.transferStatus} IS DISTINCT FROM 'sent' OR ${t.transferredAt} IS NOT NULL`,
    ),
    check(
      "sales_order_transfer_next",
      sql`${t.transferNextAt} IS NULL OR ${t.transferStatus} IN ('pending', 'failed')`,
    ),
    // Orders the worker has to send (`sales_order_transfer_due`, ADR-0134 п. 3).
    index("sales_order_transfer_due_idx")
      .on(t.transferNextAt)
      .where(sql`${t.transferNextAt} IS NOT NULL`),
  ],
);

/**
 * Line of an accepted order (spec §2 «pre-order items»): what the staff member sent and the prices
 * the server computed. At most one line per SKU; never changes.
 */
export const salesOrderLine = pgTable(
  "sales_order_line",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    orderId: uuid("order_id").notNull(),
    /** Place in the order as sent, from 0. */
    position: smallint("position").notNull(),
    productId: uuid("product_id").notNull(),
    quantity: integer("quantity").notNull(),
    priceListId: uuid("price_list_id").notNull(),
    discountPercent: discount("discount_percent"),
    /** Catalog price under the line's price list, VAT included (spec §11.1). */
    unitPrice: money("unit_price").notNull(),
    /** Unit price after both discounts, rounded to the currency (spec §11.2). */
    discountedUnitPrice: money("discounted_unit_price").notNull(),
    lineSum: money("line_sum").notNull(),
    vatRate: numeric("vat_rate", { precision: 5, scale: 2 }).notNull(),
    vat: money("vat").notNull(),
    weightKg: weight("weight_kg").notNull(),
  },
  (t) => [
    foreignKey({
      name: "sales_order_line_order_fk",
      columns: [t.tenantId, t.projectId, t.orderId],
      foreignColumns: [salesOrder.tenantId, salesOrder.projectId, salesOrder.id],
    }),
    foreignKey({
      name: "sales_order_line_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    foreignKey({
      name: "sales_order_line_price_list_fk",
      columns: [t.tenantId, t.projectId, t.priceListId],
      foreignColumns: [priceList.tenantId, priceList.projectId, priceList.id],
    }),
    unique("sales_order_line_order_product_unique").on(t.orderId, t.productId),
    unique("sales_order_line_order_position_unique").on(t.orderId, t.position),
    check("sales_order_line_position", sql`${t.position} >= 0`),
    check("sales_order_line_quantity", sql`${t.quantity} > 0`),
    check("sales_order_line_discount", discountRange(t.discountPercent)),
    check("sales_order_line_vat_rate", sql`${t.vatRate} >= 0 AND ${t.vatRate} < 100`),
    check(
      "sales_order_line_amounts",
      sql`${t.unitPrice} >= 0 AND ${t.discountedUnitPrice} >= 0 AND ${t.lineSum} >= 0 AND ${t.vat} >= 0 AND ${t.weightKg} >= 0`,
    ),
  ],
);

/**
 * «Итоговые позиции» (spec §2 «final items»): lines the accounting system confirmed, written by
 * the connector; a new answer replaces them all. Empty until a connector returns them.
 */
export const salesOrderFinalLine = pgTable(
  "sales_order_final_line",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    orderId: uuid("order_id").notNull(),
    position: smallint("position").notNull(),
    productId: uuid("product_id").notNull(),
    /** 0 — confirmed as not shipped. */
    quantity: integer("quantity").notNull(),
    discountPercent: discount("discount_percent"),
    /** Unit price, discounts already applied (spec B5). */
    unitPrice: money("unit_price").notNull(),
    lineSum: money("line_sum").notNull(),
    vat: money("vat").notNull(),
    weightKg: weight("weight_kg").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "sales_order_final_line_order_fk",
      columns: [t.tenantId, t.projectId, t.orderId],
      foreignColumns: [salesOrder.tenantId, salesOrder.projectId, salesOrder.id],
    }),
    foreignKey({
      name: "sales_order_final_line_product_fk",
      columns: [t.tenantId, t.projectId, t.productId],
      foreignColumns: [product.tenantId, product.projectId, product.id],
    }),
    unique("sales_order_final_line_order_position_unique").on(t.orderId, t.position),
    check("sales_order_final_line_position", sql`${t.position} >= 0`),
    check("sales_order_final_line_quantity", sql`${t.quantity} >= 0`),
    check("sales_order_final_line_discount", discountRange(t.discountPercent)),
    check(
      "sales_order_final_line_amounts",
      sql`${t.unitPrice} >= 0 AND ${t.lineSum} >= 0 AND ${t.vat} >= 0 AND ${t.weightKg} >= 0`,
    ),
  ],
);

// Marts of orders (task O.16, RFC-7 «Отчётность», ADR-0140): schema `rpt` like the marts of slice
// 5, written by the worker from `sales_order` and `sales_order_line` on `order_accepted`. Here, not
// with the other marts: they use the money and weight columns of the orders.

/**
 * Accepted order (ADR-0140 п. 2): the day of acceptance in the project's time zone (the date of the
 * admin list), the staff member, their supervisor when the worker wrote the row, the outlet and the
 * server's totals as `sales_order` keeps them. The outlet's chain and region come from `dim_outlet`.
 */
export const factOrder = rpt.table(
  "fact_order",
  {
    orderId: uuid("order_id").primaryKey(),
    ...martColumns(),
    orderDate: date("order_date").notNull(),
    number: integer("number").notNull(),
    userId: uuid("user_id").notNull(),
    supervisorId: uuid("supervisor_id"),
    outletId: uuid("outlet_id").notNull(),
    /** The visit the order was made in (RFC-7: `visit_id` is optional). */
    visitId: uuid("visit_id"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull(),
    currency: text("currency").notNull(),
    lineCount: integer("line_count").notNull(),
    totalQuantity: integer("total_quantity").notNull(),
    totalSum: money("total_sum").notNull(),
    totalVat: money("total_vat").notNull(),
    totalWeightKg: weight("total_weight_kg").notNull(),
    pricesChanged: boolean("prices_changed").notNull(),
  },
  (t) => [
    martProject("fact_order", t),
    index("fact_order_project_date_idx").on(t.projectId, t.orderDate),
    index("fact_order_project_user_date_idx").on(t.projectId, t.userId, t.orderDate),
    index("fact_order_project_outlet_date_idx").on(t.projectId, t.outletId, t.orderDate),
  ],
);

/**
 * Line of an accepted order (ADR-0140 п. 2) with the order's day, staff member, supervisor and
 * outlet, so that a line is filtered and scoped without its order. Brand and category come from
 * `dim_product`.
 */
export const factOrderLine = rpt.table(
  "fact_order_line",
  {
    orderId: uuid("order_id").notNull(),
    position: smallint("position").notNull(),
    ...martColumns(),
    orderDate: date("order_date").notNull(),
    number: integer("number").notNull(),
    userId: uuid("user_id").notNull(),
    supervisorId: uuid("supervisor_id"),
    outletId: uuid("outlet_id").notNull(),
    productId: uuid("product_id").notNull(),
    quantity: integer("quantity").notNull(),
    lineSum: money("line_sum").notNull(),
    vat: money("vat").notNull(),
    weightKg: weight("weight_kg").notNull(),
  },
  (t) => [
    primaryKey({ name: "fact_order_line_pk", columns: [t.orderId, t.position] }),
    martProject("fact_order_line", t),
    index("fact_order_line_project_date_idx").on(t.projectId, t.orderDate),
    index("fact_order_line_project_product_date_idx").on(t.projectId, t.productId, t.orderDate),
  ],
);

/**
 * API key of a project for a connector (task O.5, RFC-7 «Справочники: загрузка», ADR-0133 п. 1):
 * `sfa_` and 32 random bytes in base64url, shown once. Only its SHA-256 is kept (`key_hash`), and
 * the first characters of the secret for the admin (`prefix`). At most one live key per project
 * (`revoked_at` empty); issuing a new key revokes the old one in the same transaction. Not
 * synchronised, never deleted by the application.
 */
export const projectApiKey = pgTable(
  "project_api_key",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: uuid("tenant_id").notNull(),
    projectId: uuid("project_id").notNull(),
    keyHash: bytea("key_hash").notNull(),
    prefix: text("prefix").notNull(),
    /** Who issued it: Platform admin or the Project admin. */
    createdBy: uuid("created_by")
      .notNull()
      .references(() => user.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** Last request with the key, at most once a minute (ADR-0133 п. 6). */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    projectKey("project_api_key_project_fk", t),
    unique("project_api_key_hash_unique").on(t.keyHash),
    uniqueIndex("project_api_key_live_unique").on(t.projectId).where(sql`${t.revokedAt} IS NULL`),
    check("project_api_key_hash_length", sql`octet_length(${t.keyHash}) = 32`),
    check("project_api_key_prefix_length", sql`char_length(${t.prefix}) BETWEEN 4 AND 16`),
  ],
);

/** Connector of a project (RFC-7 «Коннекторы»): «Нет» or «Вебхук» (ADR-0134 п. 1). */
export const orderConnectorKind = pgEnum("order_connector_kind", ["none", "webhook"]);

/**
 * Connector of the orders of a project (task O.8, RFC-7 «Коннекторы», ADR-0134 п. 1): which one,
 * the address of the webhook and its signing secret. The secret is generated by the server, shown
 * once and kept encrypted (AES-256-GCM) with the key of the environment `CONNECTOR_SECRET_KEY`:
 * `secret_key_id` names the key, `secret_nonce` and `secret_ciphertext` (secret and tag) are the
 * box, `secret_prefix` is shown in the admin. No row — connector «Нет». Not synchronised.
 */
export const orderConnector = pgTable(
  "order_connector",
  {
    projectId: uuid("project_id").primaryKey(),
    tenantId: uuid("tenant_id").notNull(),
    kind: orderConnectorKind("kind").notNull().default("none"),
    webhookUrl: text("webhook_url"),
    secretKeyId: text("secret_key_id"),
    secretNonce: bytea("secret_nonce"),
    secretCiphertext: bytea("secret_ciphertext"),
    secretPrefix: text("secret_prefix"),
    secretCreatedAt: timestamp("secret_created_at", { withTimezone: true }),
    /** Who changed it last: Platform admin or the Project admin. */
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => user.id),
    ...timestamps,
  },
  (t) => [
    projectKey("order_connector_project_fk", t),
    check(
      "order_connector_secret",
      sql`(${t.secretKeyId} IS NULL) = (${t.secretNonce} IS NULL)
        AND (${t.secretKeyId} IS NULL) = (${t.secretCiphertext} IS NULL)
        AND (${t.secretKeyId} IS NULL) = (${t.secretPrefix} IS NULL)
        AND (${t.secretKeyId} IS NULL) = (${t.secretCreatedAt} IS NULL)`,
    ),
    check(
      "order_connector_secret_box",
      sql`${t.secretNonce} IS NULL OR (octet_length(${t.secretNonce}) = 12 AND octet_length(${t.secretCiphertext}) > 16)`,
    ),
    check(
      "order_connector_webhook_url",
      sql`${t.webhookUrl} IS NULL OR (${t.webhookUrl} ~ '^https?://' AND char_length(${t.webhookUrl}) <= 2000)`,
    ),
    check(
      "order_connector_webhook",
      sql`${t.kind} <> 'webhook' OR (${t.webhookUrl} IS NOT NULL AND ${t.secretKeyId} IS NOT NULL)`,
    ),
  ],
);
