// Limits of questions (ADR-0122 п. 8): per user per day and per client per month, UTC. A ceiling of
// spending, not an account: in the memory of the process, like the sign-in limit; a restart clears
// the counters. One API process per environment in MVP; several — a shared store first.

export interface AssistantLimits {
  /** Questions of one user per day (`ASSISTANT_USER_DAILY_LIMIT`). */
  userDaily: number;
  /** Questions of one client per month (`ASSISTANT_CLIENT_MONTHLY_LIMIT`). */
  clientMonthly: number;
}

/** Which limit a question ran into. */
export type LimitScope = "user" | "client";

interface Counter {
  period: string;
  count: number;
}

/** Above this many counters, the ones of past periods are swept on the next question. */
const SWEEP_THRESHOLD = 10_000;

export class QuestionLimiter {
  readonly #counters = new Map<string, Counter>();
  readonly #limits: AssistantLimits;
  readonly #now: () => Date;

  constructor(limits: AssistantLimits, now: () => Date) {
    this.#limits = limits;
    this.#now = now;
  }

  /**
   * Counts a question of the user (and of the client, when known) if both are under their limits;
   * otherwise counts nothing and names the limit reached.
   */
  take(userId: string, tenantId: string | undefined): LimitScope | undefined {
    const iso = this.#now().toISOString();
    const day = iso.slice(0, 10);
    const month = iso.slice(0, 7);
    if (this.#counters.size > SWEEP_THRESHOLD) this.#sweep(day, month);
    const user = this.#counter(`user:${userId}`, day);
    if (user.count >= this.#limits.userDaily) return "user";
    const client = tenantId === undefined ? undefined : this.#counter(`client:${tenantId}`, month);
    if (client && client.count >= this.#limits.clientMonthly) return "client";
    user.count += 1;
    if (client) client.count += 1;
    return undefined;
  }

  #counter(key: string, period: string): Counter {
    let c = this.#counters.get(key);
    if (c?.period !== period) {
      c = { period, count: 0 };
      this.#counters.set(key, c);
    }
    return c;
  }

  #sweep(day: string, month: string): void {
    for (const [key, c] of this.#counters)
      if (c.period !== (key.startsWith("user:") ? day : month)) this.#counters.delete(key);
  }
}
