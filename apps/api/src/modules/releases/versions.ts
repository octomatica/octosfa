// The minimum and the latest app version of the mobile API (task 7.6, ADR-0069 п. 4, 6): from
// `app_release`, cached for a minute, with `MIN_APP_VERSION` as the floor of the minimum.
import { isOutdated, parseAppVersion } from "../sync/index.ts";

/** What every mobile response tells about versions (`X-Min-App-Version`, `X-Latest-App-Version`). */
export interface AppVersions {
  /** The oldest version served pull and config. */
  min: string;
  /** The highest released version; `undefined` — none released yet. */
  latest: string | undefined;
}

/** The versions as the releases table holds them. */
export interface StoredVersions {
  /** Version of the row `min_supported`; `undefined` — no such row. */
  min: string | undefined;
  latest: string | undefined;
}

/** ADR-0069 п. 4: the table caches for 60 s. */
export const VERSIONS_TTL_MS = 60_000;

/** `-1`, `0`, `1` as `a` is older than, the same as or newer than `b` (both valid versions). */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [parseAppVersion(a), parseAppVersion(b)];
  if (!x || !y) throw new Error(`invalid app version: ${x ? b : a}`);
  for (let i = 0; i < 4; i++) {
    if (x[i] !== y[i]) return (x[i] as number) < (y[i] as number) ? -1 : 1;
  }
  return 0;
}

/**
 * ADR-0069 п. 4: the minimum is the higher of the table's and the variable's — the variable stays
 * the emergency floor; an empty table leaves the variable alone, as before task 7.6.
 */
export function effectiveVersions(stored: StoredVersions, floor: string): AppVersions {
  const min = stored.min !== undefined && isOutdated(floor, stored.min) ? stored.min : floor;
  return { min, latest: stored.latest };
}

export interface VersionCacheOptions {
  /** `MIN_APP_VERSION`, `0.0.0` when unset. */
  floor: string;
  ttlMs?: number;
  now?: () => number;
  /** A failed read of the table; the cache answers the last value it had, or the floor. */
  onError?: (err: unknown) => void;
}

/**
 * The versions of mobile responses. Never rejects: the outbox of an older app must be accepted even
 * when the table cannot be read (ADR-0044 п. 2), so a failure keeps the last known versions (or the
 * floor alone) until the next attempt a TTL later.
 */
export class VersionCache {
  private readonly load: () => Promise<StoredVersions>;
  private readonly options: VersionCacheOptions;
  private value: AppVersions | undefined;
  private loadedAt = Number.NEGATIVE_INFINITY;
  /** Moves on every invalidation. */
  private generation = 0;
  private loading: Promise<AppVersions> | undefined;

  constructor(load: () => Promise<StoredVersions>, options: VersionCacheOptions) {
    this.load = load;
    this.options = options;
  }

  current(): Promise<AppVersions> {
    const now = this.options.now ?? Date.now;
    if (this.value && now() - this.loadedAt < (this.options.ttlMs ?? VERSIONS_TTL_MS)) {
      return Promise.resolve(this.value);
    }
    if (!this.loading) {
      const loading = this.refresh(now, this.generation).finally(() => {
        if (this.loading === loading) this.loading = undefined;
      });
      this.loading = loading;
    }
    return this.loading;
  }

  /**
   * After a write of the table: the next request reads it again, also when a read started before
   * the write is still running (its result is not kept as fresh).
   */
  invalidate() {
    this.generation++;
    this.loadedAt = Number.NEGATIVE_INFINITY;
    this.loading = undefined;
  }

  private async refresh(now: () => number, generation: number): Promise<AppVersions> {
    let value: AppVersions;
    try {
      value = effectiveVersions(await this.load(), this.options.floor);
    } catch (err) {
      this.options.onError?.(err);
      value = this.value ?? { min: this.options.floor, latest: undefined };
    }
    if (generation === this.generation) {
      this.value = value;
      this.loadedAt = now();
    }
    return value;
  }
}
