import { describe, expect, test } from "vitest";
import { setLanguagePreference } from "@/i18n/locale";
import { FakeServer, fakeApi, json, platformAdmin, refused, sessionBody } from "@/testing/fake-api";
import { createApi } from "./api";

const TENANTS = "/api/admin/v1/tenants";
const LOGIN = "POST /api/admin/v1/auth/login";
const REFRESH = "POST /api/admin/v1/auth/refresh";
const LOGOUT = "POST /api/admin/v1/auth/logout";

const bearer = (r: Request | undefined) => r?.headers.get("authorization");

describe("sign-in", () => {
  test("keeps the access token in memory and sends the cookie with the request", async () => {
    const server = new FakeServer().on(LOGIN, () => json(200, sessionBody(platformAdmin())));
    const api = fakeApi(server);
    const result = await api.signIn("admin@example.test", "pw");
    expect(result).toMatchObject({ ok: true, session: { accessToken: "access-1" } });
    expect(api.session.get()).toEqual({
      accessToken: "access-1",
      expiresAt: 1_000_000 + 900_000,
      user: platformAdmin(),
    });
    const [login] = server.requests;
    expect(login?.credentials).toBe("include");
    expect(bearer(login)).toBeNull();
    expect(await login?.json()).toEqual({ email: "admin@example.test", password: "pw" });
  });

  test("a refusal: status and message of the API, no session", async () => {
    const server = new FakeServer().on(LOGIN, () => refused(401, "Invalid email or password"));
    const api = fakeApi(server);
    expect(await api.signIn("a@example.test", "wrong")).toEqual({
      ok: false,
      status: 401,
      message: "Invalid email or password",
    });
    expect(api.session.get()).toBeUndefined();
  });
});

describe("language", () => {
  test("every request names the language of the interface (ADR-0094 п. 6)", async () => {
    const server = new FakeServer()
      .on(LOGIN, () => json(200, sessionBody(platformAdmin())))
      .on(`GET ${TENANTS}`, () => json(200, []));
    const api = fakeApi(server);
    await api.signIn("a@example.test", "pw");
    setLanguagePreference("ru");
    try {
      await api.client.GET(TENANTS);
    } finally {
      setLanguagePreference("system");
    }
    expect(server.requests.map((r) => r.headers.get("accept-language"))).toEqual(["en", "ru"]);
  });
});

describe("calls with the access token", () => {
  test("carry the bearer token", async () => {
    const server = new FakeServer()
      .on(LOGIN, () => json(200, sessionBody(platformAdmin())))
      .on(`GET ${TENANTS}`, () => json(200, []));
    const api = fakeApi(server);
    await api.signIn("a@example.test", "pw");
    const { data } = await api.client.GET(TENANTS);
    expect(data).toEqual([]);
    expect(bearer(server.requests[1])).toBe("Bearer access-1");
  });

  test("401: one refresh, then the same request again with the new token", async () => {
    let tenantsCalls = 0;
    const server = new FakeServer()
      .on(LOGIN, () => json(200, sessionBody(platformAdmin(), "old")))
      .on(REFRESH, () => json(200, sessionBody(platformAdmin(), "new")))
      .on(`POST ${TENANTS}`, async (r) => {
        tenantsCalls++;
        return bearer(r) === "Bearer new"
          ? json(201, { name: (await r.json()).name })
          : refused(401, "expired");
      });
    const api = fakeApi(server);
    await api.signIn("a@example.test", "pw");
    const { data } = await api.client.POST(TENANTS, { body: { name: "Demo" } });
    expect(data).toEqual({ name: "Demo" });
    expect(tenantsCalls).toBe(2);
    expect(server.calls()).toEqual([LOGIN, `POST ${TENANTS}`, REFRESH, `POST ${TENANTS}`]);
  });

  test("a token about to expire is renewed before the request", async () => {
    let now = 0;
    const server = new FakeServer()
      .on(LOGIN, () => json(200, sessionBody(platformAdmin(), "old")))
      .on(REFRESH, () => json(200, sessionBody(platformAdmin(), "new")))
      .on(`GET ${TENANTS}`, () => json(200, []));
    const api = fakeApi(server, () => now);
    await api.signIn("a@example.test", "pw");
    now = 900_000 - 10_000;
    await api.client.GET(TENANTS);
    expect(server.calls()).toEqual([LOGIN, REFRESH, `GET ${TENANTS}`]);
    expect(bearer(server.requests[2])).toBe("Bearer new");
  });

  test("refresh refused: signed out, the 401 is returned", async () => {
    const server = new FakeServer()
      .on(LOGIN, () => json(200, sessionBody(platformAdmin())))
      .on(REFRESH, () => refused(401, "Invalid or expired refresh token"))
      .on(`GET ${TENANTS}`, () => refused(401, "expired"));
    const api = fakeApi(server);
    await api.signIn("a@example.test", "pw");
    const { response } = await api.client.GET(TENANTS);
    expect(response.status).toBe(401);
    expect(api.session.get()).toBeUndefined();
  });

  test("signed out: sent without a token", async () => {
    const server = new FakeServer().on(`GET ${TENANTS}`, () => refused(401, "no token"));
    const { response } = await fakeApi(server).client.GET(TENANTS);
    expect(response.status).toBe(401);
    expect(server.calls()).toEqual([`GET ${TENANTS}`]);
  });
});

describe("access token for the messenger WebSocket", () => {
  test("the current token; renewed when about to expire or when asked; none signed out", async () => {
    let now = 0;
    let n = 0;
    const server = new FakeServer()
      .on(LOGIN, () => json(200, sessionBody(platformAdmin(), "old")))
      .on(REFRESH, () => json(200, sessionBody(platformAdmin(), `new-${++n}`)));
    const api = fakeApi(server, () => now);
    expect(await api.accessToken()).toBeUndefined();
    await api.signIn("a@example.test", "pw");
    expect(await api.accessToken()).toBe("old");
    expect(await api.accessToken(true)).toBe("new-1");
    now = 900_000 - 10_000;
    expect(await api.accessToken()).toBe("new-2");
    expect(api.baseUrl).toBe("https://api.example.test");
  });
});

describe("refresh", () => {
  test("concurrent callers share one request: a refresh token works only once", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server = new FakeServer().on(REFRESH, async () => {
      await gate;
      return json(200, sessionBody(platformAdmin(), "fresh"));
    });
    const api = fakeApi(server);
    const both = Promise.all([api.refresh(), api.refresh(), api.restore()]);
    release();
    const sessions = await both;
    expect(sessions.map((s) => s?.accessToken)).toEqual(["fresh", "fresh", "fresh"]);
    expect(server.calls()).toEqual([REFRESH]);
    // Done: the next refresh is a new request.
    await api.refresh();
    expect(server.calls()).toEqual([REFRESH, REFRESH]);
  });

  test("runs inside the cross-tab lock", async () => {
    const order: string[] = [];
    const server = new FakeServer().on(REFRESH, () => {
      order.push("refresh");
      return json(200, sessionBody(platformAdmin()));
    });
    const api = createApi({
      baseUrl: "https://api.example.test",
      fetch: server.fetch,
      exclusive: async (run) => {
        order.push("lock");
        const result = await run();
        order.push("unlock");
        return result;
      },
    });
    await api.refresh();
    expect(order).toEqual(["lock", "refresh", "unlock"]);
  });

  test("restore after a reload: the session from the cookie; none if the API is unreachable", async () => {
    const ok = new FakeServer().on(REFRESH, () => json(200, sessionBody(platformAdmin())));
    expect((await fakeApi(ok).restore())?.user.email).toBe("admin@example.test");

    const noCookie = new FakeServer().on(REFRESH, () => refused(401, "Invalid"));
    expect(await fakeApi(noCookie).restore()).toBeUndefined();

    const down = createApi({
      baseUrl: "https://api.example.test",
      fetch: () => Promise.reject(new TypeError("Failed to fetch")),
    });
    expect(await down.restore()).toBeUndefined();
  });
});

describe("sign-out", () => {
  test("revokes the session of the cookie and forgets the token", async () => {
    const server = new FakeServer()
      .on(LOGIN, () => json(200, sessionBody(platformAdmin())))
      .on(LOGOUT, () => new Response(null, { status: 204 }));
    const api = fakeApi(server);
    await api.signIn("a@example.test", "pw");
    await api.signOut();
    expect(api.session.get()).toBeUndefined();
    expect(server.calls()).toEqual([LOGIN, LOGOUT]);
    expect(server.requests[1]?.credentials).toBe("include");
  });

  test("signed out on this page even if the API is unreachable", async () => {
    let fail = false;
    const server = new FakeServer().on(LOGIN, () => json(200, sessionBody(platformAdmin())));
    const api = createApi({
      baseUrl: "https://api.example.test",
      fetch: (r) => (fail ? Promise.reject(new TypeError("Failed to fetch")) : server.fetch(r)),
    });
    await api.signIn("a@example.test", "pw");
    fail = true;
    await expect(api.signOut()).rejects.toThrow("Failed to fetch");
    expect(api.session.get()).toBeUndefined();
  });
});

describe("session listeners", () => {
  test("are told about every change until they unsubscribe", async () => {
    const server = new FakeServer().on(LOGIN, () => json(200, sessionBody(platformAdmin())));
    const api = fakeApi(server);
    let changes = 0;
    const off = api.session.subscribe(() => changes++);
    await api.signIn("a@example.test", "pw");
    off();
    api.session.set(undefined);
    expect(changes).toBe(1);
  });
});
