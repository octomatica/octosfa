// The FCM client (task P.3, ADR-0117 п. 1–2) against a fake token endpoint and FCM: the signed
// JWT, the cached access token, the message on the wire, and how every answer is sorted.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type FakeFcm, fcmError, startFakeFcm } from "../../test/fcm.ts";
import { classify, createFcmClient, parseServiceAccount } from "./fcm.ts";
import { syncMessage } from "./message.ts";

let fake: FakeFcm;
beforeAll(async () => {
  fake = await startFakeFcm();
});
afterAll(async () => {
  await fake?.stop();
});
beforeEach(() => fake.reset());

const message = syncMessage({
  tenantId: "t",
  projectId: "p",
  outboxId: "1",
  kind: "sync",
  entityId: null,
  userId: "u",
  createdAt: "2026-10-24T10:00:00.000Z",
});

describe("parseServiceAccount", () => {
  test("the fields of the key; the token endpoint of Google by default", () => {
    const account = parseServiceAccount(fake.json);
    expect(account).toMatchObject({
      projectId: "sfa-test",
      clientEmail: "push@sfa-test.iam.gserviceaccount.com",
      tokenUri: `${fake.url}/token`,
    });
    const { token_uri: _, ...rest } = JSON.parse(fake.json);
    expect(parseServiceAccount(JSON.stringify(rest))).toMatchObject({
      tokenUri: "https://oauth2.googleapis.com/token",
    });
  });

  test("anything else is one problem without the value", () => {
    const valid = JSON.parse(fake.json);
    for (const json of [
      "secret-not-json",
      "null",
      JSON.stringify({ ...valid, project_id: undefined }),
      JSON.stringify({ ...valid, project_id: "Bad Project" }),
      JSON.stringify({ ...valid, client_email: "" }),
      JSON.stringify({ ...valid, private_key: "-----BEGIN PRIVATE KEY-----\nsecret\n" }),
      JSON.stringify({ ...valid, token_uri: "ftp://x" }),
    ]) {
      const problem = parseServiceAccount(json);
      expect(typeof problem).toBe("string");
      expect(problem).not.toContain("secret");
    }
  });
});

describe("send", () => {
  test("a message with the token, a signed JWT exchanged once for an access token", async () => {
    const fcm = createFcmClient(fake.account, { endpoint: fake.url });
    const before = fake.tokensIssued;
    expect(await fcm.send("device-token-1", message)).toEqual({ outcome: "sent" });
    expect(await fcm.send("device-token-2", message)).toEqual({ outcome: "sent" });
    expect(fake.tokensIssued - before).toBe(1);
    expect(fake.requests).toHaveLength(2);
    expect(fake.requests[0]).toMatchObject({
      token: "device-token-1",
      authorization: expect.stringMatching(/^Bearer access-\d+$/),
      message: {
        token: "device-token-1",
        data: { type: "sync", project_id: "p" },
        android: { priority: "NORMAL", ttl: expect.stringMatching(/^\d+s$/) },
        apns: {
          headers: { "apns-push-type": "background", "apns-priority": "5" },
          payload: { aps: { "content-available": 1 } },
        },
      },
    });
  });

  test("an expired access token is replaced; a 401 gets one more try with a new one", async () => {
    let clock = Date.now();
    const fcm = createFcmClient(fake.account, { endpoint: fake.url, now: () => clock });
    const before = fake.tokensIssued;
    await fcm.send("t1", message);
    clock += 3_600_000;
    await fcm.send("t1", message);
    expect(fake.tokensIssued - before).toBe(2);
    fake.answer("t2", fcmError(401, "UNAUTHENTICATED"));
    expect(await fcm.send("t2", message)).toEqual({ outcome: "sent" });
    expect(fake.tokensIssued - before).toBe(3);
    fake.answer("t3", fcmError(401, "UNAUTHENTICATED"), fcmError(401, "UNAUTHENTICATED"));
    expect(await fcm.send("t3", message)).toEqual({ outcome: "auth", code: "UNAUTHENTICATED" });
  });

  test("the token endpoint: a refused key is an alert, an outage a retry", async () => {
    const fcm = createFcmClient(fake.account, { endpoint: fake.url });
    fake.answerToken({ status: 400, body: { error: "invalid_grant" } });
    expect(await fcm.send("t", message)).toEqual({ outcome: "auth", code: "invalid_grant" });
    fake.answerToken({ status: 503 });
    expect(await fcm.send("t", message)).toEqual({ outcome: "retry", code: "TOKEN_HTTP_503" });
    fake.answerToken({ status: 200, body: {} });
    expect(await fcm.send("t", message)).toEqual({ outcome: "auth", code: "TOKEN_HTTP_200" });
    expect(fake.requests).toHaveLength(0);
    expect(await fcm.send("t", message)).toEqual({ outcome: "sent" });
  });

  test("a network error or a timeout is a retry", async () => {
    const down = createFcmClient(fake.account, { endpoint: "http://127.0.0.1:9" });
    expect(await down.send("t", message)).toMatchObject({ outcome: "retry" });
    const slow = createFcmClient(fake.account, {
      endpoint: fake.url,
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        if (String(input).endsWith("/token")) return fetch(input, init);
        throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
      }) as typeof fetch,
    });
    expect(await slow.send("t", message)).toEqual({ outcome: "retry", code: "TIMEOUT" });
    const tokenDown = createFcmClient(
      { ...fake.account, tokenUri: "http://127.0.0.1:9/token" },
      { endpoint: fake.url },
    );
    expect(await tokenDown.send("t", message)).toMatchObject({ outcome: "retry" });
  });
});

describe("classify", () => {
  const headers = (h: Record<string, string> = {}) => new Headers(h);
  const sort = (a: ReturnType<typeof fcmError>, h?: Record<string, string>) =>
    classify(a.status, a.body, headers(h));

  test("a gone or invalid token is cleared", () => {
    expect(sort(fcmError(404, "NOT_FOUND", "UNREGISTERED"))).toEqual({
      outcome: "unregistered",
      code: "UNREGISTERED",
    });
    // A bare 404 (a proxy, a wrong address) clears nothing.
    expect(classify(404, {}, headers())).toEqual({ outcome: "invalid", code: "HTTP_404" });
    expect(sort(fcmError(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT", "message.token"))).toEqual({
      outcome: "unregistered",
      code: "INVALID_ARGUMENT",
    });
  });

  test("a message FCM refuses is ours to fix", () => {
    expect(
      sort(fcmError(400, "INVALID_ARGUMENT", "INVALID_ARGUMENT", "message.data[0].value")),
    ).toEqual({ outcome: "invalid", code: "INVALID_ARGUMENT" });
    expect(classify(413, "not json", headers())).toEqual({ outcome: "invalid", code: "HTTP_413" });
  });

  test("a wrong key is an alert; a token of another project is skipped; neither clears tokens", () => {
    expect(sort(fcmError(403, "PERMISSION_DENIED", "SENDER_ID_MISMATCH"))).toEqual({
      outcome: "invalid",
      code: "SENDER_ID_MISMATCH",
    });
    expect(sort(fcmError(403, "PERMISSION_DENIED"))).toEqual({
      outcome: "auth",
      code: "PERMISSION_DENIED",
    });
    expect(sort(fcmError(401, "UNAUTHENTICATED", "THIRD_PARTY_AUTH_ERROR"))).toEqual({
      outcome: "auth",
      code: "UNAUTHENTICATED",
    });
  });

  test("429 and 5xx are retried, after Retry-After when given", () => {
    expect(
      sort(fcmError(429, "RESOURCE_EXHAUSTED", "QUOTA_EXCEEDED"), { "retry-after": "30" }),
    ).toEqual({ outcome: "retry", code: "QUOTA_EXCEEDED", retryAfterMs: 30_000 });
    expect(sort(fcmError(503, "UNAVAILABLE", "UNAVAILABLE"))).toEqual({
      outcome: "retry",
      code: "UNAVAILABLE",
    });
    const at = new Date(Date.now() + 60_000).toUTCString();
    const dated = sort(fcmError(500, "INTERNAL", "INTERNAL"), { "retry-after": at });
    expect(dated).toMatchObject({ outcome: "retry", code: "INTERNAL" });
    expect((dated as { retryAfterMs: number }).retryAfterMs).toBeGreaterThan(50_000);
    expect(sort(fcmError(502, "BAD_GATEWAY"), { "retry-after": "soon" })).toEqual({
      outcome: "retry",
      code: "BAD_GATEWAY",
    });
  });
});
