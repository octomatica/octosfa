// Password hashing (ADR-0002): argon2id from node:crypto (Node ≥ 24.7, OpenSSL), stored in the
// PHC string format `$argon2id$v=19$m=…,t=…,p=…$<salt>$<hash>` (unpadded base64).
import { argon2, randomBytes, timingSafeEqual } from "node:crypto";

/** OWASP Password Storage Cheat Sheet, argon2id minimum: m=19 MiB, t=2, p=1. */
export const ARGON2_PARAMS = { memory: 19_456, passes: 2, parallelism: 1 } as const;
const TAG_LENGTH = 32;
const SALT_LENGTH = 16;

interface Params {
  memory: number;
  passes: number;
  parallelism: number;
}

function derive(password: string, salt: Buffer, params: Params, tagLength: number) {
  return new Promise<Buffer>((resolve, reject) => {
    argon2("argon2id", { message: password, nonce: salt, tagLength, ...params }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

const b64 = (buf: Buffer) => buf.toString("base64").replace(/=+$/, "");

export async function hashPassword(password: string, params: Params = ARGON2_PARAMS) {
  const salt = randomBytes(SALT_LENGTH);
  const hash = await derive(password, salt, params, TAG_LENGTH);
  const { memory: m, passes: t, parallelism: p } = params;
  return `$argon2id$v=19$m=${m},t=${t},p=${p}$${b64(salt)}$${b64(hash)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

/** False for a wrong password and for anything that is not an argon2id PHC string. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = PHC.exec(stored);
  if (!match) return false;
  const [, m, t, p, salt, hash] = match as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const expected = Buffer.from(hash, "base64");
  const params = { memory: Number(m), passes: Number(t), parallelism: Number(p) };
  const actual = await derive(password, Buffer.from(salt, "base64"), params, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Hash checked when the email is unknown or the account has no password, so that such a sign-in
 * takes as long as a wrong password (ADR-0002: the response must not reveal whether a user exists).
 */
let dummy: Promise<string> | undefined;
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(16).toString("hex"));
  return dummy;
}
