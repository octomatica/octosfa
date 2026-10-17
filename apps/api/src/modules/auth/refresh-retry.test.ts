// ADR-0014: a retry of a used refresh token after a lost reply is forgiven within the window;
// every other reuse still follows ADR-0002. HTTP against a migrated Postgres (Testcontainers),
// with the movable API clock of the harness.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import { refreshTokenHash } from "./tokens.ts";

const MOBILE = `${SURFACES.mobile.prefix}/auth`;
const ADMIN = `${SURFACES.admin.prefix}/auth`;
const DAY = 24 * 60 * 60;

/** Every token that went over the wire: none may reach the log. */
const secrets = new Set<string>([PASSWORD]);

function client(h: Harness) {
  const remember = (body: Record<string, unknown>) => {
    for (const key of ["access_token", "refresh_token"]) {
      const value = body[key];
      if (typeof value === "string") secrets.add(value);
    }
    return body;
  };
  const cookieOf = (header: unknown) => {
    const value = /^sfa_admin_refresh=([^;]*)/.exec(String(header ?? ""))?.[1];
    if (value) secrets.add(value);
    return value;
  };
  return {
    async mobileLogin(deviceId: string, email: string = USERS.fieldWorker.email) {
      const res = await h.app.inject({
        method: "POST",
        url: `${MOBILE}/login`,
        payload: { email, password: PASSWORD, device: { ...DEVICE, device_id: deviceId } },
      });
      expect(res.statusCode).toBe(200);
      return remember(res.json()).refresh_token as string;
    },
    async mobileRefresh(token: string) {
      const res = await h.app.inject({
        method: "POST",
        url: `${MOBILE}/refresh`,
        payload: { refresh_token: token },
      });
      const body = remember(res.json());
      return { status: res.statusCode, token: body.refresh_token as string | undefined };
    },
    async adminLogin(email: string = USERS.observer.email) {
      const res = await h.app.inject({
        method: "POST",
        url: `${ADMIN}/login`,
        payload: { email, password: PASSWORD },
      });
      expect(res.statusCode).toBe(200);
      remember(res.json());
      return cookieOf(res.headers["set-cookie"]) as string;
    },
    async adminRefresh(cookie: string) {
      const res = await h.app.inject({
        method: "POST",
        url: `${ADMIN}/refresh`,
        headers: { cookie: `sfa_admin_refresh=${cookie}` },
      });
      remember(res.json());
      const next = res.statusCode === 200 ? cookieOf(res.headers["set-cookie"]) : undefined;
      return { status: res.statusCode, cookie: next };
    },
    async adminLogout(cookie: string) {
      const res = await h.app.inject({
        method: "POST",
        url: `${ADMIN}/logout`,
        headers: { cookie: `sfa_admin_refresh=${cookie}` },
      });
      return { status: res.statusCode };
    },
  };
}

interface TokenRow {
  id: string;
  session_id: string;
  parent_id: string | null;
  used_at: Date | null;
  voided_at: Date | null;
  revoked_at: Date | null;
}

async function tokenRow(h: Harness, token: string): Promise<TokenRow> {
  const [row] = await query<TokenRow>(
    h.db.ownerUrl,
    `SELECT t.id, t.session_id, t.parent_id, t.used_at, t.voided_at, s.revoked_at
       FROM refresh_token t JOIN auth_session s ON s.id = t.session_id
      WHERE t.token_hash = $1`,
    [refreshTokenHash(token)],
  );
  if (!row) throw new Error("token not found");
  return row;
}

/** Live tokens (neither used nor voided) of live sessions in the token's session. */
async function liveTokens(h: Harness, token: string): Promise<number> {
  const [row] = await query<{ n: number }>(
    h.db.ownerUrl,
    `SELECT count(*)::int AS n FROM refresh_token t JOIN auth_session s ON s.id = t.session_id
      WHERE t.session_id = (SELECT session_id FROM refresh_token WHERE token_hash = $1)
        AND t.used_at IS NULL AND t.voided_at IS NULL AND s.revoked_at IS NULL`,
    [refreshTokenHash(token)],
  );
  return row?.n ?? -1;
}

/** Unused, unvoided tokens of the session, revoked or not: more than one means the chain forked. */
async function unspentTokens(h: Harness, token: string): Promise<number> {
  const [row] = await query<{ n: number }>(
    h.db.ownerUrl,
    `SELECT count(*)::int AS n FROM refresh_token
      WHERE session_id = (SELECT session_id FROM refresh_token WHERE token_hash = $1)
        AND used_at IS NULL AND voided_at IS NULL`,
    [refreshTokenHash(token)],
  );
  return row?.n ?? -1;
}

function events(h: Harness, event: string, sessionId: string) {
  return h.sink.lines.filter((l) => l.event === event && l.session_id === sessionId);
}

describe("retry window 24 h (default)", () => {
  let h: Harness;
  let c: ReturnType<typeof client>;
  beforeAll(async () => {
    h = await harness();
    c = client(h);
  });
  afterAll(() => h.close());

  test("a retry of R1 whose reply R2 was lost gets a new pair; R2 is voided; an event is logged", async () => {
    const r1 = await c.mobileLogin("retry-in-window");
    const lost = await c.mobileRefresh(r1);
    expect(lost.status).toBe(200);
    h.advance(3600); // the network comes back an hour later

    const retry = await c.mobileRefresh(r1);
    expect(retry.status).toBe(200);
    const r3 = retry.token as string;
    expect(r3).not.toBe(lost.token);

    const [x, head, issued] = await Promise.all([
      tokenRow(h, r1),
      tokenRow(h, lost.token as string),
      tokenRow(h, r3),
    ]);
    expect(head).toMatchObject({ parent_id: x.id, used_at: null, voided_at: expect.any(Date) });
    expect(issued).toMatchObject({ parent_id: x.id, used_at: null, voided_at: null });
    expect(issued.revoked_at).toBeNull();

    const [event] = events(h, "auth.refresh_retry", x.session_id);
    expect(event).toMatchObject({
      level: 40,
      app: "mobile",
      user_id: USERS.fieldWorker.id,
      device: expect.any(String),
    });
    expect(events(h, "auth.refresh_token_reuse", x.session_id)).toEqual([]);

    // The chain goes on from the new token.
    expect((await c.mobileRefresh(r3)).status).toBe(200);
  });

  test("two lost replies in a row are both forgiven", async () => {
    const r1 = await c.mobileLogin("retry-twice");
    expect((await c.mobileRefresh(r1)).status).toBe(200); // R2 lost
    h.advance(60);
    expect((await c.mobileRefresh(r1)).status).toBe(200); // R3 lost
    h.advance(60);
    const third = await c.mobileRefresh(r1);
    expect(third.status).toBe(200);
    expect(await liveTokens(h, r1)).toBe(1);
    expect((await c.mobileRefresh(third.token as string)).status).toBe(200);
    const { session_id } = await tokenRow(h, r1);
    expect(events(h, "auth.refresh_retry", session_id)).toHaveLength(2);
  });

  test("window boundary: exactly 24 h after the first use is forgiven, one second later is not", async () => {
    const onTime = await c.mobileLogin("boundary-on-time");
    expect((await c.mobileRefresh(onTime)).status).toBe(200);
    const late = await c.mobileLogin("boundary-late");
    expect((await c.mobileRefresh(late)).status).toBe(200);

    h.advance(DAY);
    expect((await c.mobileRefresh(onTime)).status).toBe(200);
    // A second retry is measured from the first use too: now outside the window.
    h.advance(1);
    expect((await c.mobileRefresh(onTime)).status).toBe(401);
    expect((await c.mobileRefresh(late)).status).toBe(401);
    expect(await tokenRow(h, late)).toMatchObject({ revoked_at: expect.any(Date) });
  });

  test("after the window the reuse rule of ADR-0002 applies: sessions revoked, head unusable", async () => {
    const r1 = await c.mobileLogin("after-window");
    const r2 = (await c.mobileRefresh(r1)).token as string;
    h.advance(DAY + 1);
    expect((await c.mobileRefresh(r1)).status).toBe(401);
    const x = await tokenRow(h, r1);
    expect(x.revoked_at).toEqual(expect.any(Date));
    expect(events(h, "auth.refresh_token_reuse", x.session_id)).toHaveLength(1);
    expect(await tokenRow(h, r2)).toMatchObject({ voided_at: null });
    expect((await c.mobileRefresh(r2)).status).toBe(401);
  });

  test("a retry after the head was used is reuse", async () => {
    const r1 = await c.mobileLogin("head-used");
    const r2 = (await c.mobileRefresh(r1)).token as string;
    const r3 = (await c.mobileRefresh(r2)).token as string;
    expect((await c.mobileRefresh(r1)).status).toBe(401);
    expect((await c.mobileRefresh(r3)).status).toBe(401);
    const { session_id } = await tokenRow(h, r1);
    expect(events(h, "auth.refresh_retry", session_id)).toEqual([]);
  });

  test("a voided token presented later is reuse: the session is revoked", async () => {
    const r1 = await c.mobileLogin("voided");
    const r2 = (await c.mobileRefresh(r1)).token as string;
    const r3 = (await c.mobileRefresh(r1)).token as string; // forgiven, R2 voided
    expect((await c.mobileRefresh(r2)).status).toBe(401);
    const x = await tokenRow(h, r1);
    expect(x.revoked_at).toEqual(expect.any(Date));
    expect(events(h, "auth.refresh_token_reuse", x.session_id)).toHaveLength(1);
    expect((await c.mobileRefresh(r3)).status).toBe(401);
  });

  test("a retry in the window on a revoked session is reuse; the head is not voided", async () => {
    const r1 = await c.mobileLogin("revoked-session");
    const r2 = (await c.mobileRefresh(r1)).token as string;
    const { session_id } = await tokenRow(h, r1);
    await query(h.db.ownerUrl, `UPDATE auth_session SET revoked_at = now() WHERE id = $1`, [
      session_id,
    ]);
    expect((await c.mobileRefresh(r1)).status).toBe(401);
    expect(await tokenRow(h, r2)).toMatchObject({ voided_at: null });
    expect(events(h, "auth.refresh_token_reuse", session_id)).toHaveLength(1);
    expect(events(h, "auth.refresh_retry", session_id)).toEqual([]);
  });

  test("a retry in the window once the roles no longer allow the app is reuse; the head is kept", async () => {
    const r1 = await c.mobileLogin("demoted");
    const r2 = (await c.mobileRefresh(r1)).token as string;
    await query(
      h.db.ownerUrl,
      `UPDATE project_membership SET role = 'observer' WHERE user_id = $1`,
      [USERS.fieldWorker.id],
    );
    try {
      expect((await c.mobileRefresh(r1)).status).toBe(401);
    } finally {
      await query(
        h.db.ownerUrl,
        `UPDATE project_membership SET role = 'field_worker' WHERE user_id = $1`,
        [USERS.fieldWorker.id],
      );
    }
    const x = await tokenRow(h, r1);
    expect(x.revoked_at).toEqual(expect.any(Date));
    expect(await tokenRow(h, r2)).toMatchObject({ voided_at: null });
    expect(events(h, "auth.refresh_token_reuse", x.session_id)).toHaveLength(1);
    expect((await c.mobileRefresh(r2)).status).toBe(401);
  });

  test("a retry in the window of a token that has expired since is reuse", async () => {
    const r1 = await c.mobileLogin("expired-x");
    h.advance(30 * DAY - 10);
    expect((await c.mobileRefresh(r1)).status).toBe(200); // reply lost
    h.advance(20);
    expect((await c.mobileRefresh(r1)).status).toBe(401);
    expect(await tokenRow(h, r1)).toMatchObject({ revoked_at: expect.any(Date) });
  });

  test("concurrent retry of R1 and refresh of the head: one wins, no lock errors, no second branch", async () => {
    for (let i = 0; i < 8; i++) {
      const r1 = await c.mobileLogin(`race-head-${i}`);
      const r2 = (await c.mobileRefresh(r1)).token as string;
      const results = await Promise.all([c.mobileRefresh(r1), c.mobileRefresh(r2)]);
      // Either order ends in the reuse rule for the loser: the session is revoked.
      expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
      expect(await tokenRow(h, r1)).toMatchObject({ revoked_at: expect.any(Date) });
      expect(await liveTokens(h, r1)).toBe(0);
      expect(await unspentTokens(h, r1)).toBeLessThanOrEqual(1);
      for (const r of results) {
        if (r.token) expect((await c.mobileRefresh(r.token)).status).toBe(401);
      }
    }
    expect(h.sink.lines.filter((l) => (l.level as number) >= 50)).toEqual([]);
  });

  describe("admin cookie", () => {
    test("a lost reply is forgiven: the retried cookie gets a new cookie, the chain goes on", async () => {
      const c1 = await c.adminLogin();
      const lost = await c.adminRefresh(c1);
      expect(lost.status).toBe(200);
      const retry = await c.adminRefresh(c1);
      expect(retry.status).toBe(200);
      expect(retry.cookie).toBeDefined();
      expect(retry.cookie).not.toBe(lost.cookie);
      expect((await c.adminRefresh(retry.cookie as string)).status).toBe(200);
      const { session_id } = await tokenRow(h, c1);
      expect(events(h, "auth.refresh_retry", session_id)).toMatchObject([
        { app: "admin", user_id: USERS.observer.id, device: null },
      ]);
    });

    test("two tabs without Web Locks send one cookie at once: both succeed, the older reply's cookie is voided", async () => {
      const other = await c.adminLogin(); // another browser of the same user
      for (let i = 0; i < 5; i++) {
        const c1 = await c.adminLogin();
        const [a, b] = await Promise.all([c.adminRefresh(c1), c.adminRefresh(c1)]);
        expect([a.status, b.status]).toEqual([200, 200]);
        const rows = await Promise.all([
          tokenRow(h, a.cookie as string),
          tokenRow(h, b.cookie as string),
        ]);
        expect(rows.map((r) => r.voided_at === null).sort()).toEqual([false, true]);
        expect(await liveTokens(h, c1)).toBe(1);
        // If the reply with the voided cookie lands last, the next refresh revokes the session
        // (and only it: admin scope is one session).
        const voided = rows[0]?.voided_at ? a.cookie : b.cookie;
        expect((await c.adminRefresh(voided as string)).status).toBe(401);
        expect(await tokenRow(h, c1)).toMatchObject({ revoked_at: expect.any(Date) });
      }
      expect((await c.adminRefresh(other)).status).toBe(200);
    });

    test("concurrent retry of C1 and logout with the head: no lock errors, the session ends", async () => {
      for (let i = 0; i < 8; i++) {
        const c1 = await c.adminLogin();
        const c2 = (await c.adminRefresh(c1)).cookie as string;
        const [retry, logout] = await Promise.all([c.adminRefresh(c1), c.adminLogout(c2)]);
        expect(logout.status).toBe(204);
        expect([200, 401]).toContain(retry.status);
        expect(await tokenRow(h, c1)).toMatchObject({ revoked_at: expect.any(Date) });
        expect(await liveTokens(h, c1)).toBe(0);
        expect(await unspentTokens(h, c1)).toBeLessThanOrEqual(1);
        if (retry.cookie) expect((await c.adminRefresh(retry.cookie)).status).toBe(401);
      }
      expect(h.sink.lines.filter((l) => (l.level as number) >= 50)).toEqual([]);
    });
  });

  test("no token reaches the log", () => {
    expect(secrets.size).toBeGreaterThan(20);
    for (const secret of secrets) expect(h.sink.text).not.toContain(secret);
  });
});

describe("retry window 0", () => {
  let h: Harness;
  let c: ReturnType<typeof client>;
  beforeAll(async () => {
    h = await harness(undefined, { refreshRetryWindowSeconds: 0 });
    c = client(h);
  });
  afterAll(() => h.close());

  test("forgiveness is off: an immediate retry of R1 is reuse", async () => {
    const r1 = await c.mobileLogin("window-zero");
    const r2 = (await c.mobileRefresh(r1)).token as string;
    expect((await c.mobileRefresh(r1)).status).toBe(401);
    expect((await c.mobileRefresh(r2)).status).toBe(401);
    const x = await tokenRow(h, r1);
    expect(events(h, "auth.refresh_token_reuse", x.session_id)).toHaveLength(1);
    expect(h.sink.lines.some((l) => l.event === "auth.refresh_retry")).toBe(false);
  });
});
