// The connector of the orders of a project (task O.8, RFC-7 «Коннекторы», «Админка», ADR-0134):
// which connector, the address of the webhook and its signing secret, and «Повторить передачу».
// The secret is generated here, returned once and sealed with `CONNECTOR_SECRET_KEY` (AES-256-GCM,
// `@sfa/db` `sealSecret`); the worker opens it to sign. The hand-over itself is the worker's: this
// module only schedules it (`transfer_next_at`) — on acceptance (`scheduleOnAccept`) and on
// «Повторить» (`retry`).
import { randomBytes } from "node:crypto";
import {
  type AppDatabase,
  type ConnectorSecretKeys,
  orderConnector,
  type SQL,
  sealSecret,
  sql,
  type Transaction,
} from "@sfa/db";
import type { CurrentUser } from "../auth/index.ts";
import type { AdminProjectScope, AdminRole, OrgStructure } from "../projects/index.ts";

export type ConnectorKind = "none" | "webhook";

/** Who sets the connector and its secret: as the directories and the API key (ADR-0133 п. 3). */
export const CONNECTOR_EDITOR_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin"];
/**
 * Who presses «Повторить передачу» (RFC-7 «Админка», O-11): Platform admin and Project admin — any
 * order; the supervisor — orders of their subtree; the observer only reads.
 */
export const RETRY_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin", "supervisor"];

/** `whsec_` and 32 random bytes in base64url (43 characters). */
export const newWebhookSecret = (): string => `whsec_${randomBytes(32).toString("base64url")}`;
/** Shown in the admin: `whsec_` and 6 characters of the secret. */
export const webhookSecretPrefix = (secret: string): string => secret.slice(0, 12);

export interface ConnectorState {
  kind: ConnectorKind;
  webhookUrl: string | null;
  secret: { prefix: string; createdAt: Date } | null;
}

export type ConnectorResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      reason:
        | "not_found"
        | "forbidden"
        /** `CONNECTOR_SECRET_KEY` is not set: no secret can be sealed (503). */
        | "unavailable"
        /** «Повторить» while the connector is «Нет» (409). */
        | "connector_not_configured";
    };

export interface ConnectorServiceDeps {
  appDb: AppDatabase;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  org: Pick<OrgStructure, "subtree">;
  /** `CONNECTOR_SECRET_KEY`; undefined — secrets cannot be issued. */
  keys: ConnectorSecretKeys | undefined;
}

interface Row extends Record<string, unknown> {
  kind: ConnectorKind;
  webhook_url: string | null;
  secret_prefix: string | null;
  secret_created_at: Date | string | null;
}

async function readState(tx: Transaction, lock = false): Promise<ConnectorState> {
  const rows = await tx.execute<Row>(
    sql`SELECT kind, webhook_url, secret_prefix, secret_created_at FROM order_connector
         WHERE project_id = sfa_current_project_id() ${lock ? sql`FOR UPDATE` : sql``}`,
  );
  const row = rows.rows[0];
  if (!row) return { kind: "none", webhookUrl: null, secret: null };
  return {
    kind: row.kind,
    webhookUrl: row.webhook_url,
    secret:
      row.secret_prefix && row.secret_created_at
        ? { prefix: row.secret_prefix, createdAt: new Date(row.secret_created_at) }
        : null,
  };
}

/** Writers of the connector of a project wait for each other, the first insert included. */
async function lockConnector(tx: Transaction): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended('order_connector:' || sfa_current_project_id()::text, 0))`,
  );
}

/** The connector kind of the project of the context (no row — «Нет»). */
export async function connectorKind(tx: Transaction): Promise<ConnectorKind> {
  return (await readState(tx)).kind;
}

/**
 * Transfer columns of a new order (ADR-0132 п. 8, ADR-0134 п. 3): with the webhook — `pending`, due
 * now; with «Нет» — empty, nothing to send.
 */
export async function transferOnAccept(
  tx: Transaction,
): Promise<{ transferStatus: "pending" | null; transferNextAt: SQL | null }> {
  return (await connectorKind(tx)) === "webhook"
    ? { transferStatus: "pending", transferNextAt: sql`now()` }
    : { transferStatus: null, transferNextAt: null };
}

export class OrderConnectorService {
  private readonly deps: ConnectorServiceDeps;

  constructor(deps: ConnectorServiceDeps) {
    this.deps = deps;
  }

  private async scope(
    user: CurrentUser,
    projectId: string,
    roles: readonly AdminRole[],
  ): Promise<ConnectorResult<AdminProjectScope>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return { ok: false, reason: "not_found" };
    if (!roles.includes(scope.role)) return { ok: false, reason: "forbidden" };
    return { ok: true, value: scope };
  }

  async get(user: CurrentUser, projectId: string): Promise<ConnectorResult<ConnectorState>> {
    const scope = await this.scope(user, projectId, CONNECTOR_EDITOR_ROLES);
    if (!scope.ok) return scope;
    const value = await this.deps.appDb.withContext(scope.value, (tx) => readState(tx));
    return { ok: true, value };
  }

  /** Whether secrets can be issued here (the key of the environment is set). */
  get available(): boolean {
    return this.deps.keys !== undefined;
  }

  /**
   * Sets the connector. The webhook without a secret yet gets one now (`secret` in the result,
   * once); the address stays when switching to «Нет», so switching back needs no new setup.
   */
  async set(
    user: CurrentUser,
    projectId: string,
    input: { kind: ConnectorKind; webhookUrl: string | null | undefined },
  ): Promise<ConnectorResult<{ state: ConnectorState; secret: string | undefined }>> {
    const scope = await this.scope(user, projectId, CONNECTOR_EDITOR_ROLES);
    if (!scope.ok) return scope;
    const ctx = scope.value;
    return this.deps.appDb.withContext(ctx, async (tx) => {
      await lockConnector(tx);
      const current = await readState(tx, true);
      const url = input.webhookUrl === undefined ? current.webhookUrl : input.webhookUrl;
      let secret: string | undefined;
      if (input.kind === "webhook" && !current.secret) {
        if (!this.deps.keys) return { ok: false, reason: "unavailable" } as const;
        secret = newWebhookSecret();
      }
      const box = secret && this.deps.keys ? sealSecret(this.deps.keys, ctx, secret) : undefined;
      const sealed = box
        ? {
            secretKeyId: box.keyId,
            secretNonce: box.nonce,
            secretCiphertext: box.ciphertext,
            secretPrefix: webhookSecretPrefix(secret as string),
            secretCreatedAt: sql`now()`,
          }
        : {};
      // Update first: the proposed row of an upsert would be checked whole, and the webhook without
      // the stored secret fails `order_connector_webhook`.
      const updated = await tx
        .update(orderConnector)
        .set({
          kind: input.kind,
          webhookUrl: url,
          updatedBy: user.id,
          updatedAt: sql`now()`,
          ...sealed,
        })
        .where(sql`${orderConnector.projectId} = sfa_current_project_id()`)
        .returning({ projectId: orderConnector.projectId });
      if (updated.length === 0) {
        await tx.insert(orderConnector).values({
          tenantId: ctx.tenantId,
          projectId,
          kind: input.kind,
          webhookUrl: url,
          updatedBy: user.id,
          ...sealed,
        });
      }
      return { ok: true, value: { state: await readState(tx), secret } } as const;
    });
  }

  /** A new secret: the old one stops signing at once; the new one is in the result only. */
  async issueSecret(
    user: CurrentUser,
    projectId: string,
  ): Promise<ConnectorResult<{ secret: string; state: ConnectorState }>> {
    const scope = await this.scope(user, projectId, CONNECTOR_EDITOR_ROLES);
    if (!scope.ok) return scope;
    const keys = this.deps.keys;
    if (!keys) return { ok: false, reason: "unavailable" };
    const ctx = scope.value;
    const secret = newWebhookSecret();
    const box = sealSecret(keys, ctx, secret);
    const sealed = {
      secretKeyId: box.keyId,
      secretNonce: box.nonce,
      secretCiphertext: box.ciphertext,
      secretPrefix: webhookSecretPrefix(secret),
      secretCreatedAt: sql`now()`,
      updatedBy: user.id,
    };
    const state = await this.deps.appDb.withContext(ctx, async (tx) => {
      await lockConnector(tx);
      await tx
        .insert(orderConnector)
        .values({ tenantId: ctx.tenantId, projectId, ...sealed })
        .onConflictDoUpdate({
          target: orderConnector.projectId,
          set: { ...sealed, updatedAt: sql`now()` },
        });
      return readState(tx);
    });
    return { ok: true, value: { secret, state } };
  }

  /**
   * «Повторить передачу»: the order becomes `pending`, due now, with a new series of attempts. The
   * order itself does not change (only `transfer_*`). An order the user does not see — `not_found`.
   */
  async retry(
    user: CurrentUser,
    projectId: string,
    orderId: string,
  ): Promise<ConnectorResult<{ status: "pending" }>> {
    const scope = await this.scope(user, projectId, RETRY_ROLES);
    if (!scope.ok) return scope;
    return this.deps.appDb.withContext(scope.value, async (tx) => {
      const [order] = (
        await tx.execute<{ user_id: string }>(
          sql`SELECT user_id FROM sales_order
               WHERE id = ${orderId} AND project_id = sfa_current_project_id() FOR UPDATE`,
        )
      ).rows;
      if (!order) return { ok: false, reason: "not_found" } as const;
      if (scope.value.role === "supervisor") {
        const people = await this.deps.org.subtree(tx, projectId, user.id);
        if (!people.includes(order.user_id)) return { ok: false, reason: "not_found" } as const;
      }
      if ((await connectorKind(tx)) !== "webhook") {
        return { ok: false, reason: "connector_not_configured" } as const;
      }
      await tx.execute(sql`
        UPDATE sales_order SET transfer_status = 'pending', transfer_error = NULL,
               transfer_attempts = 0, transfer_next_at = now(), updated_at = now()
         WHERE id = ${orderId}`);
      return { ok: true, value: { status: "pending" } } as const;
    });
  }
}
