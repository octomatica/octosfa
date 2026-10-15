// Access JWT: 15-minute lifetime, signature, audience (S0-U1, S0-U3); refresh token format.
import { SignJWT, UnsecuredJWT } from "jose";
import { expect, test } from "vitest";
import { testSecret } from "../../../test/secrets.ts";
import type { CurrentUser } from "./roles.ts";
import { AccessTokens, newRefreshToken, refreshTokenHash } from "./tokens.ts";

const SECRET = testSecret("jwt");
const TTL = 15 * 60;
const user: CurrentUser = {
  id: "0a000000-0000-4000-8000-000000000003",
  sessionId: "0a000000-0000-4000-8000-000000000006",
  app: "mobile",
  isPlatformAdmin: false,
  memberships: [
    {
      tenantId: "0a000000-0000-4000-8000-000000000001",
      projectId: "0a000000-0000-4000-8000-000000000002",
      role: "field_worker",
    },
  ],
};

function clock(start = new Date("2026-10-15T08:00:00Z")) {
  let now = start;
  return {
    now: () => now,
    advance: (seconds: number) => {
      now = new Date(now.getTime() + seconds * 1000);
    },
  };
}

test("a token verifies to the same user until 15 minutes pass, then never", async () => {
  const c = clock();
  const tokens = new AccessTokens(SECRET, TTL, c.now);
  const token = await tokens.issue(user);
  expect(await tokens.verify(token, "mobile")).toEqual(user);
  c.advance(TTL - 1);
  expect(await tokens.verify(token, "mobile")).toEqual(user);
  c.advance(1);
  expect(await tokens.verify(token, "mobile")).toBeUndefined();
});

test("payload carries exp = iat + 15 min", async () => {
  const tokens = new AccessTokens(SECRET, TTL, clock().now);
  const [, payload] = (await tokens.issue(user)).split(".");
  const claims = JSON.parse(Buffer.from(payload ?? "", "base64url").toString());
  expect(claims.exp - claims.iat).toBe(TTL);
  expect(claims).toMatchObject({ iss: "octosfa", aud: "mobile", sub: user.id });
});

test("a token of another app, another key, altered or unsigned is rejected", async () => {
  const c = clock();
  const tokens = new AccessTokens(SECRET, TTL, c.now);
  const token = await tokens.issue(user);
  expect(await tokens.verify(token, "admin")).toBeUndefined();

  const other = new AccessTokens(testSecret("other"), TTL, c.now);
  expect(await other.verify(token, "mobile")).toBeUndefined();

  const [h, p, s] = token.split(".");
  const forged = Buffer.from(
    JSON.stringify({ ...JSON.parse(Buffer.from(p ?? "", "base64url").toString()), pa: true }),
  ).toString("base64url");
  expect(await tokens.verify(`${h}.${forged}.${s}`, "mobile")).toBeUndefined();

  const unsigned = new UnsecuredJWT({ sid: user.sessionId, pa: true, m: [] })
    .setIssuer("octosfa")
    .setAudience("mobile")
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime("10m")
    .encode();
  expect(await tokens.verify(unsigned, "mobile")).toBeUndefined();
  expect(await tokens.verify("not-a-jwt", "mobile")).toBeUndefined();
});

test("a correctly signed token with unexpected claims is rejected", async () => {
  const c = clock();
  const tokens = new AccessTokens(SECRET, TTL, c.now);
  const iat = Math.floor(c.now().getTime() / 1000);
  const odd = await new SignJWT({ sid: "not-a-uuid", pa: false, m: [] })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("octosfa")
    .setAudience("mobile")
    .setSubject(user.id)
    .setIssuedAt(iat)
    .setExpirationTime(iat + 60)
    .sign(new TextEncoder().encode(SECRET));
  expect(await tokens.verify(odd, "mobile")).toBeUndefined();
});

test("refresh tokens are 256-bit random; only a SHA-256 digest is stored", () => {
  const a = newRefreshToken();
  expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(newRefreshToken()).not.toBe(a);
  expect(refreshTokenHash(a)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(refreshTokenHash(a)).toBe(refreshTokenHash(a));
  expect(refreshTokenHash(a)).not.toContain(a);
});
