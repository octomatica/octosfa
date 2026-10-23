// Releases of the mobile app in the admin (task 7.7, ADR-0069 п. 12–15, ADR-0081): labels, the
// form of Platform admin and its checks, a refused request next to its field. Limits mirror
// `CreateAppReleaseRequestInput` in admin.yaml (app-versions.test.ts compares them); the API stays
// the authority.
import type { components } from "@sfa/api-client";
import { intlLocale } from "@/i18n/format";
import { ApiError, cannotReach } from "./errors";

export type AppReleaseList = components["schemas"]["AppReleaseList"];
export type AppRelease = components["schemas"]["AppReleaseListItem"];
export type ReleasePlatform = AppRelease["platforms"][number];
export type ReleaseStatus = AppRelease["status"];
export type BelowMinimum = AppReleaseList["devices"]["below_minimum"][number];

/** `MAJOR.MINOR.PATCH` without leading zeros, as the API checks (ADR-0081 п. 6). */
export const VERSION_PATTERN = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
export const BUILD_MAX = 2_147_483_647;
export const NOTES_MAX_LENGTH = 20_000;

export const PLATFORMS: readonly ReleasePlatform[] = ["android", "ios"];
export const PLATFORM_LABELS: Record<ReleasePlatform, string> = {
  android: "Android",
  ios: "iOS",
};

export const STATUSES: readonly ReleaseStatus[] = ["testing", "released", "withdrawn"];
export const STATUS_LABELS: Record<ReleaseStatus, string> = {
  testing: "Testing",
  released: "Released",
  withdrawn: "Withdrawn",
};

export const platformsText = (platforms: readonly ReleasePlatform[]) =>
  PLATFORMS.filter((p) => platforms.includes(p))
    .map((p) => PLATFORM_LABELS[p])
    .join(", ");

/** «17 Oct 2026» of a date `YYYY-MM-DD`; the day as written, no time zone. */
export function releaseDateText(date: string | null): string {
  if (!date) return "—";
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(intlLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)));
}

/**
 * The first line of the notes as plain text, for the folded row (ADR-0069 п. 14): heading and list
 * marks, emphasis and link targets dropped. `""` — no notes.
 */
export function firstLine(notes: string): string {
  const line = notes.split("\n").find((l) => l.trim() !== "") ?? "";
  return line
    .trim()
    .replace(/^(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_|`)(.+?)\1/g, "$2");
}

/** The notes have more than their first line. */
export const hasMoreNotes = (notes: string) => notes.trim().includes("\n");

/** «1 device needs an update», «3 devices need an update». */
export const needUpdateText = (devices: number) =>
  devices === 1 ? "1 device needs an update" : `${devices} devices need an update`;

/** «1 device», «3 devices». */
export const devicesText = (devices: number) => (devices === 1 ? "1 device" : `${devices} devices`);

export interface ReleaseFormValues {
  version: string;
  /** As typed; checked to be a whole number. */
  build: string;
  platforms: ReleasePlatform[];
  status: ReleaseStatus;
  /** `YYYY-MM-DD`; empty — none. */
  releasedAt: string;
  notes: string;
  minSupported: boolean;
}

export type ReleaseFormErrors = Partial<
  Record<
    "version" | "build" | "platforms" | "releasedAt" | "notes" | "minSupported" | "form",
    string
  >
>;

/** Today in the browser as `YYYY-MM-DD`: the default date of a new release. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function formValues(release?: AppRelease, now = new Date()): ReleaseFormValues {
  return {
    version: release?.version ?? "",
    build: release ? String(release.build) : "",
    platforms: release ? [...release.platforms] : [...PLATFORMS],
    status: release?.status ?? "testing",
    releasedAt: release ? (release.released_at ?? "") : today(now),
    notes: release?.notes ?? "",
    minSupported: release?.min_supported ?? false,
  };
}

/**
 * What is wrong with the form of a new release or of `release`; empty — nothing. The same rules
 * the API checks first.
 */
export function validateReleaseForm(
  values: ReleaseFormValues,
  release?: AppRelease,
): ReleaseFormErrors {
  const errors: ReleaseFormErrors = {};
  const version = values.version.trim();
  if (version === "") errors.version = "Version is required";
  else if (!VERSION_PATTERN.test(version))
    errors.version = "A version is MAJOR.MINOR.PATCH, e.g. 1.2.0";
  const build = values.build.trim();
  if (build === "") errors.build = "Build is required";
  else if (!/^\d+$/.test(build) || Number(build) < 1 || Number(build) > BUILD_MAX)
    errors.build = "A build is a whole number from 1";
  if (values.platforms.length === 0) errors.platforms = "Choose at least one platform";
  if (values.status === "released" && values.releasedAt === "")
    errors.releasedAt = "A released version needs its release date";
  if (values.notes.length > NOTES_MAX_LENGTH)
    errors.notes = `Notes must be at most ${NOTES_MAX_LENGTH} characters`;
  if (values.minSupported && values.status !== "released")
    errors.minSupported = release?.min_supported
      ? "This is the minimum supported version: uncheck Minimum supported to change its status"
      : "Only a released version can be the minimum supported one";
  // The confirmation counts devices below the saved version (`devices_below_version`).
  else if (values.minSupported && release && !release.min_supported && version !== release.version)
    errors.minSupported = "Save the new version first, then mark it as the minimum";
  return errors;
}

/** Body of `POST /app-releases`. The minimum is marked when editing, with its confirmation. */
export function createRequest(values: ReleaseFormValues) {
  return {
    version: values.version.trim(),
    build: Number(values.build.trim()),
    platforms: PLATFORMS.filter((p) => values.platforms.includes(p)),
    status: values.status,
    released_at: values.releasedAt === "" ? null : values.releasedAt,
    notes: values.notes,
  };
}

/** Body of `PATCH /app-releases/{id}`: only what differs; `undefined` — nothing changed. */
export function updateRequest(release: AppRelease, values: ReleaseFormValues) {
  const next = createRequest(values);
  const body: Partial<typeof next & { min_supported: boolean }> = {};
  if (next.version !== release.version) body.version = next.version;
  if (next.build !== release.build) body.build = next.build;
  if (platformsText(next.platforms) !== platformsText(release.platforms))
    body.platforms = next.platforms;
  if (next.status !== release.status) body.status = next.status;
  if (next.released_at !== release.released_at) body.released_at = next.released_at;
  if (next.notes !== release.notes) body.notes = next.notes;
  if (values.minSupported !== release.min_supported) body.min_supported = values.minSupported;
  return Object.keys(body).length > 0 ? body : undefined;
}

/**
 * Devices in use the new minimum sends to the update screen (ADR-0069 п. 15): asked before the
 * save that marks this release the minimum; `undefined` — no confirmation needed.
 */
export function minimumConfirmation(
  release: AppRelease,
  values: ReleaseFormValues,
): number | undefined {
  return values.minSupported && !release.min_supported ? release.devices_below_version : undefined;
}

/** What marking `version` the minimum does to the devices in use older than it (ADR-0044 п. 7). */
export function minimumConfirmationText(devices: number, version: string): string {
  if (devices === 0) return `No device in use is older than ${version}.`;
  const one = devices === 1;
  return `${devicesText(devices)} in use ${one ? "is" : "are"} older than ${version}. ${
    one ? "It sends its" : "They send their"
  } data first, then new visits cannot be started on ${one ? "it" : "them"} until the app is updated.`;
}

const FIELD_OF: Record<string, keyof ReleaseFormErrors> = {
  version: "version",
  build: "build",
  platforms: "platforms",
  released_at: "releasedAt",
  notes: "notes",
  min_supported: "minSupported",
  status: "minSupported",
};

/**
 * A refused save next to its field: the API names it first in its message (`body/version A release
 * with this version already exists`, ADR-0081 п. 2); anything else — above the button.
 */
export function releaseFormErrors(err: unknown): ReleaseFormErrors {
  if (!(err instanceof ApiError)) return { form: cannotReach() };
  const match = /^body\/(\w+)\s+(.*)$/s.exec(err.message);
  const field = match?.[1] ? FIELD_OF[match[1]] : undefined;
  if (field && match?.[2]) return { [field]: match[2] };
  return { form: err.message };
}
