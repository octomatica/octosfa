// Route guards by role and the screens they lead to, on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "./app";
import type { Api } from "./lib/api";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  projectAdmin,
  refused,
  sessionBody,
} from "./testing/fake-api";

const PROJECT = {
  id: IDS.project,
  tenant_id: IDS.tenant,
  name: "Demo Merch",
  status: "draft",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  created_at: "2026-10-15T08:00:00.000Z",
};
const TENANT = { id: IDS.tenant, name: "Demo", status: "active", created_at: PROJECT.created_at };

function server() {
  return new FakeServer()
    .on("GET /api/admin/v1/tenants", () => json(200, [TENANT]))
    .on(`GET /api/admin/v1/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET /api/admin/v1/projects/${IDS.project}`, () => json(200, PROJECT))
    .on("POST /api/admin/v1/auth/logout", () => new Response(null, { status: 204 }));
}

async function open(path: string, api: Api) {
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

async function signedIn(fake: FakeServer, body = sessionBody(platformAdmin())) {
  fake.on("POST /api/admin/v1/auth/login", () => json(200, body));
  const api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  return api;
}

describe("guards", () => {
  test.each(["/tenants", "/projects", `/tenants/${IDS.tenant}`, "/"])(
    "signed out at %s: the sign-in screen",
    async (path) => {
      const history = await open(path, fakeApi(server()));
      expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
      expect(history.location.pathname).toBe("/login");
    },
  );

  test("Platform admin at the start page: clients, with creation", async () => {
    const history = await open("/", await signedIn(server()));
    expect(await screen.findByRole("link", { name: "Demo" })).toBeTruthy();
    expect(history.location.pathname).toBe("/tenants");
    expect(screen.getByRole("button", { name: "Create client" })).toBeTruthy();
  });

  test.each(["/tenants", `/tenants/${IDS.tenant}`, "/login", "/"])(
    "Project admin at %s: own projects, no creation (S0-W3)",
    async (path) => {
      const history = await open(path, await signedIn(server(), sessionBody(projectAdmin())));
      expect(await screen.findByText("Demo Merch")).toBeTruthy();
      expect(history.location.pathname).toBe("/projects");
      expect(screen.getByText("Project admin")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Create/ })).toBeNull();
      expect(screen.queryByRole("link", { name: "Clients" })).toBeNull();
    },
  );

  test("unknown path: not found", async () => {
    await open("/nowhere", await signedIn(server()));
    expect(await screen.findByText("Page not found")).toBeTruthy();
  });
});

describe("screens", () => {
  test("Platform admin creates a project of a client; the list is reloaded", async () => {
    const fake = server();
    const created: unknown[] = [];
    fake.on(`POST /api/admin/v1/tenants/${IDS.tenant}/projects`, async (r) => {
      created.push(await r.json());
      return json(201, PROJECT);
    });
    await open(`/tenants/${IDS.tenant}`, await signedIn(fake));
    expect(await screen.findByRole("heading", { name: "Demo" })).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Project name"), "Demo Merch");
    await userEvent.clear(screen.getByLabelText("Time zone"));
    await userEvent.type(screen.getByLabelText("Time zone"), "Europe/Warsaw");
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() =>
      expect(created).toEqual([{ name: "Demo Merch", timezone: "Europe/Warsaw" }]),
    );
    await waitFor(() =>
      expect(fake.calls().filter((c) => c.endsWith("/projects")).length).toBeGreaterThan(2),
    );
  });

  test("a taken client name is shown at the field", async () => {
    const fake = server().on("POST /api/admin/v1/tenants", () =>
      refused(409, "A client with this name already exists"),
    );
    await open("/tenants", await signedIn(fake));
    await userEvent.type(await screen.findByLabelText("Client name"), "Demo");
    await userEvent.click(screen.getByRole("button", { name: "Create client" }));
    expect(await screen.findByText("A client with this name already exists")).toBeTruthy();
  });

  test("a list that fails to load says so", async () => {
    const fake = server().on("GET /api/admin/v1/tenants", () =>
      refused(500, "Internal server error"),
    );
    await open("/tenants", await signedIn(fake));
    expect(await screen.findByText("Could not load: Internal server error")).toBeTruthy();
  });

  test("sign-out: back to the sign-in screen", async () => {
    const api = await signedIn(server());
    const history = await open("/tenants", api);
    await userEvent.click(await screen.findByRole("button", { name: /^User menu/ }));
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
    expect(history.location.pathname).toBe("/login");
    expect(api.session.get()).toBeUndefined();
  });
});

describe("sign-in screen", () => {
  async function signIn(response: Response | Error) {
    const fake = server().on("POST /api/admin/v1/auth/login", () => {
      if (response instanceof Error) throw response;
      return response;
    });
    const history = await open("/login", fakeApi(fake));
    await userEvent.type(await screen.findByLabelText("Email"), "someone@example.test");
    await userEvent.type(screen.getByLabelText("Password"), "pw");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    return history;
  }

  test("Platform admin: the clients (S0-W1)", async () => {
    const history = await signIn(json(200, sessionBody(platformAdmin())));
    expect(await screen.findByRole("heading", { name: "Clients" })).toBeTruthy();
    expect(history.location.pathname).toBe("/tenants");
  });

  test.each([
    [refused(401, "Invalid email or password"), "Invalid email or password"],
    [
      refused(403, "This account cannot sign in to the admin app"),
      "This account cannot sign in to the admin app. Field staff use the OctoSFA mobile app.",
    ],
    [
      refused(429, "Too many sign-in attempts, try again later"),
      "Too many sign-in attempts, try again later",
    ],
    [refused(500, ""), "Sign-in failed, try again"],
    [
      new TypeError("Failed to fetch"),
      "Cannot reach the server. Check your connection and try again.",
    ],
  ])("refused (%#): a message, still on the sign-in screen", async (response, message) => {
    const history = await signIn(response);
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(history.location.pathname).toBe("/login");
  });

  test("empty fields: asked to fill them, no request", async () => {
    const fake = server();
    await open("/login", fakeApi(fake));
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Enter your email and password");
    expect(fake.calls()).toEqual([]);
  });
});
