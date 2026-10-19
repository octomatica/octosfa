// The card of an outlet with its assortment (task 2.5, S2-3), on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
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
const OUTLET = {
  id: "0e000000-0000-4000-8000-000000000001",
  external_code: "SHOP-1",
  name: "Hypermarket",
  address: "Main st 1",
  city: "Warsaw",
  region: null,
  chain: "Chain A",
  channel: "Retail",
  latitude: null,
  longitude: null,
  geofence_radius_m: 150,
  timezone: "Europe/Warsaw",
  attributes: { Format: "Hyper" },
  active: true,
  assignees: [{ id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" }],
};
const product = (code: string) => ({
  id: `0f000000-0000-4000-8000-${code.padStart(12, "0")}`,
  external_code: code,
  name: `Product ${code}`,
  brand: "Fizzy",
  category: null,
  attributes: {},
  active: true,
});
const list = (key: string, kind: string) => ({
  id: `0d000000-0000-4000-8000-${key.length.toString().padStart(12, "0")}`,
  key,
  name: `List ${key}`,
  kind,
  active: true,
});

const OUTLET_PATH = `${API}/projects/${IDS.project}/outlets/${OUTLET.id}`;

function server() {
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/projects/${IDS.project}/outlets`, () =>
      json(200, { total: 1, outlets: [OUTLET] }),
    )
    .on(`GET ${API}/projects/${IDS.project}/field-workers`, () => json(200, []))
    .on(`GET ${OUTLET_PATH}`, () => json(200, OUTLET))
    .on(`GET ${OUTLET_PATH}/assortment`, () =>
      json(200, [
        { list: list("main_matrix", "matrix"), products: [product("1"), product("2")] },
        { list: list("msl", "static"), products: [] },
      ]),
    );
}

async function open(fake: FakeServer, path = `/projects/${IDS.project}/outlets/${OUTLET.id}`) {
  const body = sessionBody(projectAdmin());
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

test("the outlets list links to the card: fields and the assortment by list", async () => {
  const history = await open(server(), `/projects/${IDS.project}/outlets`);
  await userEvent.click(await screen.findByRole("link", { name: "SHOP-1" }));
  expect(history.location.pathname).toBe(`/projects/${IDS.project}/outlets/${OUTLET.id}`);
  expect(await screen.findByRole("heading", { name: "Outlet: SHOP-1 · Hypermarket" })).toBeTruthy();

  const details = screen.getByLabelText("Outlet details");
  expect(details.textContent).toContain("ChainChain A");
  expect(details.textContent).toContain("CoordinatesNo coordinates");
  expect(details.textContent).toContain("Region—");
  expect(details.textContent).toContain("Geofence radius, m150");
  expect(details.textContent).toContain("Field workerAnna Field");
  expect(details.textContent).toContain("FormatHyper");

  const matrix = await screen.findByRole("table", { name: "Assortment main_matrix" });
  expect(within(matrix).getAllByRole("row")).toHaveLength(3);
  expect(matrix.textContent).toContain("Product 2");
  expect(screen.getByRole("heading", { name: "List main_matrix (main_matrix)" })).toBeTruthy();
  expect(screen.getByText("Assortment matrix")).toBeTruthy();
  expect(screen.getByText("No SKU for this outlet.")).toBeTruthy();

  await userEvent.click(screen.getByRole("link", { name: "← Outlets" }));
  expect(history.location.pathname).toBe(`/projects/${IDS.project}/outlets`);
});

test("no active lists: said so", async () => {
  await open(server().on(`GET ${OUTLET_PATH}/assortment`, () => json(200, [])));
  expect(await screen.findByText("The project has no active lists.")).toBeTruthy();
});

test("an outlet of another project: not found", async () => {
  await open(server().on(`GET ${OUTLET_PATH}`, () => refused(404, "Outlet not found")));
  expect((await screen.findByRole("alert")).textContent).toBe("No such outlet in this project.");
});

test("a refused card says why", async () => {
  await open(server().on(`GET ${OUTLET_PATH}`, () => refused(403, "Forbidden")));
  expect((await screen.findByRole("alert")).textContent).toBe("Could not load: Forbidden");
});
