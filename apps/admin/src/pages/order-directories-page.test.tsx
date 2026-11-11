// The directories of orders (task O.9, RFC-7 «Справочники: загрузка», ADR-0130, ADR-0134): a tab
// per section, the import of its files with counts and the list with the rows of an owner — on a
// fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import { FakeServer, fakeApi, IDS, json, projectAdmin, sessionBody } from "@/testing/fake-api";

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
const DIRS = `${API}/projects/${IDS.project}/order-directories`;
const BASE = "11111111-1111-4111-8111-111111111111";
const SKU = { id: "22222222-2222-4222-8222-222222222222", external_code: "SKU-001", name: "Juice" };

function server() {
  let lists = [] as {
    id: string;
    external_code: string;
    name: string;
    active: boolean;
    prices: number;
  }[];
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${DIRS}/product-groups`, () => json(200, []))
    .on(`GET ${DIRS}/price-lists`, () => json(200, lists))
    .on(`GET ${DIRS}/price-lists/${BASE}/prices`, () =>
      json(200, {
        total: 1,
        rows: [
          { product: SKU, price: "100.00", updated_at: "2026-11-10T10:00:00.000Z", active: true },
        ],
      }),
    )
    .on(`POST ${DIRS}/price-lists/import`, () => {
      lists = [{ id: BASE, external_code: "BASE", name: "Base prices", active: true, prices: 1 }];
      return json(200, {
        created: 1,
        updated: 0,
        unchanged: 0,
        deactivated: 0,
        errors: [{ row: 3, column: "external_code", code: "required", message: "Required" }],
      });
    });
}

async function open(fake: FakeServer, section?: string) {
  const body = sessionBody(projectAdmin());
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const path = `/projects/${IDS.project}/order-directories${section ? `?section=${section}` : ""}`;
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

describe("order directories", () => {
  test("SKU groups first: two files and the empty list", async () => {
    await open(server());
    expect(await screen.findByRole("tab", { name: "SKU groups", selected: true })).toBeTruthy();
    expect(screen.getByLabelText("File: Import SKU groups")).toBeTruthy();
    expect(screen.getByLabelText("File: Import SKU of groups")).toBeTruthy();
    expect(await screen.findByText("Nothing loaded yet: import a file.")).toBeTruthy();
  });

  test("a tab opens its section in the address", async () => {
    const history = await open(server());
    await userEvent.click(await screen.findByRole("tab", { name: "Price lists" }));
    expect(await screen.findByLabelText("File: Import prices")).toBeTruthy();
    expect(history.location.search).toContain("section=price-lists");
  });

  test("import of price lists: counts, rows with errors, the new list and its prices", async () => {
    const fake = server();
    await open(fake, "price-lists");
    await userEvent.upload(
      await screen.findByLabelText("File: Import price lists"),
      new File(["external_code,name\nBASE,Base prices\n,No code\n"], "lists.csv", {
        type: "text/csv",
      }),
    );
    const card = screen.getByLabelText("File: Import price lists").parentElement
      ?.parentElement as HTMLElement;
    await userEvent.click(within(card).getByRole("button", { name: "Import" }));
    expect((await within(card).findByRole("status")).textContent).toContain(
      "Created: 1, updated: 0, unchanged: 0, deactivated: 0",
    );
    expect(within(card).getByText(/Required/)).toBeTruthy();
    const posted = fake.requests.find((r) => r.method === "POST" && r.url.endsWith("/import"));
    expect(await posted?.clone().json()).toMatchObject({ format: "csv" });

    const table = await screen.findByRole("table", { name: "Price lists" });
    expect(within(table).getByText("BASE")).toBeTruthy();
    await userEvent.click(within(table).getByRole("button", { name: "Prices" }));
    const prices = await screen.findByRole("table", { name: /Prices of BASE/ });
    await waitFor(() => expect(within(prices).getByText("100.00")).toBeTruthy());
    expect(within(prices).getByText("SKU-001 · Juice")).toBeTruthy();
  });
});
