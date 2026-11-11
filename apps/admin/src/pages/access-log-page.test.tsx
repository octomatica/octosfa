// The Access log page of Platform admin (task 7.3, slice 7 В5) on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import type { AccessLogEntry } from "@/lib/access-log";
import type { Api } from "@/lib/api";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  projectAdmin,
  sessionBody,
} from "@/testing/fake-api";

const API = "/api/admin/v1";
const ADMIN = { id: IDS.user, name: "Ops", email: "admin@example.test" };
const TENANT = {
  id: IDS.tenant,
  name: "Demo",
  status: "active",
  created_at: "2026-10-15T08:00:00Z",
};

const entry = (n: number, overrides: Partial<AccessLogEntry> = {}): AccessLogEntry => ({
  id: `0e000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  at: "2026-10-22T09:00:00.000Z",
  user: ADMIN,
  api_key: null,
  tenant: { id: IDS.tenant, name: "Demo" },
  project: { id: IDS.project, name: "Demo Merch" },
  method: "GET",
  route: `${API}/projects/:projectId/visits`,
  status: 200,
  request_id: `r${n}`,
  ...overrides,
});

function server() {
  return new FakeServer()
    .on(`GET ${API}/tenants`, () => json(200, [TENANT]))
    .on(`GET ${API}/projects`, () => json(200, []))
    .on(`GET ${API}/access-log/admins`, () => json(200, [ADMIN]))
    .on(`GET ${API}/access-log`, (r) => {
      const after = new URL(r.url).searchParams.get("after");
      return after
        ? json(200, { items: [entry(3, { project: null, status: null })], next_cursor: null })
        : json(200, { items: [entry(1), entry(2)], next_cursor: entry(2).id });
    });
}

async function open(fake: FakeServer, user: SessionUser = platformAdmin()) {
  const body = sessionBody(user);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: ["/access-log"] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const queries = (fake: FakeServer) =>
  fake.requests
    .filter((r) => new URL(r.url).pathname === `${API}/access-log`)
    .map((r) => Object.fromEntries(new URL(r.url).searchParams));

afterEach(() => vi.restoreAllMocks());

describe("Access log", () => {
  test("Platform admin sees the rows, newest first, and loads more", async () => {
    const fake = server();
    await open(fake);
    expect(await screen.findByRole("link", { name: "Access log" })).toBeTruthy();
    const table = await screen.findByRole("region", { name: "Access log" });
    expect(within(table).getAllByText("GET /projects/:projectId/visits")).toHaveLength(2);
    expect(within(table).getAllByText("Demo Merch")).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await within(table).findByText("Client level")).toBeTruthy();
    expect(within(table).getByText("—")).toBeTruthy();
    expect(screen.getByText("3 requests")).toBeTruthy();
  });

  test("the filters go to the API: admin, client, period with the last day included", async () => {
    const fake = server();
    await open(fake);
    await screen.findByRole("region", { name: "Access log" });
    await userEvent.selectOptions(await screen.findByLabelText("Platform admin"), ADMIN.id);
    await userEvent.selectOptions(screen.getByLabelText("Client"), IDS.tenant);
    await userEvent.type(screen.getByLabelText("From"), "2026-10-01");
    await userEvent.type(screen.getByLabelText("To"), "2026-10-31");
    await waitFor(() =>
      expect(queries(fake).at(-1)).toEqual({
        user_id: ADMIN.id,
        tenant_id: IDS.tenant,
        from: new Date(2026, 9, 1).toISOString(),
        to: new Date(2026, 10, 1).toISOString(),
      }),
    );
  });

  test("a period ending before it starts is pointed out, not asked", async () => {
    const fake = server();
    await open(fake);
    await screen.findByRole("region", { name: "Access log" });
    await userEvent.type(screen.getByLabelText("From"), "2026-10-02");
    await userEvent.type(screen.getByLabelText("To"), "2026-10-01");
    expect(await screen.findByText("«To» is before «From».")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Access log" })).toBeNull();
    expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  test("Export CSV downloads the statement of the filters", async () => {
    const fake = server().on(
      `GET ${API}/access-log/export`,
      () => new Response("﻿Time (UTC)\r\n", { headers: { "content-type": "text/csv" } }),
    );
    // jsdom has no object URLs: stand-ins for the download.
    const created = vi.fn((_: Blob) => "blob:csv");
    URL.createObjectURL = created;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await open(fake);
    await screen.findByRole("region", { name: "Access log" });
    await userEvent.selectOptions(screen.getByLabelText("Client"), IDS.tenant);
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const exportCall = fake.requests.find((r) => r.url.includes("/access-log/export"));
    expect(new URL(exportCall?.url ?? "").searchParams.get("tenant_id")).toBe(IDS.tenant);
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe("access-log_Demo.csv");
    expect(created.mock.calls[0]?.[0]).toBeInstanceOf(Blob);
  });

  test("a Project admin has no link and is sent away from the page", async () => {
    const fake = server();
    const history = await open(fake, projectAdmin());
    await waitFor(() => expect(history.location.pathname).not.toBe("/access-log"));
    expect(screen.queryByRole("link", { name: "Access log" })).toBeNull();
    expect(fake.calls()).not.toContain(`GET ${API}/access-log`);
  });
});
