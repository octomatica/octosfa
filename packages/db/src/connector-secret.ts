// The signing secret of the webhook of a project, sealed in `order_connector` (task O.8, RFC-7
// «Коннекторы», ADR-0134 п. 2): AES-256-GCM with the key of the environment `CONNECTOR_SECRET_KEY`
// (32 bytes), a random 12-byte nonce per seal and the client and project as additional data, so a
// box copied to another project does not open. The API seals (it generates the secret), the worker
// opens (it signs the requests). `secret_key_id` names the key that sealed a box: during a change
// of the key the previous one (`CONNECTOR_SECRET_KEY_PREVIOUS`) still opens the old boxes until
// they are sealed again (`reseal-connector-secrets`, docs/runbooks/connector-secret.md).
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** The keys of the environment: `current` seals and opens, `previous` only opens. */
export interface ConnectorSecretKeys {
  current: Buffer;
  previous?: Buffer | undefined;
}

export interface SealedSecret {
  keyId: string;
  nonce: Buffer;
  /** The encrypted secret followed by the GCM tag. */
  ciphertext: Buffer;
}

export interface SecretOwner {
  tenantId: string;
  projectId: string;
}

/** The variable is not 32 bytes in base64; the message never carries the value. */
export class ConnectorKeyError extends Error {}

/**
 * A key from its base64 form in the environment; empty — `undefined`. `name` is the variable, for
 * the message.
 */
export function parseConnectorKey(value: string | undefined, name: string): Buffer | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const text = value.trim();
  const key = Buffer.from(text, "base64");
  if (
    !/^[A-Za-z0-9+/]+={0,2}$/.test(text) ||
    key.length !== KEY_BYTES ||
    key.toString("base64") !== text
  ) {
    throw new ConnectorKeyError(`${name} must be 32 bytes in base64 (openssl rand -base64 32)`);
  }
  return key;
}

/** Names a key without revealing it: the first 8 hex characters of its SHA-256. */
export function connectorKeyId(key: Buffer): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 8);
}

const aad = (owner: SecretOwner) =>
  Buffer.from(`order_connector:${owner.tenantId}:${owner.projectId}`, "utf8");

export function sealSecret(
  keys: ConnectorSecretKeys,
  owner: SecretOwner,
  secret: string,
): SealedSecret {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keys.current, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad(owner));
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return { keyId: connectorKeyId(keys.current), nonce, ciphertext };
}

/** The box does not open: unknown key, another project, or changed bytes. */
export class SecretUnreadable extends Error {
  constructor(reason: "unknown_key" | "corrupt") {
    super(`webhook secret cannot be opened: ${reason}`);
  }
}

export function openSecret(
  keys: ConnectorSecretKeys,
  owner: SecretOwner,
  sealed: SealedSecret,
): string {
  const key = [keys.current, keys.previous].find(
    (k): k is Buffer => k !== undefined && connectorKeyId(k) === sealed.keyId,
  );
  if (!key) throw new SecretUnreadable("unknown_key");
  if (sealed.nonce.length !== NONCE_BYTES || sealed.ciphertext.length <= TAG_BYTES) {
    throw new SecretUnreadable("corrupt");
  }
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, sealed.nonce, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(aad(owner));
    decipher.setAuthTag(sealed.ciphertext.subarray(sealed.ciphertext.length - TAG_BYTES));
    const plain = Buffer.concat([
      decipher.update(sealed.ciphertext.subarray(0, sealed.ciphertext.length - TAG_BYTES)),
      decipher.final(),
    ]);
    return plain.toString("utf8");
  } catch {
    throw new SecretUnreadable("corrupt");
  }
}

/** Sealed with the current key already: nothing to do on a change of the key. */
export function isCurrent(keys: ConnectorSecretKeys, sealed: Pick<SealedSecret, "keyId">): boolean {
  return sealed.keyId === connectorKeyId(keys.current);
}
