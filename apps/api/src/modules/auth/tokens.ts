// Access JWT and refresh tokens (RFC-1 «Аутентификация», ADR-0002).
import { createHash, randomBytes } from "node:crypto";
import { errors, jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import type { App, CurrentUser } from "./roles.ts";

const ISSUER = "octosfa";
const ALG = "HS256";

/** Claims of the access token. Memberships travel in the token: no lookup per request. */
const Claims = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
  aud: z.enum(["mobile", "admin"]),
  pa: z.boolean(),
  m: z.array(
    z.object({
      t: z.uuid(),
      p: z.uuid(),
      r: z.enum(["project_admin", "observer", "supervisor", "field_worker"]),
    }),
  ),
  /** ADR-0038: end of the upload window of a deactivated user (seconds); the token is outbox-only. */
  up: z.number().int().optional(),
});

export class AccessTokens {
  readonly #key: Uint8Array;

  readonly ttlSeconds: number;
  private readonly now: () => Date;

  constructor(secret: string, ttlSeconds: number, now: () => Date) {
    this.#key = new TextEncoder().encode(secret);
    this.ttlSeconds = ttlSeconds;
    this.now = now;
  }

  /** Seconds the token for `user` lives: the TTL, or less up to the end of its upload window. */
  lifetime(user: CurrentUser): number {
    if (!user.uploadUntil) return this.ttlSeconds;
    const left = Math.floor((user.uploadUntil.getTime() - this.now().getTime()) / 1000);
    return Math.max(0, Math.min(this.ttlSeconds, left));
  }

  issue(user: CurrentUser): Promise<string> {
    const iat = Math.floor(this.now().getTime() / 1000);
    const up = user.uploadUntil ? Math.floor(user.uploadUntil.getTime() / 1000) : undefined;
    return new SignJWT({
      sid: user.sessionId,
      pa: user.isPlatformAdmin,
      m: user.memberships.map((m) => ({ t: m.tenantId, p: m.projectId, r: m.role })),
      ...(up === undefined ? {} : { up }),
    })
      .setProtectedHeader({ alg: ALG, typ: "JWT" })
      .setIssuer(ISSUER)
      .setAudience(user.app)
      .setSubject(user.id)
      .setIssuedAt(iat)
      .setExpirationTime(iat + this.lifetime(user))
      .sign(this.#key);
  }

  /** The user of a valid token for `app`; undefined if expired, forged, malformed or for another app. */
  async verify(token: string, app: App): Promise<CurrentUser | undefined> {
    return (await this.verifyUntil(token, app))?.user;
  }

  /** `verify` with the expiry of the token: a WebSocket closes then (ADR-0103). */
  async verifyUntil(
    token: string,
    app: App,
  ): Promise<{ user: CurrentUser; expiresAt: Date } | undefined> {
    try {
      const { payload } = await jwtVerify(token, this.#key, {
        algorithms: [ALG],
        issuer: ISSUER,
        audience: app,
        currentDate: this.now(),
        clockTolerance: 0,
        requiredClaims: ["exp", "iat", "sub"],
      });
      const claims = Claims.parse(payload);
      const user: CurrentUser = {
        id: claims.sub,
        sessionId: claims.sid,
        app: claims.aud,
        isPlatformAdmin: claims.pa,
        memberships: claims.m.map((m) => ({ tenantId: m.t, projectId: m.p, role: m.r })),
        ...(claims.up === undefined ? {} : { uploadUntil: new Date(claims.up * 1000) }),
      };
      return { user, expiresAt: new Date((payload.exp ?? 0) * 1000) };
    } catch (err) {
      if (err instanceof errors.JOSEError || err instanceof z.ZodError) return undefined;
      throw err;
    }
  }
}

/** Opaque refresh token: 256 random bits, base64url. */
export function newRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Only this digest is stored. The token is random, so a fast hash is enough. */
export function refreshTokenHash(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}
