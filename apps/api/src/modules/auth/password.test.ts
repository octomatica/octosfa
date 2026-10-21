// Password hashing: argon2id in PHC format (ADR-0002, S0-U1).
import { expect, test } from "vitest";
import {
  ARGON2_PARAMS,
  dummyHash,
  GENERATED_PASSWORD_LENGTH,
  generatePassword,
  hashPassword,
  MIN_PASSWORD_LENGTH,
  PASSWORD_ALPHABET,
  verifyPassword,
} from "./password.ts";

// Cheap parameters keep the suite fast; the format and the check are the same.
const FAST = { memory: 1024, passes: 1, parallelism: 1 };

test("hash is argon2id PHC with the OWASP parameters and a random salt", async () => {
  const a = await hashPassword("correct horse");
  const b = await hashPassword("correct horse");
  const { memory, passes, parallelism } = ARGON2_PARAMS;
  expect(a).toMatch(
    new RegExp(
      `^\\$argon2id\\$v=19\\$m=${memory},t=${passes},p=${parallelism}\\$[A-Za-z0-9+/]{22}\\$[A-Za-z0-9+/]{43}$`,
    ),
  );
  expect(a).not.toBe(b);
  expect(a).not.toContain("correct horse");
});

test("verify accepts the password and rejects any other", async () => {
  const hash = await hashPassword("pässwörd 🔑", FAST);
  expect(await verifyPassword("pässwörd 🔑", hash)).toBe(true);
  expect(await verifyPassword("pässwörd", hash)).toBe(false);
  expect(await verifyPassword("", hash)).toBe(false);
});

test("verify reads the parameters from the hash", async () => {
  const hash = await hashPassword("pw", { memory: 2048, passes: 3, parallelism: 2 });
  expect(hash).toContain("m=2048,t=3,p=2");
  expect(await verifyPassword("pw", hash)).toBe(true);
});

test("anything that is not an argon2id PHC string never verifies", async () => {
  const hash = await hashPassword("pw", FAST);
  for (const stored of [
    "",
    "pw",
    hash.replace("argon2id", "argon2i"),
    `${hash}$x`,
    "$argon2id$v=19$m=1,t=1,p=1$$",
  ]) {
    expect(await verifyPassword("pw", stored)).toBe(false);
  }
});

test("dummy hash is a valid hash of an unknown password, computed once", async () => {
  const first = dummyHash();
  expect(dummyHash()).toBe(first);
  expect(await first).toMatch(/^\$argon2id\$/);
  expect(await verifyPassword("", await first)).toBe(false);
});

test("ADR-0051 п. 3: generated password — 12 characters without look-alikes, different each time", () => {
  const passwords = Array.from({ length: 200 }, generatePassword);
  for (const password of passwords) {
    expect(password).toHaveLength(GENERATED_PASSWORD_LENGTH);
    expect(password).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{12}$/);
    expect(password).not.toMatch(/[0Oo1lI]/);
  }
  expect(new Set(passwords).size).toBe(passwords.length);
  expect(PASSWORD_ALPHABET).toHaveLength(56);
  expect(new Set(PASSWORD_ALPHABET).size).toBe(56);
  // Every character of the alphabet turns up: the generator is not stuck on a part of it.
  expect(new Set(passwords.join("")).size).toBe(56);
  expect(MIN_PASSWORD_LENGTH).toBe(10);
});
