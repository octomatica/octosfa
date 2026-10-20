// Project settings other modules need inside their own transaction (sfa_app with the project
// context): they never read the `project` table themselves.
import { and, cancelReason, eq, project, sql, type Transaction } from "@sfa/db";

/** Photo retention of the project in months (RFC-0 «Масштаб»); `undefined` — no such project. */
export async function photoRetentionMonths(
  tx: Transaction,
  projectId: string,
): Promise<number | undefined> {
  const [row] = await tx
    .select({ months: project.photoRetentionMonths })
    .from(project)
    .where(eq(project.id, projectId));
  return row?.months;
}

/**
 * Project settings for devices (ADR-0031 п. 8), sent in every pull and edited in the admin app.
 * New settings of the device (RFC-4: correction window, reminder time) become new fields here.
 */
export interface DeviceSettings {
  /** «Отметить остальные: есть на полке» (RFC-4 «Быстрые действия»). */
  markRestOnShelf: boolean;
}

/** Settings of the project for devices; `undefined` — no such project in the context. */
export async function deviceSettings(
  tx: Transaction,
  projectId: string,
): Promise<DeviceSettings | undefined> {
  const [row] = await tx
    .select({ markRestOnShelf: project.markRestOnShelf })
    .from(project)
    .where(eq(project.id, projectId));
  return row;
}

/**
 * Changes the given settings and returns all of them; `undefined` — no such project in the context.
 * An empty change writes nothing.
 */
export async function updateDeviceSettings(
  tx: Transaction,
  projectId: string,
  change: Partial<DeviceSettings>,
): Promise<DeviceSettings | undefined> {
  if (change.markRestOnShelf === undefined) return deviceSettings(tx, projectId);
  const [row] = await tx
    .update(project)
    .set({ markRestOnShelf: change.markRestOnShelf, updatedAt: sql`now()` })
    .where(eq(project.id, projectId))
    .returning({ markRestOnShelf: project.markRestOnShelf });
  return row;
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
