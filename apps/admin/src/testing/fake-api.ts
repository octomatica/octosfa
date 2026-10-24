// A fake admin API for unit tests: routes "METHOD /path" to handlers, records requests.
import { type Api, createApi } from "@/lib/api";
import type { AdminSession, SessionUser } from "@/lib/session";

export type Handler = (request: Request) => Response | Promise<Response>;

export const IDS = {
  tenant: "0a000000-0000-4000-8000-000000000001",
  project: "0a000000-0000-4000-8000-000000000002",
  otherProject: "0a000000-0000-4000-8000-000000000003",
  user: "0c000000-0000-4000-8000-000000000001",
};

export function user(overrides: Partial<SessionUser> = {}): SessionUser {
  return {
    id: IDS.user,
    name: "Test user",
    email: "user@example.test",
    is_platform_admin: false,
    memberships: [],
    ...overrides,
  };
}

export const platformAdmin = () => user({ is_platform_admin: true, email: "admin@example.test" });
export const projectAdmin = () =>
  user({
    email: "pa@example.test",
    memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "project_admin" }],
  });

export function sessionBody(u: SessionUser, token = "access-1"): AdminSession {
  return { access_token: token, access_expires_in: 900, user: u };
}

export const json = (status: number, body: unknown) => Response.json(body, { status });
export const refused = (status: number, message: string) =>
  json(status, { statusCode: status, error: "Error", message });

export class FakeServer {
  readonly requests: Request[] = [];
  readonly handlers = new Map<string, Handler>();
  readonly patterns: [method: string, path: RegExp, handler: Handler][] = [];

  on(route: string, handler: Handler): this {
    this.handlers.set(route, handler);
    return this;
  }

  /** A handler for every path of `method` that `path` matches, when no exact route is set. */
  onMatch(method: string, path: RegExp, handler: Handler): this {
    this.patterns.push([method, path, handler]);
    return this;
  }

  readonly fetch = async (request: Request): Promise<Response> => {
    this.requests.push(request.clone());
    const url = new URL(request.url);
    const handler =
      this.handlers.get(`${request.method} ${url.pathname}`) ??
      this.patterns.find(([m, p]) => m === request.method && p.test(url.pathname))?.[2];
    if (!handler) return refused(404, "Not found");
    return handler(request);
  };

  /** "METHOD /path" of the recorded requests. */
  calls(): string[] {
    return this.requests.map((r) => `${r.method} ${new URL(r.url).pathname}`);
  }
}

export function fakeApi(server: FakeServer, now = () => 1_000_000): Api {
  return createApi({ baseUrl: "https://api.example.test", fetch: server.fetch, now });
}
