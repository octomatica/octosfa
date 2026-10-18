// Device clock header of mobile requests (RFC-1 «Время»). Required on `PUT /visits` (ADR-0017
// п. 6), optional on pull and config (ADR-0019 п. 11), where a wrong value is only logged.
import type { FastifyBaseLogger } from "fastify";
import { z } from "zod";

export const DEVICE_TIME_HEADER = "x-device-time";

const SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const rfc3339WithOffset = z.iso.datetime({ offset: true });

/** RFC 3339 with an offset (`Z` or `±hh:mm`), e.g. `2026-10-17T10:31:00+02:00`. */
export const isDeviceTime = (value: string): boolean =>
  SHAPE.test(value) && rfc3339WithOffset.safeParse(value).success;

const DESCRIPTION =
  "Device clock when the request is sent, RFC 3339 with an offset, e.g. 2026-10-17T10:31:00+02:00 (ADR-0017)";

/**
 * The required header (`PUT /visits`). A plain string in the contract, not `format: date-time`:
 * the device sends its own offset, which a generated DateTime header (Dart `toString`) would lose.
 */
export const requiredDeviceTime = () =>
  z.string().regex(SHAPE).refine(isDeviceTime).meta({ description: DESCRIPTION });

/** The optional header (pull, config): any string passes, `noteDeviceTime` checks it. */
export const optionalDeviceTime = () =>
  z
    .string()
    .optional()
    .meta({
      description: `${DESCRIPTION}. Optional here; a wrong value is logged and does not fail the request (ADR-0019)`,
    });

/**
 * Logs the clock skew of the device for an optional header (ADR-0019 п. 11): only the skew in ms
 * and the user id; a wrong value is logged without the value. Missing — nothing.
 */
export function noteDeviceTime(
  log: FastifyBaseLogger,
  value: string | undefined,
  receivedAt: Date,
  userId: string,
): void {
  if (value === undefined) return;
  if (!isDeviceTime(value)) {
    log.info({ user_id: userId }, "sync.device_time_invalid");
    return;
  }
  log.info(
    { user_id: userId, clock_skew_ms: new Date(value).getTime() - receivedAt.getTime() },
    "sync.device_time",
  );
}
