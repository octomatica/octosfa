// `reseal-connector-secrets` (ADR-0134 п. 2, docs/runbooks/connector-secret.md): after a change of
// `CONNECTOR_SECRET_KEY` (the old key in `CONNECTOR_SECRET_KEY_PREVIOUS`), seals every webhook
// secret again with the current key, project by project under its context. The secrets
// themselves do not change, receivers notice nothing. Prints counts only, never a secret.
import {
  type AppDatabase,
  type ConnectorSecretKeys,
  createAppDatabase,
  isCurrent,
  openSecret,
  SecretUnreadable,
  sealSecret,
  sql,
} from "@sfa/db";
import { ConfigError, loadConfig } from "../config.ts";
import { projectContexts } from "../marts/rebuild.ts";

export interface ResealSummary {
  resealed: number;
  current: number;
  /** Secrets no key opens: the project needs a new secret. */
  unreadable: string[];
}

export async function resealSecrets(
  db: AppDatabase,
  keys: ConnectorSecretKeys,
): Promise<ResealSummary> {
  const summary: ResealSummary = { resealed: 0, current: 0, unreadable: [] };
  for (const ctx of await projectContexts(db)) {
    await db.withContext(ctx, async (tx) => {
      const rows = await tx.execute<{
        secret_key_id: string;
        secret_nonce: Buffer;
        secret_ciphertext: Buffer;
      }>(sql`SELECT secret_key_id, secret_nonce, secret_ciphertext FROM order_connector
              WHERE project_id = sfa_current_project_id() AND secret_key_id IS NOT NULL
              FOR UPDATE`);
      const row = rows.rows[0];
      if (!row) return;
      const sealed = {
        keyId: row.secret_key_id,
        nonce: row.secret_nonce,
        ciphertext: row.secret_ciphertext,
      };
      if (isCurrent(keys, sealed)) {
        summary.current += 1;
        return;
      }
      let secret: string;
      try {
        secret = openSecret(keys, ctx, sealed);
      } catch (err) {
        if (!(err instanceof SecretUnreadable)) throw err;
        summary.unreadable.push(ctx.projectId);
        return;
      }
      const box = sealSecret(keys, ctx, secret);
      await tx.execute(sql`UPDATE order_connector
                              SET secret_key_id = ${box.keyId}, secret_nonce = ${box.nonce},
                                  secret_ciphertext = ${box.ciphertext}
                            WHERE project_id = sfa_current_project_id()`);
      summary.resealed += 1;
    });
  }
  return summary;
}

export async function runReseal(
  env: Record<string, string | undefined>,
  out: (line: string) => void,
): Promise<number> {
  let keys: ConnectorSecretKeys | undefined;
  let url: string;
  try {
    const config = loadConfig(env);
    keys = config.connectorKeys;
    url = config.databaseUrlApp;
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    for (const problem of err.problems) out(problem);
    return 2;
  }
  if (!keys) {
    out("CONNECTOR_SECRET_KEY is not set");
    return 2;
  }
  const db = createAppDatabase(url);
  try {
    const s = await resealSecrets(db, keys);
    out(
      `resealed: ${s.resealed}, already current: ${s.current}, unreadable: ${s.unreadable.length}`,
    );
    for (const project of s.unreadable) out(`unreadable secret in project ${project}`);
    return s.unreadable.length > 0 ? 1 : 0;
  } finally {
    await db.close();
  }
}
