// Sign-in attempt limit (ADR-0002): failed sign-ins are counted per email and per IP in a fixed
// window; once a counter reaches its limit, every attempt with that email or from that IP gets 429
// until the window ends — even with the right password.
//
// In-process memory: one API process per environment in MVP (staging, task 0.9). Running several
// processes needs a shared store (Valkey) — then this class gets a second implementation.

export interface LoginLimits {
  perEmail: number;
  perIp: number;
  windowSeconds: number;
}

interface Counter {
  failures: number;
  resetAt: number;
}

/** Above this many counters, expired ones are swept on the next failure. */
const SWEEP_THRESHOLD = 10_000;

export class LoginLimiter {
  readonly #counters = new Map<string, Counter>();

  private readonly limits: LoginLimits;
  private readonly now: () => Date;

  constructor(limits: LoginLimits, now: () => Date) {
    this.limits = limits;
    this.now = now;
  }

  /** Seconds until the attempt is allowed again; 0 if allowed now. */
  retryAfter(email: string, ip: string): number {
    const now = this.now().getTime();
    let wait = 0;
    for (const [key, limit] of this.#keys(email, ip)) {
      const c = this.#counters.get(key);
      if (c && c.resetAt > now && c.failures >= limit) {
        wait = Math.max(wait, Math.ceil((c.resetAt - now) / 1000));
      }
    }
    return wait;
  }

  fail(email: string, ip: string): void {
    const now = this.now().getTime();
    if (this.#counters.size > SWEEP_THRESHOLD) this.#sweep(now);
    for (const [key] of this.#keys(email, ip)) {
      const c = this.#counters.get(key);
      if (c && c.resetAt > now) c.failures += 1;
      else
        this.#counters.set(key, { failures: 1, resetAt: now + this.limits.windowSeconds * 1000 });
    }
  }

  /** A successful sign-in clears the email counter; the IP counter keeps counting. */
  succeed(email: string): void {
    this.#counters.delete(`email:${email.toLowerCase()}`);
  }

  #keys(email: string, ip: string): [string, number][] {
    return [
      [`email:${email.toLowerCase()}`, this.limits.perEmail],
      [`ip:${ip}`, this.limits.perIp],
    ];
  }

  #sweep(now: number): void {
    for (const [key, c] of this.#counters) if (c.resetAt <= now) this.#counters.delete(key);
  }
}
