// Firebase Cloud Messaging HTTP v1 (ADR-0116 п. 1, 5; ADR-0117 п. 1–2): one POST per token with an
// OAuth access token of the service account. The token comes from Google's token endpoint for a
// JWT signed with the account's key (RFC 7523), cached until shortly before it expires — what
// google-auth-library does for a service account, without its dependencies. Answers are sorted
// into what the sender does with them; tokens and texts are never logged or put into errors.
import { createPrivateKey, createSign, type KeyObject } from "node:crypto";

/** The fields of the service account JSON the sender uses (Firebase → Service accounts). */
export interface FcmServiceAccount {
  projectId: string;
  clientEmail: string;
  /** Secret: never printed. */
  privateKey: KeyObject;
  /** Google's token endpoint; tests point it to a fake. */
  tokenUri: string;
}

export const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";
export const FCM_ENDPOINT = "https://fcm.googleapis.com";

/**
 * Parses `FCM_SERVICE_ACCOUNT_JSON`. Returns a problem without the value when it is not a service
 * account key.
 */
export function parseServiceAccount(json: string): FcmServiceAccount | string {
  const problem =
    "FCM_SERVICE_ACCOUNT_JSON must be the JSON key of a service account (project_id, client_email, private_key)";
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return problem;
  }
  if (typeof raw !== "object" || raw === null) return problem;
  const { project_id, client_email, private_key, token_uri } = raw as Record<string, unknown>;
  if (
    typeof project_id !== "string" ||
    !/^[a-z0-9-]{1,64}$/.test(project_id) ||
    typeof client_email !== "string" ||
    client_email === "" ||
    typeof private_key !== "string"
  ) {
    return problem;
  }
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(private_key);
  } catch {
    return problem;
  }
  if (token_uri !== undefined) {
    if (typeof token_uri !== "string" || !/^https?:\/\//.test(token_uri)) return problem;
  }
  return {
    projectId: project_id,
    clientEmail: client_email,
    privateKey,
    tokenUri: (token_uri as string | undefined) ?? DEFAULT_TOKEN_URI,
  };
}

/** An FCM v1 `Message` without the token: what the composer builds for one device. */
export interface FcmMessage {
  /** Values are strings, as FCM requires. */
  data: Record<string, string>;
  notification?: { title: string; body: string };
  android?: Record<string, unknown>;
  apns?: Record<string, unknown>;
}

/** What the sender does with an answer of FCM. */
export type SendResult =
  | { outcome: "sent" }
  /** The token is gone or invalid: clear it, do not retry. */
  | { outcome: "unregistered"; code: string }
  /** 429, 5xx, network: retry later, after `retryAfterMs` when FCM said so. */
  | { outcome: "retry"; code: string; retryAfterMs?: number }
  /** The key or the project is wrong (401, 403, the token endpoint refused): an alert, no retry. */
  | { outcome: "auth"; code: string }
  /** FCM refused the message itself (our bug): an error, no retry. */
  | { outcome: "invalid"; code: string };

export interface FcmClient {
  send(token: string, message: FcmMessage): Promise<SendResult>;
}

export interface FcmClientOptions {
  /** Base URL of the FCM API; tests point it to a fake. */
  endpoint?: string;
  fetch?: typeof fetch;
  now?: () => number;
  /** Per request. */
  timeoutMs?: number;
}

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** Error of the token endpoint: the key or the account is wrong, or the endpoint is down. */
class TokenError extends Error {
  readonly result: SendResult;
  constructor(result: SendResult) {
    super(`fcm access token: ${result.outcome} ${"code" in result ? result.code : ""}`);
    this.result = result;
  }
}

export function createFcmClient(
  account: FcmServiceAccount,
  options: FcmClientOptions = {},
): FcmClient {
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const url = `${options.endpoint ?? FCM_ENDPOINT}/v1/projects/${account.projectId}/messages:send`;
  let cached: { token: string; expiresAt: number } | undefined;
  let pending: Promise<string> | undefined;

  async function fetchAccessToken(): Promise<string> {
    const iat = Math.floor(now() / 1000);
    const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const claims = base64url(
      JSON.stringify({
        iss: account.clientEmail,
        scope: FCM_SCOPE,
        aud: account.tokenUri,
        iat,
        exp: iat + 3600,
      }),
    );
    const signature = createSign("RSA-SHA256")
      .update(`${header}.${claims}`)
      .sign(account.privateKey)
      .toString("base64url");
    let response: Response;
    try {
      response = await doFetch(account.tokenUri, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: `${header}.${claims}.${signature}`,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new TokenError({ outcome: "retry", code: networkCode(err) });
    }
    if (response.status === 429 || response.status >= 500) {
      throw new TokenError({ outcome: "retry", code: `TOKEN_HTTP_${response.status}` });
    }
    const body = (await response.json().catch(() => ({}))) as {
      access_token?: unknown;
      expires_in?: unknown;
      error?: unknown;
    };
    if (!response.ok || typeof body.access_token !== "string") {
      // invalid_grant (a deleted or disabled key, a wrong clock), unauthorized_client, …
      const code = typeof body.error === "string" ? body.error : `TOKEN_HTTP_${response.status}`;
      throw new TokenError({ outcome: "auth", code });
    }
    const expiresIn = typeof body.expires_in === "number" ? body.expires_in : 3600;
    // A minute early: a token never expires between the check and FCM.
    cached = { token: body.access_token, expiresAt: now() + (expiresIn - 60) * 1000 };
    return body.access_token;
  }

  function accessToken(): Promise<string> {
    if (cached && cached.expiresAt > now()) return Promise.resolve(cached.token);
    pending ??= fetchAccessToken().finally(() => {
      pending = undefined;
    });
    return pending;
  }

  async function post(token: string, message: FcmMessage): Promise<SendResult> {
    let access: string;
    try {
      access = await accessToken();
    } catch (err) {
      if (err instanceof TokenError) return err.result;
      throw err;
    }
    let response: Response;
    try {
      response = await doFetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
        body: JSON.stringify({ message: { ...message, token } }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      return { outcome: "retry", code: networkCode(err) };
    }
    if (response.ok) {
      await response.body?.cancel();
      return { outcome: "sent" };
    }
    if (response.status === 401) cached = undefined;
    return classify(response.status, await response.json().catch(() => ({})), response.headers);
  }

  return {
    async send(token, message) {
      const result = await post(token, message);
      // An access token revoked or expired early: one more try with a fresh one.
      if (result.outcome === "auth" && result.code === "UNAUTHENTICATED") {
        return post(token, message);
      }
      return result;
    },
  };
}

interface FcmErrorBody {
  error?: {
    status?: string;
    details?: { "@type"?: string; errorCode?: string; fieldViolations?: { field?: string }[] }[];
  };
}

/** Sorts an error answer of FCM v1 (firebase.google.com/docs/reference/fcm/rest/v1/ErrorCode). */
export function classify(status: number, body: unknown, headers: Headers): SendResult {
  const error = (body as FcmErrorBody).error;
  const details = Array.isArray(error?.details) ? error.details : [];
  const fcmCode = details.find((d) => typeof d.errorCode === "string")?.errorCode;
  const code = fcmCode ?? error?.status ?? `HTTP_${status}`;
  // Only FCM's own code clears a token: a bare 404 may come from a proxy or a wrong address.
  if (code === "UNREGISTERED") return { outcome: "unregistered", code };
  if (status === 400) {
    // INVALID_ARGUMENT names the field: a bad token is the device's, anything else is ours.
    const badToken = details.some((d) =>
      d.fieldViolations?.some((v) => v.field === "message.token"),
    );
    return badToken ? { outcome: "unregistered", code } : { outcome: "invalid", code };
  }
  // SENDER_ID_MISMATCH: this token belongs to another Firebase project (another build of the app).
  // Not the key's fault and not a reason to clear the token (with a key of the wrong project every
  // token would get it): the device is skipped and the error reported, the others are sent.
  if (code === "SENDER_ID_MISMATCH") return { outcome: "invalid", code };
  if (status === 401 || status === 403) {
    return { outcome: "auth", code: status === 401 ? "UNAUTHENTICATED" : code };
  }
  if (status === 429 || status >= 500) {
    const retryAfterMs = retryAfter(headers.get("retry-after"));
    return retryAfterMs === undefined
      ? { outcome: "retry", code }
      : { outcome: "retry", code, retryAfterMs };
  }
  return { outcome: "invalid", code };
}

/** `Retry-After` in seconds or as a date. */
function retryAfter(value: string | null): number | undefined {
  if (value === null) return undefined;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now());
}

function networkCode(err: unknown): string {
  if (err instanceof Error && err.name === "TimeoutError") return "TIMEOUT";
  const cause = (err as { cause?: { code?: unknown } }).cause;
  return typeof cause?.code === "string" ? cause.code : "NETWORK";
}
