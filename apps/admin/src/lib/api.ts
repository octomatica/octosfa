// The admin API for this page: the generated client (@sfa/api-client) plus the session of
// ADR-0002 — access token in memory, refresh token in the API's httpOnly cookie.
import { createAdminClient } from "@sfa/api-client";
import { currentLocale } from "@/i18n/locale";
import { type Session, SessionStore, toSession } from "./session";

/** An access token this close to its expiry is renewed before the request. */
const EXPIRY_MARGIN_MS = 30_000;
/** Web Lock that serialises refreshes of all tabs: a refresh token works only once (ADR-0002). */
const REFRESH_LOCK = "sfa-admin-refresh";

export type Exclusive = <T>(run: () => Promise<T>) => Promise<T>;

/** Runs refreshes of all tabs one after another, where the browser has Web Locks. */
const webLock: Exclusive = (run) =>
  globalThis.navigator?.locks ? navigator.locks.request(REFRESH_LOCK, run) : run();

export interface ApiOptions {
  /** Origin of the API; "" — the origin of the page. */
  baseUrl: string;
  fetch?: (request: Request) => Promise<Response>;
  now?: () => number;
  exclusive?: Exclusive;
}

export type SignInResult =
  | { ok: true; session: Session }
  | { ok: false; status: number; message: string };

export function createApi(options: ApiOptions) {
  const fetchRequest = options.fetch ?? ((request: Request) => globalThis.fetch(request));
  /** Every request names the language of the interface: the API answers in it (ADR-0094 п. 6). */
  const send = (request: Request) => {
    request.headers.set("accept-language", currentLocale());
    return fetchRequest(request);
  };
  const now = options.now ?? Date.now;
  const exclusive = options.exclusive ?? webLock;
  const session = new SessionStore();
  // The refresh cookie must travel with requests to the API origin.
  const common = { baseUrl: options.baseUrl, credentials: "include" as const };
  /** Sign-in endpoints: the cookie only, no access token. */
  const auth = createAdminClient({ ...common, fetch: send });

  let refreshing: Promise<Session | undefined> | undefined;

  /**
   * New access token from the refresh cookie. Concurrent callers share one request: a second
   * request with the same cookie would look like a stolen token and end the session.
   * Signed out (`undefined`) if the API refuses the cookie; throws if the API is unreachable.
   */
  function refresh(): Promise<Session | undefined> {
    refreshing ??= exclusive(async () => {
      const { data } = await auth.POST("/api/admin/v1/auth/refresh");
      session.set(data ? toSession(data, now()) : undefined);
      return session.get();
    }).finally(() => {
      refreshing = undefined;
    });
    return refreshing;
  }

  const withBearer = (request: Request, token: string) => {
    const authorized = new Request(request);
    authorized.headers.set("authorization", `Bearer ${token}`);
    return authorized;
  };

  /** Sends with the access token; on 401 renews it once and repeats the request. */
  async function authorized(request: Request): Promise<Response> {
    let current = session.get();
    if (current && current.expiresAt - now() < EXPIRY_MARGIN_MS) current = await refresh();
    if (!current) return send(request);
    const retry = request.clone();
    const response = await send(withBearer(request, current.accessToken));
    if (response.status !== 401) return response;
    const renewed = await refresh();
    return renewed ? send(withBearer(retry, renewed.accessToken)) : response;
  }

  return {
    /** Typed client of the admin API for everything but sign-in. */
    client: createAdminClient({ ...common, fetch: authorized }),
    session,
    refresh,
    /** Origin of the API ("" — the page's own): the messenger WebSocket connects there too. */
    baseUrl: options.baseUrl,

    /**
     * A valid access token for a channel outside `client` (the messenger WebSocket, ADR-0103):
     * renewed first when close to expiry or when `renew`; `undefined` — signed out.
     */
    async accessToken(renew = false): Promise<string | undefined> {
      let current = session.get();
      if (current && (renew || current.expiresAt - now() < EXPIRY_MARGIN_MS))
        current = await refresh();
      return current?.accessToken;
    },

    async signIn(email: string, password: string): Promise<SignInResult> {
      const { data, error, response } = await auth.POST("/api/admin/v1/auth/login", {
        body: { email, password },
      });
      if (data) {
        const signedIn = toSession(data, now());
        session.set(signedIn);
        return { ok: true, session: signedIn };
      }
      return { ok: false, status: response.status, message: error?.message ?? "" };
    },

    /** Revokes the session of the cookie; the page is signed out even if the API is unreachable. */
    async signOut(): Promise<void> {
      try {
        await auth.POST("/api/admin/v1/auth/logout");
      } finally {
        session.set(undefined);
      }
    },

    /** On page load: the session survives a reload while the refresh cookie lives (S0-W2). */
    async restore(): Promise<Session | undefined> {
      try {
        return await refresh();
      } catch {
        return undefined;
      }
    },
  };
}

export type Api = ReturnType<typeof createApi>;
