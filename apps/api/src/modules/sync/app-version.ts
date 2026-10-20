// Minimum app version of the mobile API (task 3.8, RFC-1 «Минимальная версия приложения», RFC-2
// «Совместимость приложения», ADR-0044). Every mobile response tells the minimum in a header; pull
// and config refuse an older app with 426, the outbox (visits, photos) and sign-in never do.
import type { FastifyReply } from "fastify";
import { z } from "zod";

/** Response header of every mobile response: the oldest app version served pull and config. */
export const MIN_APP_VERSION_HEADER = "x-min-app-version";
/** Request header: the version of the app, as in the device registration (`1.4.0+12`). */
export const APP_VERSION_HEADER = "x-app-version";
/** Request header: the highest visit-config `schema_version` the app understands. */
export const SCHEMA_VERSION_HEADER = "x-config-schema-version";

/** `MIN_APP_VERSION` unset: every version is served. */
export const NO_MINIMUM_APP_VERSION = "0.0.0";

/** Longest app version kept, as `app_version` of the device registration. */
const APP_VERSION_MAX = 50;

/**
 * `major.minor.patch`, an optional pre-release or other suffix after `-` (ignored) and an optional
 * build number after `+` (compared last; missing — 0), the shape of `version` in pubspec.yaml.
 */
const VERSION = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-[0-9A-Za-z.-]+)?(?:\+(\d{1,9}))?$/;

type Parsed = [number, number, number, number];

export function parseAppVersion(value: string): Parsed | undefined {
  const m = VERSION.exec(value.trim());
  if (!m) return undefined;
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] ?? 0)];
}

export const isAppVersion = (value: string): boolean => parseAppVersion(value) !== undefined;

/**
 * Whether an app of `version` is older than `minimum` (a valid version). No header or a version
 * that does not parse counts as the oldest: every build since task 3.8 sends a valid one, so only
 * builds that predate the minimum go without it.
 */
export function isOutdated(version: string | undefined, minimum: string): boolean {
  const min = parseAppVersion(minimum);
  if (!min) throw new Error(`invalid minimum app version: ${minimum}`);
  const v = (version !== undefined && parseAppVersion(version)) || [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    if (v[i] !== min[i]) return (v[i] as number) < (min[i] as number);
  }
  return false;
}

/** What the app reported about itself, kept on its device (ADR-0044 п. 5). */
export interface ClientVersion {
  appVersion: string;
  /** `null` — the header is missing or not a number. */
  maxSchemaVersion: number | null;
}

/** The version headers of a request worth keeping; `undefined` — no usable `X-App-Version`. */
export function clientVersion(
  appVersion: string | undefined,
  schemaVersion: string | undefined,
): ClientVersion | undefined {
  const app = appVersion?.trim();
  if (!app || app.length > APP_VERSION_MAX) return undefined;
  const schema = schemaVersion === undefined ? Number.NaN : Number(schemaVersion.trim());
  return {
    appVersion: app,
    maxSchemaVersion: Number.isInteger(schema) && schema >= 1 && schema <= 10_000 ? schema : null,
  };
}

/**
 * Optional version headers of pull and config. Any string passes: a wrong value never fails the
 * request by itself (as `X-Device-Time` there, ADR-0019 п. 11).
 */
export const appVersionHeaders = {
  [APP_VERSION_HEADER]: z.string().optional().meta({
    description:
      "Version of the app, as `app_version` of the device registration (`1.4.0+12`). Missing or not a version — older than any minimum (ADR-0044)",
  }),
  [SCHEMA_VERSION_HEADER]: z.string().optional().meta({
    description:
      "Highest visit-config `schema_version` the app understands; kept on the device for the publication warning (ADR-0044)",
  }),
};

export const AppUpdateRequired = z
  .object({
    statusCode: z.literal(426),
    error: z.string(),
    message: z.string(),
    code: z.literal("app_update_required"),
    /** The oldest version served, as the `X-Min-App-Version` header. */
    min_app_version: z.string(),
  })
  .meta({
    id: "AppUpdateRequired",
    description:
      "The app is older than the minimum version (ADR-0044): keep sending the outbox, start no new visits, ask to update the app between visits (RFC-4)",
  });

export function sendUpdateRequired(reply: FastifyReply, minimum: string) {
  return reply.code(426).send({
    statusCode: 426,
    error: "Upgrade Required",
    message: "Update the app: this version is older than the minimum",
    code: "app_update_required",
    min_app_version: minimum,
  });
}
