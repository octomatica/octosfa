// Project settings other modules need inside their own transaction (sfa_app with the project
// context): they never read the `project` table themselves.
import { and, asc, cancelReason, eq, project, sql, type Transaction } from "@sfa/db";
import { messages } from "../../i18n/index.ts";
import { chatRoster } from "../chat/index.ts";
import { listMembers } from "./members.ts";
import { lockOrg } from "./org.ts";

/**
 * Photo retention of the project in months (RFC-0 «Масштаб»); `undefined` — no such project.
 * `share` holds the row until commit: a term written from it is not overtaken by a concurrent
 * change of the term, which waits (ADR-0086 п. 5).
 */
export async function photoRetentionMonths(
  tx: Transaction,
  projectId: string,
  options: { share?: boolean } = {},
): Promise<number | undefined> {
  const query = tx
    .select({ months: project.photoRetentionMonths })
    .from(project)
    .where(eq(project.id, projectId));
  const [row] = options.share ? await query.for("share") : await query;
  return row?.months;
}

/**
 * Sets the photo retention (task 7.4, ADR-0086) and returns the one it replaces, read under the
 * row lock: two changes at once are applied one after the other. `undefined` — no such project.
 * `visits` moves the terms of the photos in the same transaction.
 */
export async function setPhotoRetentionMonths(
  tx: Transaction,
  projectId: string,
  months: number,
): Promise<number | undefined> {
  const [row] = await tx
    .select({ months: project.photoRetentionMonths })
    .from(project)
    .where(eq(project.id, projectId))
    .for("update");
  if (!row) return undefined;
  if (row.months !== months) {
    await tx
      .update(project)
      .set({ photoRetentionMonths: months, updatedAt: sql`now()` })
      .where(eq(project.id, projectId));
  }
  return row.months;
}

/** IANA time zone of the project (ADR-0003); `undefined` — no such project. */
export async function projectTimezone(
  tx: Transaction,
  projectId: string,
): Promise<string | undefined> {
  const [row] = await tx
    .select({ timezone: project.timezone })
    .from(project)
    .where(eq(project.id, projectId));
  return row?.timezone;
}

/**
 * Project settings for devices (ADR-0031 п. 8), sent in every pull and edited in the admin app.
 * New settings of the device (RFC-4: correction window, reminder time) become new fields here.
 */
export interface DeviceSettings {
  /** «Отметить остальные: есть на полке» (RFC-4 «Быстрые действия»). */
  markRestOnShelf: boolean;
  /**
   * Hours after the local midnight that ends the visit day while a visit can be corrected, 0–23
   * (RFC-4 «Завершение», ADR-0036 п. 7).
   */
  editWindowHours: number;
  /** Local time of the evening «not sent» reminder, `HH:MM` (ADR-0036 п. 7, Г9). */
  syncReminderTime: string;
  /** «Подсказка прошлой цены» (RFC-4 «Блок по SKU», ADR-0068): stream `last_prices` is filled. */
  priceHint: boolean;
  /**
   * «Мессенджер» (ADR-0100 п. 8): the apps show «Chats», the routes of `chat` answer; off by
   * default (В3).
   */
  messengerEnabled: boolean;
}

/** A change of the settings: a field left out (or `undefined`) keeps its value. */
export type DeviceSettingsChange = { [K in keyof DeviceSettings]?: DeviceSettings[K] | undefined };

const deviceColumns = {
  markRestOnShelf: project.markRestOnShelf,
  editWindowHours: project.editWindowHours,
  // `time` comes back as `HH:MM:SS`; settings are set to the minute.
  syncReminderTime: sql<string>`to_char(${project.syncReminderTime}, 'HH24:MI')`,
  priceHint: project.priceHint,
  messengerEnabled: project.messengerEnabled,
};

/** Settings of the project for devices; `undefined` — no such project in the context. */
export async function deviceSettings(
  tx: Transaction,
  projectId: string,
): Promise<DeviceSettings | undefined> {
  const [row] = await tx.select(deviceColumns).from(project).where(eq(project.id, projectId));
  return row;
}

/** A cancellation reason of the project (ADR-0036 п. 5). */
export interface CancelReasonEntry {
  key: string;
  name: string;
  /** false — not offered for new cancellations; still names visits cancelled with it. */
  active: boolean;
}

/**
 * «Заказы» of the project for one user's device (RFC-7 «Настройки проекта», ADR-0131 п. 2). The
 * switches apply at the moment of use (spec §4).
 */
export interface MobileOrderSettings {
  /**
   * The user creates orders here: the project's `orders_enabled` is on and the user is a field
   * worker with «Может создавать заказы» (ADR-0127 п. 3). false — the order streams are empty.
   */
  enabled: boolean;
  allowPriceListEdit: boolean;
  allowWarehouseEdit: boolean;
  discountEdit: boolean;
  deliveryTypeEnabled: boolean;
  promoEnabled: boolean;
  /** VAT rate of the project, %, decimal string; empty only while orders are off. */
  vatRate: string | null;
}

/**
 * What every mobile pull carries about the project (ADR-0031 п. 8, ADR-0041 п. 4): the device
 * settings, the cancellation reasons and the time zone that bounds the plan window.
 */
export interface MobileSettings extends DeviceSettings {
  /** IANA time zone of the project: its «yesterday» is the first day of stream `plans`. */
  timezone: string;
  /** «Журнал координат» (ADR-0124 п. 2, 9): the phone keeps the locations it measures. */
  locationLogEnabled: boolean;
  /** Every reason of the project, deactivated ones included, by name ignoring case. */
  cancelReasons: CancelReasonEntry[];
  /** Orders for this user (RFC-7, ADR-0131 п. 2). */
  orders: MobileOrderSettings;
}

/**
 * Settings of the project for the mobile pull of `userId`; `undefined` — no such project in the
 * context. Orders are on for the user only as a field worker with `can_order` (ADR-0131 п. 2).
 */
export async function mobileSettings(
  tx: Transaction,
  projectId: string,
  userId: string,
): Promise<MobileSettings | undefined> {
  const [found] = await tx
    .select({
      timezone: project.timezone,
      markRestOnShelf: project.markRestOnShelf,
      editWindowHours: project.editWindowHours,
      syncReminderTime: project.syncReminderTime,
      priceHint: project.priceHint,
      messengerEnabled: project.messengerEnabled,
      locationLogEnabled: project.locationLogEnabled,
      ordersEnabled: project.ordersEnabled,
      allowPriceListEdit: project.orderAllowPriceListEdit,
      allowWarehouseEdit: project.orderAllowWarehouseEdit,
      discountEdit: project.orderDiscountEdit,
      deliveryTypeEnabled: project.orderDeliveryTypeEnabled,
      promoEnabled: project.orderPromoEnabled,
      vatRate: project.orderVatRate,
      // The membership of the user, if any: a token without one never reaches the pull.
      // Spelled out with table names: drizzle leaves columns of a one-table select unqualified.
      orders: sql<boolean>`EXISTS (SELECT 1 FROM project_membership m
        WHERE m.project_id = ${projectId} AND m.user_id = ${userId}
          AND m.role = 'field_worker' AND m.can_order)`,
    })
    .from(project)
    .where(eq(project.id, projectId));
  if (!found) return undefined;
  const {
    ordersEnabled,
    allowPriceListEdit,
    allowWarehouseEdit,
    discountEdit,
    deliveryTypeEnabled,
    promoEnabled,
    vatRate,
    orders,
    ...row
  } = found;
  const orderSettings: MobileOrderSettings = {
    enabled: ordersEnabled && orders,
    allowPriceListEdit,
    allowWarehouseEdit,
    discountEdit,
    deliveryTypeEnabled,
    promoEnabled,
    vatRate,
  };
  const reasons = await tx
    .select({ key: cancelReason.key, name: cancelReason.name, active: cancelReason.active })
    .from(cancelReason)
    .where(eq(cancelReason.projectId, projectId))
    .orderBy(sql`lower(${cancelReason.name})`, asc(cancelReason.key));
  // Postgres `time` reads as `HH:MM:SS`; the setting has minute precision.
  return {
    ...row,
    syncReminderTime: row.syncReminderTime.slice(0, 5),
    cancelReasons: reasons,
    orders: orderSettings,
  };
}

/**
 * Changes the given settings and returns all of them; `undefined` — no such project in the context.
 * An empty change writes nothing. Turning the messenger on brings the team chats and
 * «Announcements» in line with every member (ADR-0102 п. 4): projects older than the messenger get
 * them then.
 */
export async function updateDeviceSettings(
  tx: Transaction,
  projectId: string,
  change: DeviceSettingsChange,
): Promise<DeviceSettings | undefined> {
  const { markRestOnShelf, editWindowHours, syncReminderTime, priceHint, messengerEnabled } =
    change;
  if (
    markRestOnShelf === undefined &&
    editWindowHours === undefined &&
    syncReminderTime === undefined &&
    priceHint === undefined &&
    messengerEnabled === undefined
  ) {
    return deviceSettings(tx, projectId);
  }
  const [row] = await tx
    .update(project)
    .set({
      markRestOnShelf,
      editWindowHours,
      syncReminderTime,
      priceHint,
      messengerEnabled,
      updatedAt: sql`now()`,
    })
    .where(eq(project.id, projectId))
    .returning(deviceColumns);
  if (row && messengerEnabled) await syncAllChats(tx, projectId);
  return row;
}

/** The messenger of the project (ADR-0100 п. 7, 8); `undefined` — no such project in the context. */
export interface MessengerSettings {
  enabled: boolean;
  /** Months messages are kept. */
  retentionMonths: number;
  /** Months photos and files are kept, never longer than the messages. */
  mediaRetentionMonths: number;
  /** Team chats are shown (task M.9, ADR-0111); off hides them, the messages stay. */
  teamChats: boolean;
  /** «Announcements» is shown, the same way. */
  announcements: boolean;
}

const messengerColumns = {
  enabled: project.messengerEnabled,
  retentionMonths: project.chatRetentionMonths,
  mediaRetentionMonths: project.chatMediaRetentionMonths,
  teamChats: project.chatTeamEnabled,
  announcements: project.chatAnnouncementsEnabled,
};

/**
 * `share` holds the row until commit: a term written from it (a message, an attachment) is not
 * overtaken by a concurrent change of the terms, which waits (as for photos, ADR-0086 п. 5).
 */
export async function messengerSettings(
  tx: Transaction,
  projectId: string,
  options: { share?: boolean } = {},
): Promise<MessengerSettings | undefined> {
  const query = tx.select(messengerColumns).from(project).where(eq(project.id, projectId));
  const [row] = options.share ? await query.for("share") : await query;
  return row;
}

/** A change of the messenger settings: a field left out (or `undefined`) keeps its value. */
export type MessengerSettingsChange = {
  [K in keyof MessengerSettings]?: MessengerSettings[K] | undefined;
};

/**
 * Changes the messenger settings (task M.6, ADR-0100 п. 7, 8) and returns them before and after,
 * read under the row lock: two changes at once are applied one after the other. `undefined` — no
 * such project in the context; `media_longer` — the files would be kept longer than the messages.
 * `chat` moves the terms of messages and files in the same transaction. Turning the messenger on
 * syncs the chats the server keeps, as `updateDeviceSettings` does.
 */
export async function updateMessengerSettings(
  tx: Transaction,
  projectId: string,
  change: MessengerSettingsChange,
): Promise<
  { previous: MessengerSettings; current: MessengerSettings } | "media_longer" | undefined
> {
  const [previous] = await tx
    .select(messengerColumns)
    .from(project)
    .where(eq(project.id, projectId))
    .for("update");
  if (!previous) return undefined;
  const current: MessengerSettings = {
    enabled: change.enabled ?? previous.enabled,
    retentionMonths: change.retentionMonths ?? previous.retentionMonths,
    mediaRetentionMonths: change.mediaRetentionMonths ?? previous.mediaRetentionMonths,
    teamChats: change.teamChats ?? previous.teamChats,
    announcements: change.announcements ?? previous.announcements,
  };
  if (current.mediaRetentionMonths > current.retentionMonths) return "media_longer";
  const keys = Object.keys(current) as (keyof MessengerSettings)[];
  if (keys.some((k) => current[k] !== previous[k])) {
    await tx
      .update(project)
      .set({
        messengerEnabled: current.enabled,
        chatRetentionMonths: current.retentionMonths,
        chatMediaRetentionMonths: current.mediaRetentionMonths,
        chatTeamEnabled: current.teamChats,
        chatAnnouncementsEnabled: current.announcements,
        updatedAt: sql`now()`,
      })
      .where(eq(project.id, projectId));
  }
  if (current.enabled && !previous.enabled) await syncAllChats(tx, projectId);
  return { previous, current };
}

/** Brings the team chats and «Announcements» in line with every member (ADR-0102 п. 4). */
async function syncAllChats(tx: Transaction, projectId: string): Promise<void> {
  // A write of a membership meanwhile would sync against an older list (ADR-0051 п. 5 lock).
  await lockOrg(tx, projectId);
  const members = await listMembers(tx, projectId);
  await chatRoster.sync(tx, projectId, members, { complete: true });
}

/** The location log of the project (ADR-0124 п. 9); `undefined` — no such project in the context. */
export interface LocationLogSettings {
  /** «Журнал координат»: phones keep points and the API stores them; off by default (В1). */
  enabled: boolean;
  /** Days a point is kept after its measurement, 7–365 (В2). */
  retentionDays: number;
}

/** A change of the location log settings: a field left out (or `undefined`) keeps its value. */
export type LocationLogSettingsChange = {
  [K in keyof LocationLogSettings]?: LocationLogSettings[K] | undefined;
};

const locationLogColumns = {
  enabled: project.locationLogEnabled,
  retentionDays: project.locationRetentionDays,
};

/**
 * `share` holds the row until commit: points written from it are not stored after a concurrent
 * switch-off commits, which waits (ADR-0124 п. 6, В6).
 */
export async function locationLogSettings(
  tx: Transaction,
  projectId: string,
  options: { share?: boolean } = {},
): Promise<LocationLogSettings | undefined> {
  const query = tx.select(locationLogColumns).from(project).where(eq(project.id, projectId));
  const [row] = options.share ? await query.for("share") : await query;
  return row;
}

/**
 * Changes the location log settings (task L.3) and returns all of them; `undefined` — no such
 * project in the context. An empty change writes nothing. A shorter term needs nothing here: the
 * retention job of the worker deletes by the term it reads (ADR-0124 п. 10).
 */
export async function updateLocationLogSettings(
  tx: Transaction,
  projectId: string,
  change: LocationLogSettingsChange,
): Promise<LocationLogSettings | undefined> {
  if (change.enabled === undefined && change.retentionDays === undefined) {
    return locationLogSettings(tx, projectId);
  }
  const [row] = await tx
    .update(project)
    .set({
      locationLogEnabled: change.enabled,
      locationRetentionDays: change.retentionDays,
      updatedAt: sql`now()`,
    })
    .where(eq(project.id, projectId))
    .returning(locationLogColumns);
  return row;
}

/**
 * Keys chosen for the parameters of standard reports (ADR-0066 п. 2): parameter → question or SKU
 * attribute key; `null` — cleared by the Project admin. `undefined` — no such project in the context.
 * Locks the project row until the end of the transaction: the caller writes them back changed, and
 * two such transactions at once would lose one change.
 */
export async function reportParams(
  tx: Transaction,
  projectId: string,
): Promise<Record<string, string | null> | undefined> {
  const [row] = await tx
    .select({ params: project.reportParams })
    .from(project)
    .where(eq(project.id, projectId))
    .for("update");
  return row && (row.params as Record<string, string | null>);
}

/** Replaces the keys of the parameters of standard reports (the caller merges a change). */
export async function setReportParams(
  tx: Transaction,
  projectId: string,
  params: Record<string, string | null>,
): Promise<void> {
  await tx
    .update(project)
    .set({ reportParams: params, updatedAt: sql`now()` })
    .where(eq(project.id, projectId));
}

/** Shown to the observer instead of a staff member's name when names are hidden (ADR-0074 п. 4). */
export const hiddenStaffName = () => messages().reports.staffMember;

/**
 * «Hide staff names from the client» (ADR-0074 п. 5): the observer sees no staff fields in reports
 * and «Staff member» instead of a name. `undefined` — no such project in the context.
 */
export async function hideStaffNames(
  tx: Transaction,
  projectId: string,
): Promise<boolean | undefined> {
  const [row] = await tx
    .select({ hide: project.hideStaffNames })
    .from(project)
    .where(eq(project.id, projectId));
  return row?.hide;
}

export async function setHideStaffNames(
  tx: Transaction,
  projectId: string,
  hide: boolean,
): Promise<void> {
  await tx
    .update(project)
    .set({ hideStaffNames: hide, updatedAt: sql`now()` })
    .where(eq(project.id, projectId));
}

/**
 * Hours after the local midnight that follows the day of a visit while it can still be corrected
 * (RFC-4 «Завершение», ADR-0036 п. 7); `undefined` — no such project in the context.
 */
export async function editWindowHours(
  tx: Transaction,
  projectId: string,
): Promise<number | undefined> {
  const [row] = await tx
    .select({ hours: project.editWindowHours })
    .from(project)
    .where(eq(project.id, projectId));
  return row?.hours;
}

/**
 * Whether the project has the cancellation reason `key`, deactivated ones included: a visit may have
 * been cancelled offline before the reason was deactivated (ADR-0036 п. 5).
 */
export async function hasCancelReason(
  tx: Transaction,
  projectId: string,
  key: string,
): Promise<boolean> {
  const rows = await tx
    .select({ id: cancelReason.id })
    .from(cancelReason)
    .where(and(eq(cancelReason.projectId, projectId), eq(cancelReason.key, key)));
  return rows.length > 0;
}

/**
 * «Заказы» of the project settings in the admin (task O.9, RFC-7 «Настройки проекта», ADR-0135):
 * the switch, the five switches of the spec and the VAT rate; `undefined` — no such project in the
 * context.
 */
export interface OrderSettings {
  enabled: boolean;
  allowPriceListEdit: boolean;
  allowWarehouseEdit: boolean;
  discountEdit: boolean;
  deliveryTypeEnabled: boolean;
  promoEnabled: boolean;
  /** VAT rate, %, decimal string as stored (`22.00`); empty — none yet. */
  vatRate: string | null;
}

/** A change of the order settings: a field left out (or `undefined`) keeps its value. */
export type OrderSettingsChange = {
  [K in keyof OrderSettings]?: OrderSettings[K] | undefined;
};

const orderColumns = {
  enabled: project.ordersEnabled,
  allowPriceListEdit: project.orderAllowPriceListEdit,
  allowWarehouseEdit: project.orderAllowWarehouseEdit,
  discountEdit: project.orderDiscountEdit,
  deliveryTypeEnabled: project.orderDeliveryTypeEnabled,
  promoEnabled: project.orderPromoEnabled,
  vatRate: project.orderVatRate,
};

export async function orderSettings(
  tx: Transaction,
  projectId: string,
): Promise<OrderSettings | undefined> {
  const [row] = await tx.select(orderColumns).from(project).where(eq(project.id, projectId));
  return row;
}

/**
 * Changes the order settings and returns all of them, read under the row lock; `undefined` — no
 * such project in the context; `vat_rate_required` — orders would be on without a VAT rate (the
 * `project_orders_vat_rate` check, scenario O-1). An unchanged value writes nothing. Phones learn
 * the change from their next pull (`settings.orders`, ADR-0131 п. 2).
 */
export async function updateOrderSettings(
  tx: Transaction,
  projectId: string,
  change: OrderSettingsChange,
): Promise<OrderSettings | "vat_rate_required" | undefined> {
  const [previous] = await tx
    .select(orderColumns)
    .from(project)
    .where(eq(project.id, projectId))
    .for("update");
  if (!previous) return undefined;
  const current: OrderSettings = {
    enabled: change.enabled ?? previous.enabled,
    allowPriceListEdit: change.allowPriceListEdit ?? previous.allowPriceListEdit,
    allowWarehouseEdit: change.allowWarehouseEdit ?? previous.allowWarehouseEdit,
    discountEdit: change.discountEdit ?? previous.discountEdit,
    deliveryTypeEnabled: change.deliveryTypeEnabled ?? previous.deliveryTypeEnabled,
    promoEnabled: change.promoEnabled ?? previous.promoEnabled,
    vatRate: change.vatRate === undefined ? previous.vatRate : change.vatRate,
  };
  if (current.enabled && current.vatRate === null) return "vat_rate_required";
  const same = (Object.keys(current) as (keyof OrderSettings)[]).every((k) =>
    k === "vatRate" ? sameRate(current.vatRate, previous.vatRate) : current[k] === previous[k],
  );
  if (same) return previous;
  const [row] = await tx
    .update(project)
    .set({
      ordersEnabled: current.enabled,
      orderAllowPriceListEdit: current.allowPriceListEdit,
      orderAllowWarehouseEdit: current.allowWarehouseEdit,
      orderDiscountEdit: current.discountEdit,
      orderDeliveryTypeEnabled: current.deliveryTypeEnabled,
      orderPromoEnabled: current.promoEnabled,
      orderVatRate: current.vatRate,
      updatedAt: sql`now()`,
    })
    .where(eq(project.id, projectId))
    .returning(orderColumns);
  return row;
}

/** `22`, `22.0` and `22.00` are one rate. */
const sameRate = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : Number(a) === Number(b);

/**
 * «Заказы» of the project for accepting an order of `userId` (`orders`, task O.7, RFC-7 «Приём
 * заказа на сервере»): the same right as `settings.orders.enabled` of the pull (ADR-0131 п. 2),
 * the switches, the VAT rate and the time zone; `undefined` — no such project in the context.
 */
export interface OrderAcceptSettings {
  /** `orders_enabled` of the project and the user a field worker with `can_order` (ADR-0127 п. 3). */
  canOrder: boolean;
  allowPriceListEdit: boolean;
  allowWarehouseEdit: boolean;
  discountEdit: boolean;
  deliveryTypeEnabled: boolean;
  promoEnabled: boolean;
  /** VAT rate of the project, %, decimal string; never empty while orders are on. */
  vatRate: string | null;
  timezone: string;
}

export async function orderAcceptSettings(
  tx: Transaction,
  projectId: string,
  userId: string,
): Promise<OrderAcceptSettings | undefined> {
  const [row] = await tx
    .select({
      ordersEnabled: project.ordersEnabled,
      allowPriceListEdit: project.orderAllowPriceListEdit,
      allowWarehouseEdit: project.orderAllowWarehouseEdit,
      discountEdit: project.orderDiscountEdit,
      deliveryTypeEnabled: project.orderDeliveryTypeEnabled,
      promoEnabled: project.orderPromoEnabled,
      vatRate: project.orderVatRate,
      timezone: project.timezone,
      // Spelled out with table names: drizzle leaves columns of a one-table select unqualified.
      member: sql<boolean>`EXISTS (SELECT 1 FROM project_membership m
        WHERE m.project_id = ${projectId} AND m.user_id = ${userId}
          AND m.role = 'field_worker' AND m.can_order)`,
    })
    .from(project)
    .where(eq(project.id, projectId));
  if (!row) return undefined;
  const { ordersEnabled, member, ...settings } = row;
  return { ...settings, canOrder: ordersEnabled && member };
}

/**
 * The next order number of the project (ADR-0128 п. 4): `order_last_number` + 1, written in the
 * caller's transaction. The project row stays locked until it ends, so numbers go without gaps or
 * repeats; a rolled back transaction gives its number back. Throws if the project is not visible.
 */
export async function nextOrderNumber(tx: Transaction, projectId: string): Promise<number> {
  const [row] = await tx
    .update(project)
    .set({ orderLastNumber: sql`${project.orderLastNumber} + 1` })
    .where(eq(project.id, projectId))
    .returning({ number: project.orderLastNumber });
  if (!row) throw new Error(`project ${projectId} not visible in its context`);
  return row.number;
}
