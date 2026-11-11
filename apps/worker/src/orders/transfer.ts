// One attempt to hand an order to the connector of its project (task O.8, RFC-7 «Коннекторы»,
// ADR-0134 п. 3). The order is the source of truth, not Valkey: `transfer_next_at` says when the
// order is due. An attempt
//   1. claims the order in a short transaction: only if it is still due at exactly the time the
//      dispatcher saw (`due_us`), it moves `transfer_next_at` to the end of a lease and counts the
//      attempt — a second worker, a stale job or a «Повторить» meanwhile make the claim miss;
//   2. reads the connector, the sealed secret and the body in a second transaction, then sends
//      outside of any transaction; an error of ours from here on is a failed attempt too
//      (`INTERNAL_ERROR`), so a bug cannot keep an order claimed for ever;
//   3. writes the outcome only if the lease is still its own: 2xx — `sent`; otherwise `failed`
//      with the text of the error and the next attempt by `RETRY_DELAYS_MINUTES` (until about
//      24 hours after the first attempt, then no next attempt). A process that dies mid-attempt
//      leaves the lease, which falls due and is claimed again.
// Content of the order never changes here: only the `transfer_*` columns (and `updated_at`).
import {
  type AppDatabase,
  type ConnectorSecretKeys,
  openSecret,
  SecretUnreadable,
  sql,
  type Transaction,
} from "@sfa/db";
import type { ConnectorKind, OrderConnector, SendOutcome } from "./connector.ts";
import { orderBody } from "./payload.ts";
import { ERROR_MAX_LENGTH } from "./webhook.ts";

/**
 * Pauses after the 1st…9th failed attempt, minutes: 1, 5, 15, 30 min, 1, 2, 4, 8, 8 h — the 10th
 * attempt is 23 h 51 min after the first; when it fails too the order stays `failed`.
 */
export const RETRY_DELAYS_MINUTES = [1, 5, 15, 30, 60, 120, 240, 480, 480] as const;
export const MAX_ATTEMPTS = RETRY_DELAYS_MINUTES.length + 1;
/** An attempt owns the order this long (the request times out in 30 s). */
export const LEASE_SECONDS = 120;

export interface TransferJob {
  tenantId: string;
  projectId: string;
  orderId: string;
  /** `transfer_next_at` the dispatcher saw, microseconds since the epoch (a string: bigint). */
  dueUs: string;
}

export interface ConnectorSettings {
  kind: ConnectorKind;
  url: string | null;
  sealed: { keyId: string; nonce: Buffer; ciphertext: Buffer } | null;
}

export interface TransferDeps {
  db: AppDatabase;
  keys: ConnectorSecretKeys;
  /** The connector for the settings of the project and the opened secret. */
  connector(settings: { kind: ConnectorKind; url: string; secret: string }): OrderConnector;
  /** Pauses between attempts, seconds; tests shorten them. */
  delaysSeconds?: readonly number[];
  leaseSeconds?: number;
}

export type TransferOutcome =
  /** Not due any more at that time: sent, rescheduled or claimed by someone else. */
  | { outcome: "skipped" }
  | { outcome: "sent"; attempt: number }
  | { outcome: "failed"; attempt: number; error: string; retry: boolean }
  /** The connector of the project is «Нет» now: the order is `failed` without a next attempt. */
  | { outcome: "off" }
  /** Sent or failed, but a «Повторить» took the order meanwhile: its result is not written. */
  | { outcome: "superseded"; attempt: number; sent: boolean }
  /** The secret does not open with the keys of the environment (counted as a failed attempt). */
  | { outcome: "unreadable"; attempt: number; retry: boolean }
  /**
   * A bug of ours after the claim (the body, the connector): counted as a failed attempt with a
   * general text, so the order is not claimed for ever; the error goes to the log and Sentry.
   */
  | { outcome: "crashed"; attempt: number; retry: boolean; error: unknown };

/** `transfer_error` of an attempt that broke on our side: the details stay in the log. */
export const INTERNAL_ERROR =
  "Internal error of the sender: the attempt is counted and retried by the schedule";

/** `transfer_error` once unfinished attempts used the schedule up. */
export const ATTEMPTS_USED_UP = "The attempts of the schedule are used up without an answer";

const us = sql`(extract(epoch FROM transfer_next_at) * 1000000)::bigint`;

type Prepared =
  | { off: true }
  | {
      off: false;
      url: string;
      sealed: NonNullable<ConnectorSettings["sealed"]>;
      body: NonNullable<Awaited<ReturnType<typeof orderBody>>>;
    };

export async function runTransfer(deps: TransferDeps, job: TransferJob): Promise<TransferOutcome> {
  const ctx = { tenantId: job.tenantId, projectId: job.projectId };
  const lease = deps.leaseSeconds ?? LEASE_SECONDS;
  // The claim commits on its own: whatever breaks later, the attempt is counted.
  const claim = await deps.db.withContext(ctx, async (tx) => {
    const claimed = await tx.execute<{ attempt: number; lease_us: string }>(sql`
      UPDATE sales_order
         SET transfer_next_at = now() + make_interval(secs => ${lease}),
             transfer_attempts = transfer_attempts + 1, updated_at = now()
       WHERE id = ${job.orderId} AND project_id = sfa_current_project_id()
         AND transfer_next_at <= now() AND ${us} = ${job.dueUs}::bigint
      RETURNING transfer_attempts AS attempt, ${us}::text AS lease_us`);
    return claimed.rows[0];
  });
  if (!claim) return { outcome: "skipped" };
  const attempt = claim.attempt;
  const leaseUs = claim.lease_us;
  const retry = attempt < MAX_ATTEMPTS;
  const crashed = async (error: unknown): Promise<TransferOutcome> => {
    await record(deps, job, leaseUs, attempt, { ok: false, error: INTERNAL_ERROR });
    return { outcome: "crashed", attempt, retry, error };
  };

  // Leases of attempts that never finished (a process died) are claimed again: past the schedule
  // the order stops here instead of being claimed for ever.
  if (attempt > MAX_ATTEMPTS) {
    await record(deps, job, leaseUs, attempt, { ok: false, error: ATTEMPTS_USED_UP });
    return { outcome: "failed", attempt, error: ATTEMPTS_USED_UP, retry: false };
  }
  let prepared: Prepared;
  try {
    prepared = await deps.db.withContext(ctx, async (tx): Promise<Prepared> => {
      const settings = await connectorSettings(tx);
      if (settings.kind !== "webhook" || !settings.url || !settings.sealed) return { off: true };
      const body = await orderBody(tx, job.orderId, new Date());
      if (!body) throw new Error(`order ${job.orderId} vanished in its context`);
      return { off: false, url: settings.url, sealed: settings.sealed, body };
    });
  } catch (err) {
    return crashed(err);
  }
  if (prepared.off) {
    await deps.db.withContext(ctx, (tx) =>
      tx.execute(sql`
        UPDATE sales_order SET transfer_status = 'failed', transfer_next_at = NULL,
               transfer_error = 'The connector of the project is «None»: orders are not sent'
         WHERE id = ${job.orderId} AND ${us} = ${leaseUs}::bigint`),
    );
    return { outcome: "off" };
  }

  let secret: string;
  try {
    secret = openSecret(deps.keys, ctx, prepared.sealed);
  } catch (err) {
    if (!(err instanceof SecretUnreadable)) return crashed(err);
    await record(deps, job, leaseUs, attempt, {
      ok: false,
      error:
        "The webhook secret cannot be decrypted with the key of the server: issue a new secret",
    });
    return { outcome: "unreadable", attempt, retry };
  }
  let sent: SendOutcome;
  try {
    const connector = deps.connector({ kind: "webhook", url: prepared.url, secret });
    sent = await connector.send({ body: prepared.body, attempt });
  } catch (err) {
    return crashed(err);
  }
  const written = await record(deps, job, leaseUs, attempt, sent);
  if (!written) return { outcome: "superseded", attempt, sent: sent.ok };
  return sent.ok
    ? { outcome: "sent", attempt }
    : { outcome: "failed", attempt, error: sent.error, retry };
}

async function connectorSettings(tx: Transaction): Promise<ConnectorSettings> {
  const rows = await tx.execute<{
    kind: ConnectorKind;
    webhook_url: string | null;
    secret_key_id: string | null;
    secret_nonce: Buffer | null;
    secret_ciphertext: Buffer | null;
  }>(sql`SELECT kind, webhook_url, secret_key_id, secret_nonce, secret_ciphertext
           FROM order_connector WHERE project_id = sfa_current_project_id()`);
  const row = rows.rows[0];
  if (!row) return { kind: "none", url: null, sealed: null };
  return {
    kind: row.kind,
    url: row.webhook_url,
    sealed:
      row.secret_key_id && row.secret_nonce && row.secret_ciphertext
        ? { keyId: row.secret_key_id, nonce: row.secret_nonce, ciphertext: row.secret_ciphertext }
        : null,
  };
}

/** Writes the outcome of an attempt that still owns its lease; false — it does not. */
async function record(
  deps: TransferDeps,
  job: TransferJob,
  leaseUs: string,
  attempt: number,
  sent: { ok: true } | { ok: false; error: string },
): Promise<boolean> {
  const delays = deps.delaysSeconds ?? RETRY_DELAYS_MINUTES.map((m) => m * 60);
  const ctx = { tenantId: job.tenantId, projectId: job.projectId };
  return deps.db.withContext(ctx, async (tx) => {
    const own = sql`id = ${job.orderId} AND ${us} = ${leaseUs}::bigint`;
    if (sent.ok) {
      const done = await tx.execute(sql`
        UPDATE sales_order SET transfer_status = 'sent', transfer_error = NULL,
               transferred_at = now(), transfer_next_at = NULL, updated_at = now()
         WHERE ${own}`);
      return (done.rowCount ?? 0) > 0;
    }
    const delay = attempt < MAX_ATTEMPTS ? delays[attempt - 1] : undefined;
    const next = delay === undefined ? sql`NULL` : sql`now() + make_interval(secs => ${delay})`;
    const done = await tx.execute(sql`
      UPDATE sales_order SET transfer_status = 'failed',
             transfer_error = ${sent.error.slice(0, ERROR_MAX_LENGTH)},
             transfer_next_at = ${next}, updated_at = now()
       WHERE ${own}`);
    return (done.rowCount ?? 0) > 0;
  });
}
