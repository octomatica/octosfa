// Heavy report queries per project (RFC-5 «Лимиты», ADR-0065 п. 8): at most `limit` at once in
// this process; the next one waits for a free place up to `waitMs`, first come first served.

export class Semaphore {
  private readonly running = new Map<string, number>();
  private readonly waiting = new Map<string, (() => void)[]>();

  readonly limit: number;
  readonly waitMs: number;

  constructor(limit: number, waitMs: number) {
    this.limit = limit;
    this.waitMs = waitMs;
  }

  /** A place for `key`: resolves to the release function, or `undefined` after `waitMs`. */
  acquire(key: string): Promise<(() => void) | undefined> {
    const release = () => this.release(key);
    const busy = this.running.get(key) ?? 0;
    if (busy < this.limit) {
      this.running.set(key, busy + 1);
      return Promise.resolve(once(release));
    }
    return new Promise((resolve) => {
      const queue = this.waiting.get(key) ?? [];
      const grant = () => {
        clearTimeout(timer);
        resolve(once(release));
      };
      const timer = setTimeout(() => {
        const at = queue.indexOf(grant);
        if (at >= 0) queue.splice(at, 1);
        if (queue.length === 0) this.waiting.delete(key);
        resolve(undefined);
      }, this.waitMs);
      queue.push(grant);
      this.waiting.set(key, queue);
    });
  }

  private release(key: string) {
    const queue = this.waiting.get(key);
    const next = queue?.shift();
    if (queue !== undefined && queue.length === 0) this.waiting.delete(key);
    // The place passes to the next one in the queue; otherwise it is freed.
    if (next !== undefined) {
      next();
      return;
    }
    const busy = (this.running.get(key) ?? 1) - 1;
    if (busy <= 0) this.running.delete(key);
    else this.running.set(key, busy);
  }
}

function once(fn: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    fn();
  };
}
