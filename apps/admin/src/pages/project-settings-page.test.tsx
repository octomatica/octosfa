// Project settings screen (task 2.6, ADR-0031 п. 8): the switch «Mark the rest: on shelf» on a
// fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  refused,
  sessionBody,
} from "@/testing/fake-api";

const API = "/api/admin/v1";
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
const SETTINGS = `${API}/projects/${IDS.project}/settings`;

function server(initial = false) {
  let flag = initial;
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${SETTINGS}`, () => json(200, { mark_rest_on_shelf: flag }))
    .on(`PATCH ${SETTINGS}`, async (request) => {
      const body = (await request.json()) as { mark_rest_on_shelf?: boolean };
      flag = body.mark_rest_on_shelf ?? flag;
      return json(200, { mark_rest_on_shelf: flag });
    });
}

async function open(fake: FakeServer, path = `/projects/${IDS.project}/settings`) {
  const body = sessionBody(projectAdmin());
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const patches = (fake: FakeServer) =>
  Promise.all(
    fake.requests
      .filter((r) => r.method === "PATCH" && new URL(r.url).pathname === SETTINGS)
      .map((r) => r.json()),
  );

describe("project settings", () => {
  test("own projects link to their settings", async () => {
    const history = await open(server(), "/projects");
    await userEvent.click(await screen.findByRole("link", { name: "Settings of Demo Merch" }));
    await waitFor(() =>
      expect(history.location.pathname).toBe(`/projects/${IDS.project}/settings`),
    );
    expect(await screen.findByText("Project settings: Demo Merch")).toBeTruthy();
  });

  test("the switch shows the flag, turns it on and off", async () => {
    const fake = server();
    await open(fake);
    const toggle = await screen.findByRole("switch", { name: /Mark the rest: on shelf/ });
    expect((toggle as HTMLInputElement).checked).toBe(false);
    await userEvent.click(toggle);
    await waitFor(() => expect((toggle as HTMLInputElement).checked).toBe(true));
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(toggle);
    await waitFor(() => expect((toggle as HTMLInputElement).checked).toBe(false));
    expect(await patches(fake)).toEqual([
      { mark_rest_on_shelf: true },
      { mark_rest_on_shelf: false },
    ]);
  });

  test("a flag already on is shown on", async () => {
    await open(server(true));
    const toggle = await screen.findByRole("switch", { name: /Mark the rest: on shelf/ });
    expect((toggle as HTMLInputElement).checked).toBe(true);
  });

  test("a refused save keeps the old value and says why", async () => {
    const fake = server().on(`PATCH ${SETTINGS}`, () => refused(403, "Not allowed here"));
    await open(fake);
    const toggle = await screen.findByRole("switch", { name: /Mark the rest: on shelf/ });
    await userEvent.click(toggle);
    expect(await screen.findByText("Could not save: Not allowed here")).toBeTruthy();
    expect((toggle as HTMLInputElement).checked).toBe(false);
  });

  test("a refused load is shown", async () => {
    await open(server().on(`GET ${SETTINGS}`, () => refused(403, "Only admins")));
    expect(await screen.findByText("Could not load: Only admins")).toBeTruthy();
  });
});
