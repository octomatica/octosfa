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

  describe("the other sections", () => {
    const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const ref = (n: number, code: string, name: string) => ({
      id: ID(n),
      external_code: code,
      name,
    });
    const OUTLET = ref(3, "SHOP-001", "Corner shop");
    const LLC = ref(4, "LLC-1", "Retail Chain LLC");
    const BASE_LIST = ref(5, "BASE", "Base prices");
    const MAIN = ref(6, "MAIN", "Main warehouse");
    const JUICE = ref(7, "JUICE", "Juices");
    const C1 = ref(8, "C-001", "Main contract");
    const SUMMER = ref(9, "SUMMER", "Summer promo");
    const DIRS_ = DIRS;

    function full() {
      return server()
        .on(`GET ${DIRS_}/product-groups`, () =>
          json(200, [
            {
              ...ref(1, "DRINKS", "Drinks"),
              parent_id: null,
              sort_index: 1,
              products: 0,
              active: true,
            },
            { ...JUICE, parent_id: ID(1), sort_index: null, products: 1, active: true },
          ]),
        )
        .on(`GET ${DIRS_}/product-groups/${JUICE.id}/products`, () =>
          json(200, { total: 1, rows: [{ product: SKU, active: true }] }),
        )
        .on(`GET ${DIRS_}/warehouses`, () => json(200, [{ ...MAIN, active: true, stock: 1 }]))
        .on(`GET ${DIRS_}/warehouses/${MAIN.id}/stock`, () =>
          json(200, {
            total: 1,
            rows: [
              { product: SKU, quantity: 120, updated_at: "2026-11-10T10:00:00.000Z", active: true },
            ],
          }),
        )
        .on(`GET ${DIRS_}/counterparties`, () =>
          json(200, { total: 1, counterparties: [{ ...LLC, active: false, contracts: 2 }] }),
        )
        .on(`GET ${DIRS_}/contracts`, () =>
          json(200, {
            total: 1,
            contracts: [
              {
                ...C1,
                active: true,
                outlet: OUTLET,
                counterparty: LLC,
                price_list: BASE_LIST,
                warehouse: null,
                price_rules: 2,
              },
            ],
          }),
        )
        .on(`GET ${DIRS_}/contracts/${C1.id}/price-rules`, () =>
          json(200, [
            { id: ID(1), product: SKU, group: null, price_list: BASE_LIST, active: true },
            { id: ID(2), product: null, group: JUICE, price_list: BASE_LIST, active: false },
          ]),
        )
        .on(`GET ${DIRS_}/promos`, () =>
          json(200, {
            total: 1,
            promos: [
              {
                ...SUMMER,
                starts_on: "2026-06-01",
                ends_on: "2026-08-31",
                active: true,
                outlets: 1,
              },
            ],
          }),
        )
        .on(`GET ${DIRS_}/promos/${SUMMER.id}/outlets`, () =>
          json(200, { total: 1, rows: [{ outlet: OUTLET, active: true }] }),
        )
        .on(`GET ${DIRS_}/closed-days`, () =>
          json(200, {
            total: 1,
            days: [{ id: ID(1), outlet: OUTLET, date: "2026-12-25", active: true }],
          }),
        );
    }

    const queryOf = (fake: FakeServer, path: string) =>
      fake.requests
        .map((r) => new URL(r.url))
        .filter((u) => u.pathname === path)
        .map((u) => Object.fromEntries(u.searchParams));

    test("SKU groups: the parent by code, SKU of a group from its row", async () => {
      await open(full(), "groups");
      const table = await screen.findByRole("table", { name: "SKU groups" });
      expect(within(table).getByText("DRINKS · Drinks")).toBeTruthy();
      await userEvent.click(
        within(table).getAllByRole("button", { name: "SKU" })[1] as HTMLElement,
      );
      const rows = await screen.findByRole("table", { name: "SKU of the group JUICE · Juices" });
      expect(within(rows).getByText("SKU-001 · Juice")).toBeTruthy();
    });

    test("warehouses: stock from the row", async () => {
      await open(full(), "warehouses");
      const table = await screen.findByRole("table", { name: "Warehouses" });
      await userEvent.click(within(table).getByRole("button", { name: "Stock" }));
      const rows = await screen.findByRole("table", { name: "Stock of MAIN · Main warehouse" });
      expect(within(rows).getByText("120")).toBeTruthy();
    });

    test("counterparties: search and status go to the API", async () => {
      const fake = full();
      await open(fake, "counterparties");
      const table = await screen.findByRole("table", { name: "Counterparties" });
      expect(within(table).getByText("Deactivated")).toBeTruthy();
      await userEvent.selectOptions(screen.getByLabelText("Status: Counterparties"), "false");
      await userEvent.type(screen.getByLabelText("Search: Counterparties"), "LLC");
      await waitFor(() =>
        expect(queryOf(fake, `${DIRS_}/counterparties`)).toContainEqual({
          search: "LLC",
          active: "false",
          offset: "0",
          limit: "50",
        }),
      );
    });

    test("contracts: references by code and individual prices from the row", async () => {
      await open(full(), "contracts");
      const table = await screen.findByRole("table", { name: "Contracts" });
      expect(within(table).getByText("SHOP-001 · Corner shop")).toBeTruthy();
      expect(within(table).getByText("—")).toBeTruthy();
      await userEvent.click(within(table).getByRole("button", { name: "Individual prices" }));
      const rules = await screen.findByRole("table", {
        name: "Individual prices of C-001 · Main contract",
      });
      expect(within(rules).getByText("SKU SKU-001 · Juice")).toBeTruthy();
      expect(within(rules).getByText("Group JUICE · Juices")).toBeTruthy();
    });

    test("promos: dates and outlets from the row", async () => {
      await open(full(), "promos");
      const table = await screen.findByRole("table", { name: "Promos" });
      expect(within(table).getByText("1 Jun 2026")).toBeTruthy();
      await userEvent.click(within(table).getByRole("button", { name: "Outlets" }));
      const rows = await screen.findByRole("table", { name: "Outlets of SUMMER · Summer promo" });
      expect(within(rows).getByText("SHOP-001 · Corner shop")).toBeTruthy();
    });

    test("days off: no search, only the status", async () => {
      await open(full(), "closed-days");
      const table = await screen.findByRole("table", { name: "Days off" });
      expect(within(table).getByText("25 Dec 2026")).toBeTruthy();
      expect(screen.queryByLabelText("Search: Days off")).toBeNull();
      expect(screen.getByLabelText("Status: Days off")).toBeTruthy();
    });
  });
});
