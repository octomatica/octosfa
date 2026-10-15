// The signed-in user of this page (ADR-0002): the access token lives only here, in memory. The
// refresh token is an httpOnly cookie of the API that scripts never see.
import type { components } from "@sfa/api-client";

export type AdminSession = components["schemas"]["AdminSession"];
export type SessionUser = AdminSession["user"];

export interface Session {
  accessToken: string;
  /** Epoch milliseconds. */
  expiresAt: number;
  user: SessionUser;
}

export function toSession(body: AdminSession, now: number): Session {
  return {
    accessToken: body.access_token,
    expiresAt: now + body.access_expires_in * 1000,
    user: body.user,
  };
}

export class SessionStore {
  #session: Session | undefined;
  readonly #listeners = new Set<() => void>();

  get(): Session | undefined {
    return this.#session;
  }

  set(session: Session | undefined): void {
    this.#session = session;
    for (const listener of this.#listeners) listener();
  }

  /** Called after every change; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
