// The Access log page of Platform admin (task 7.3, slice 7 В5): its filters as API query
// parameters and the texts of a row. Types — from the generated client.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";

export type AccessLogEntry = components["schemas"]["AccessLogEntry"];

export interface AccessLogFilters {
  /** Platform admin; empty — all of them. */
  userId: string;
  /** Client; empty — all clients. */
  tenantId: string;
  /** First day, `YYYY-MM-DD` in the browser's time zone; empty — from the start. */
  from: string;
  /** Last day, inclusive, `YYYY-MM-DD` in the browser's time zone; empty — up to now. */
  to: string;
}

export const NO_FILTERS: AccessLogFilters = { userId: "", tenantId: "", from: "", to: "" };

export interface AccessLogQuery {
  user_id?: string;
  tenant_id?: string;
  from?: string;
  to?: string;
}

/** Midnight starting a local day, as an instant; `days` moves it. */
function localMidnight(day: string, days = 0): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d + days).toISOString();
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Query parameters of the list and the CSV: days become instants, `to` is exclusive. */
export function accessLogQuery(f: AccessLogFilters): AccessLogQuery {
  return {
    ...(f.userId ? { user_id: f.userId } : {}),
    ...(f.tenantId ? { tenant_id: f.tenantId } : {}),
    ...(DAY.test(f.from) ? { from: localMidnight(f.from) } : {}),
    ...(DAY.test(f.to) ? { to: localMidnight(f.to, 1) } : {}),
  };
}

/** A period that ends before it starts finds nothing: the screen says so instead of asking. */
export const periodIsValid = (f: AccessLogFilters) => !f.from || !f.to || f.from <= f.to;

/** «GET /api/admin/v1/projects/:projectId/visits» without the admin API prefix. */
export function operationText(e: Pick<AccessLogEntry, "method" | "route">): string {
  return `${e.method} ${e.route.replace(/^\/api\/admin\/v1/, "")}`;
}

/**
 * Who accessed: the Platform admin, or the API key of a project for a connector's request
 * (ADR-0133 п. 5).
 */
export const actorText = (e: AccessLogEntry) =>
  e.user ? (e.user.name ?? e.user.id) : t().accessLog.apiKey(e.api_key?.prefix ?? "");

/** Name of what was accessed; a client or project whose data is deleted shows its id. */
export const tenantText = (e: AccessLogEntry) =>
  e.tenant.name ?? t().accessLog.deletedClient(e.tenant.id);
export const projectText = (e: AccessLogEntry) =>
  e.project
    ? (e.project.name ?? t().accessLog.deletedProject(e.project.id))
    : t().accessLog.clientLevel;

/** Name of the CSV file: the client and the period, when chosen. */
export function csvFileName(f: AccessLogFilters, tenantName?: string): string {
  const parts = ["access-log"];
  if (tenantName) parts.push(tenantName.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, ""));
  if (f.from || f.to) parts.push(`${f.from || "start"}_${f.to || "now"}`);
  return `${parts.filter(Boolean).join("_")}.csv`;
}
