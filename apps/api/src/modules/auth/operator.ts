// Access tokens for an operator tool that runs the API in its own process on the server (the demo
// visits of staging, task 5.15, ADR-0077 п. 3): the token of an existing active account, signed
// with the server key, without a password, a session or a device. Whoever runs the tool already has
// that key and the databases; nothing is opened to the network.
import { randomUUID } from "node:crypto";
import type { App } from "./roles.ts";
import { type AuthDatabase, findAccountByEmail, membershipsOf } from "./store.ts";
import { AccessTokens } from "./tokens.ts";

export interface OperatorTokenOptions {
  db: AuthDatabase;
  jwtSecret: string;
  /** Clock of the tool: the token is valid by it. */
  now: () => Date;
}

/** Issues access tokens of accounts by email; `undefined` for an unknown or deactivated one. */
export interface OperatorTokens {
  issue(email: string, app: App): Promise<string | undefined>;
}

/** Same lifetime as a sign-in (15 minutes of the tool's clock): a tool asks again when it needs. */
const TTL_SECONDS = 15 * 60;

export function operatorTokens(options: OperatorTokenOptions): OperatorTokens {
  const tokens = new AccessTokens(options.jwtSecret, TTL_SECONDS, options.now);
  return {
    async issue(email, app) {
      const found = await options.db.transaction(async (tx) => {
        const account = await findAccountByEmail(tx, email);
        if (!account || account.deactivatedAt !== null) return undefined;
        return { account, memberships: await membershipsOf(tx, account.id) };
      });
      if (!found) return undefined;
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
