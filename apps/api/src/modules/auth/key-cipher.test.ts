// Encryption of key copies (ADR-0042 п. 2): a copy opens only under its secret and row.
import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { KeyCipher } from "./db-keys.ts";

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
