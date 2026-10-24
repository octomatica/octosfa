// What a push job carries and what it becomes for one device (ADR-0116 п. 2, 6–7; ADR-0117 п. 4).
// The job holds ids only; the composer reads what it needs in the transaction of the send and
// builds the FCM message per device (language, settings). Task P.3 composes the silent `sync`;
// the visible kinds and their texts come with task P.4 — until then they are skipped.
import type { Transaction } from "@sfa/db";
import type { FcmMessage } from "./fcm.ts";

export const PUSH_KINDS = ["task.assigned", "chat.message", "chat.announcement", "sync"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

/** A push to one recipient: a row of `push_outbox` × one of its `recipients`. */
export interface PushJob {
  tenantId: string;
  projectId: string;
  /** `push_outbox.id`; of the first row of the window for `sync`. */
  outboxId: string;
  kind: PushKind;
  /** Task or message; `null` for `sync`. */
  entityId: string | null;
  userId: string;
  /** ISO time the event was written: a push older than an hour is not sent. */
  createdAt: string;
  /** Devices already sent to by an earlier attempt: a retry does not send to them again. */
  done?: string[];
}

/** A device of the recipient, as `push_devices` returns it. */
export interface PushDevice {
  deviceId: string;
  userId: string;
  /** FCM registration token. Never logged. */
  token: string;
  platform: "android" | "ios";
  locale: "en" | "ru";
  /** Switches of the device (ADR-0116 п. 8): a missing key is on. */
  prefs: Record<string, unknown>;
}

/** Builds the message for one device; `undefined` — nothing to send to it. */
export type Compose = (device: PushDevice) => FcmMessage | undefined;

/**
 * Reads what the job needs (in the project's context) and returns the per-device builder;
 * `undefined` — the job sends nothing (the entity is gone, the kind is not composed).
 */
export type Composer = (tx: Transaction, job: PushJob) => Promise<Compose | undefined>;

/** A push lives an hour (ADR-0116 п. 4): the outbox row, the job and the message in FCM. */
export const PUSH_TTL_MS = 3_600_000;

/**
 * The silent push of a sync (ADR-0116 п. 7): data only. Android — normal priority, iOS — a
 * background push with priority 5, which the system may delay or drop.
 */
export function syncMessage(job: PushJob): FcmMessage {
  const expiresMs = Date.parse(job.createdAt) + PUSH_TTL_MS;
  const expiresAt = Math.floor(expiresMs / 1000);
  // What is left of the hour, at least a second: FCM drops the message after it.
  const ttl = Math.max(1, Math.floor((expiresMs - Date.now()) / 1000));
  return {
    data: { type: "sync", project_id: job.projectId },
    android: { priority: "NORMAL", ttl: `${ttl}s` },
    apns: {
      headers: {
        "apns-push-type": "background",
        "apns-priority": "5",
        "apns-expiration": String(expiresAt),
      },
      payload: { aps: { "content-available": 1 } },
    },
  };
}

/** The composer of task P.3: `sync` only. */
export const composeP3: Composer = async (_tx, job) => {
  if (job.kind !== "sync") return undefined;
  const message = syncMessage(job);
  return () => message;
};
