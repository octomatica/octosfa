// Access tokens for an operator tool that runs the API in its own process on the server (the demo
// visits of staging, task 5.15, ADR-0077 п. 3): the token of an existing active account, signed
// with the server key, without a password, a session or a device. Whoever runs the tool already has
// that key and the databases; nothing is opened to the network.
import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { type App, canSignIn } from "./roles.ts";
import { type AuthDatabase, findAccountByEmail, membershipsOf } from "./store.ts";
import { AccessTokens } from "./tokens.ts";

export interface OperatorTokenOptions {
  db: AuthDatabase;
  jwtSecret: string;
  /** Clock of the tool: the token is valid by it. */
  now: () => Date;
  /** The first token of each account and app is logged: a sign-in without a password leaves a trace. */
  logger: Pick<Logger, "warn">;
}

/**
 * Issues access tokens of accounts by email; `undefined` for an unknown or deactivated account and
 * for an app it may not sign in to (`canSignIn`, as at sign-in).
 */
export interface OperatorTokens {
  issue(email: string, app: App): Promise<string | undefined>;
}

/** Same lifetime as a sign-in (15 minutes of the tool's clock): a tool asks again when it needs. */
const TTL_SECONDS = 15 * 60;

export function operatorTokens(options: OperatorTokenOptions): OperatorTokens {
  const tokens = new AccessTokens(options.jwtSecret, TTL_SECONDS, options.now);
  const logged = new Set<string>();
  return {
    async issue(email, app) {
      const found = await options.db.transaction(async (tx) => {
        const account = await findAccountByEmail(tx, email);
        if (!account || account.deactivatedAt !== null) return undefined;
        return { account, memberships: await membershipsOf(tx, account.id) };
      });
      if (!found || !canSignIn(app, { ...found.account, memberships: found.memberships })) {
        return undefined;
      }
      if (!logged.has(`${found.account.id}|${app}`)) {
        logged.add(`${found.account.id}|${app}`);
        options.logger.warn(
          { event: "auth.operator_token", user_id: found.account.id, app },
          "operator token issued",
        );
      }
      return tokens.issue({
        id: found.account.id,
        // No session: refresh, sign-out and device records do not apply to the tool.
        sessionId: randomUUID(),
        app,
        isPlatformAdmin: found.account.isPlatformAdmin,
        memberships: found.memberships,
      });
    },
  };
}
