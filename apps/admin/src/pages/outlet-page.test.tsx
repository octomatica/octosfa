// The card of an outlet with its assortment (task 2.5, S2-3), on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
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

test("coordinates link to OpenStreetMap (task 3.5, В5)", async () => {
  await open(
    server().on(`GET ${OUTLET_PATH}`, () =>
      json(200, { ...OUTLET, latitude: 54.352, longitude: 18.6466 }),
    ),
  );
  const link = await screen.findByRole("link", { name: "Open on OpenStreetMap" });
  expect(link.getAttribute("href")).toBe(
    "https://www.openstreetmap.org/?mlat=54.352&mlon=18.6466#map=18/54.352/18.6466",
  );
  expect(screen.getByLabelText("Outlet details").textContent).toContain("54.352, 18.6466");
});

test("S3-6: edit sends the fields, the zone only when edited; the card shows the saved outlet", async () => {
  let stored = OUTLET;
  const fake = server()
    .on(`GET ${OUTLET_PATH}`, () => json(200, stored))
    .on(`PATCH ${OUTLET_PATH}`, async (request) => {
      stored = { ...stored, ...(await request.json()) };
      return json(200, stored);
    });
  await open(fake);
  await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
  expect((screen.getByLabelText("Code") as HTMLInputElement).value).toBe("SHOP-1");
  expect((screen.getByLabelText("Attribute 1 value") as HTMLInputElement).value).toBe("Hyper");

  await userEvent.clear(screen.getByLabelText("Address"));
  await userEvent.type(screen.getByLabelText("Address"), "Długa 5");
  await userEvent.type(screen.getByLabelText("Latitude"), "54,352");
  await userEvent.type(screen.getByLabelText("Longitude"), "18.6466");
  expect(screen.getByRole("link", { name: "Open on OpenStreetMap" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "+ attribute" }));
  await userEvent.type(screen.getByLabelText("Attribute 2 name"), "Size");
  await userEvent.type(screen.getByLabelText("Attribute 2 value"), "L");
  await userEvent.click(screen.getByRole("button", { name: "Remove attribute 1" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));

  expect(await screen.findByText("Saved.")).toBeTruthy();
  const patch = fake.requests.find((r) => r.method === "PATCH");
  const body = await patch?.json();
  expect(body).toMatchObject({
    external_code: "SHOP-1",
    address: "Długa 5",
    region: null,
    latitude: 54.352,
    longitude: 18.6466,
    geofence_radius_m: 150,
    attributes: { Size: "L" },
  });
  expect(body).not.toHaveProperty("timezone");
  expect(screen.getByLabelText("Outlet details").textContent).toContain("AddressDługa 5");
});

test("edit: checks before sending; a taken code is shown at the code", async () => {
  const fake = server().on(`PATCH ${OUTLET_PATH}`, () =>
    refused(409, "body/external_code The project already has an outlet with this code"),
  );
  await open(fake);
  await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
  await userEvent.clear(screen.getByLabelText("Name"));
  await userEvent.type(screen.getByLabelText("Latitude"), "54");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByText("Name is required")).toBeTruthy();
  expect(screen.getByText("Fill both coordinates or neither")).toBeTruthy();
  expect(fake.calls()).not.toContain(`PATCH ${OUTLET_PATH}`);

  await userEvent.type(screen.getByLabelText("Name"), "Hyper 2");
  await userEvent.clear(screen.getByLabelText("Latitude"));
  await userEvent.clear(screen.getByLabelText("Code"));
  await userEvent.type(screen.getByLabelText("Code"), "SHOP-2");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("Another outlet of the project has this code")).toBeTruthy();

  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByLabelText("Outlet details").textContent).toContain("CodeSHOP-1");
});

test("S3-6: deactivate and activate again", async () => {
  let active = true;
  const fake = server()
    .on(`GET ${OUTLET_PATH}`, () => json(200, { ...OUTLET, active }))
    .on(`PATCH ${OUTLET_PATH}`, async (request) => {
      active = (await request.json()).active;
      return json(200, { ...OUTLET, active });
    });
  await open(fake);
  await userEvent.click(await screen.findByRole("button", { name: "Deactivate" }));
  expect((await screen.findByRole("status")).textContent).toContain("Deactivated");
  expect(screen.getByLabelText("Outlet details").textContent).toContain("StatusInactive");
  await userEvent.click(screen.getByRole("button", { name: "Activate" }));
  expect((await screen.findByRole("status")).textContent).toContain("Activated");
  expect(screen.getByLabelText("Outlet details").textContent).toContain("StatusActive");
});

test("«New task» opens the task form with this outlet; a deactivated outlet has none (4.9)", async () => {
  let active = true;
  const fake = server().on(`GET ${OUTLET_PATH}`, () => json(200, { ...OUTLET, active }));
  await open(fake);
  const link = await screen.findByRole("link", { name: "New task" });
  expect(link.getAttribute("href")).toBe(`/projects/${IDS.project}/tasks/new?outlet=${OUTLET.id}`);
  cleanup();
  active = false;
  await open(fake);
  await screen.findByRole("button", { name: "Activate" });
  expect(screen.queryByRole("link", { name: "New task" })).toBeNull();
});

test("a refused deactivation says why", async () => {
  await open(server().on(`PATCH ${OUTLET_PATH}`, () => refused(403, "Forbidden")));
  await userEvent.click(await screen.findByRole("button", { name: "Deactivate" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Forbidden");
});

test("S3-6: a new outlet from the list; the card opens after creation", async () => {
  const created = { ...OUTLET, id: "0e000000-0000-4000-8000-000000000002", external_code: "G-1" };
  const fake = server()
    .on(`POST ${API}/projects/${IDS.project}/outlets`, () => json(201, created))
    .on(`GET ${API}/projects/${IDS.project}/outlets/${created.id}`, () => json(200, created))
    .on(`GET ${API}/projects/${IDS.project}/outlets/${created.id}/assortment`, () => json(200, []));
  const history = await open(fake, `/projects/${IDS.project}/outlets`);
  await userEvent.click(await screen.findByRole("link", { name: "New outlet" }));
  expect(history.location.pathname).toBe(`/projects/${IDS.project}/outlets/new`);
  expect(await screen.findByRole("heading", { name: "New outlet: Demo Merch" })).toBeTruthy();

  await userEvent.click(screen.getByRole("button", { name: "Create outlet" }));
  expect(screen.getByText("Code is required")).toBeTruthy();
  await userEvent.type(screen.getByLabelText("Code"), "G-1");
  await userEvent.type(screen.getByLabelText("Name"), "Gdańsk shop");
  await userEvent.type(screen.getByLabelText("Geofence radius, m"), "200");
  await userEvent.click(screen.getByRole("button", { name: "Create outlet" }));

  expect(await screen.findByRole("heading", { name: "Outlet: G-1 · Hypermarket" })).toBeTruthy();
  expect(history.location.pathname).toBe(`/projects/${IDS.project}/outlets/${created.id}`);
  const post = fake.requests.find((r) => r.method === "POST" && r.url.endsWith("/outlets"));
  const body = await post?.json();
  expect(body).toMatchObject({ external_code: "G-1", name: "Gdańsk shop", geofence_radius_m: 200 });
  expect(body).not.toHaveProperty("timezone");
});

test("a new outlet: a refused field is shown at it; Cancel goes back to the list", async () => {
  const fake = server().on(`POST ${API}/projects/${IDS.project}/outlets`, () =>
    refused(400, "body/timezone Not an IANA time zone, e.g. Europe/Warsaw"),
  );
  const history = await open(fake, `/projects/${IDS.project}/outlets/new`);
  await userEvent.type(await screen.findByLabelText("Code"), "Z-1");
  await userEvent.type(screen.getByLabelText("Name"), "Zone");
  await userEvent.type(screen.getByLabelText("Time zone"), "Mars/Olympus");
  await userEvent.click(screen.getByRole("button", { name: "Create outlet" }));
  expect(await screen.findByText("Not an IANA time zone, e.g. Europe/Warsaw")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await screen.findByRole("table", { name: "Outlets" });
  expect(history.location.pathname).toBe(`/projects/${IDS.project}/outlets`);
});
