// Encryption of key copies and their hourly retention (ADR-0042 п. 2, 5): a copy opens only under
// its secret and row; a failed retention run is logged and reported, runs are never doubled, stop
// waits for the run in progress.
import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { KeyCipher } from "./db-keys.ts";
import { deleteExpiredCopies, startKeyCopyRetention } from "./retention.ts";

const logger = () => ({ info: vi.fn(), error: vi.fn() });

describe("KeyCipher", () => {
  const key = randomBytes(32);
  const dbId = randomUUID();
  const userId = randomUUID();

  test("a copy opens under its secret, database and user only", () => {
    const secret = randomBytes(32);
    const copy = new KeyCipher(secret).encrypt(key, dbId, userId);
    expect(copy.nonce).toHaveLength(12);
    expect(copy.ciphertext).toHaveLength(48);
    expect(new KeyCipher(secret).decrypt(copy, dbId, userId)).toEqual(key);
    expect(new KeyCipher(randomBytes(32)).decrypt(copy, dbId, userId)).toBeUndefined();
    expect(new KeyCipher(secret).decrypt(copy, randomUUID(), userId)).toBeUndefined();
    expect(new KeyCipher(secret).decrypt(copy, dbId, randomUUID())).toBeUndefined();
    const tampered = Buffer.from(copy.ciphertext);
    tampered[0] = (tampered[0] ?? 0) ^ 1;
    expect(
      new KeyCipher(secret).decrypt({ ...copy, ciphertext: tampered }, dbId, userId),
    ).toBeUndefined();
  });

  test("every save gets a new nonce", () => {
    const cipher = new KeyCipher(randomBytes(32));
    const one = cipher.encrypt(key, dbId, userId);
    const two = cipher.encrypt(key, dbId, userId);
    expect(one.nonce.equals(two.nonce)).toBe(false);
    expect(one.ciphertext.equals(two.ciphertext)).toBe(false);
  });

  test("the secret is 32 bytes", () => {
    expect(() => new KeyCipher(randomBytes(16))).toThrow("DB_KEY_SECRET must be 32 bytes");
  });
});

describe("retention run", () => {
  test("deleted copies are logged with their reasons; nothing deleted — no line", async () => {
    const log = logger();
    expect(
      await deleteExpiredCopies(
        { deleteExpired: async () => ({ stale: 2, deactivated: 1 }) },
        { logger: log },
      ),
    ).toBe(true);
    expect(log.info.mock.calls[0]?.[0]).toEqual({
      event: "auth.db_key_copies_deleted",
      stale: 2,
      deactivated: 1,
    });
    const quiet = logger();
    await deleteExpiredCopies(
      { deleteExpired: async () => ({ stale: 0, deactivated: 0 }) },
      { logger: quiet },
    );
    expect(quiet.info).not.toHaveBeenCalled();
  });

  test("a failure is logged and reported", async () => {
    const log = logger();
    const onError = vi.fn();
    const boom = new Error("boom");
    expect(
      await deleteExpiredCopies(
        {
          deleteExpired: async () => {
            throw boom;
          },
        },
        { logger: log, onError },
      ),
    ).toBe(false);
    expect(onError).toHaveBeenCalledWith(boom);
    expect(log.error.mock.calls[0]?.[0]).toMatchObject({ event: "auth.db_key_retention_failed" });
  });
});

describe("retention timer", () => {
  test("runs at start and every interval, never doubled; stop waits for the run", async () => {
    vi.useFakeTimers();
    try {
      let release: () => void = () => {};
      const deleteExpired = vi.fn(
        () =>
          new Promise<{ stale: number; deactivated: number }>((resolve) => {
            release = () => resolve({ stale: 0, deactivated: 0 });
          }),
      );
      const stop = startKeyCopyRetention({ deleteExpired }, { logger: logger(), intervalMs: 1000 });
      expect(deleteExpired).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3000); // the first run is still going
      expect(deleteExpired).toHaveBeenCalledTimes(1);
      release();
      await vi.advanceTimersByTimeAsync(1000);
      expect(deleteExpired).toHaveBeenCalledTimes(2);
      let stopped = false;
      const stopping = stop().then(() => {
        stopped = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(stopped).toBe(false);
      release();
      await stopping;
      await vi.advanceTimersByTimeAsync(5000);
      expect(deleteExpired).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
