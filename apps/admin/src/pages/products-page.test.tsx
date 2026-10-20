// Products screen (task 2.5, S2-2): import, list with search and filters, on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import { PAGE_SIZE } from "@/features/list-controls";
import type { Api } from "@/lib/api";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  projectAdmin,
  refused,
  sessionBody,
} from "@/testing/fake-api";
import { attributesText } from "./products-page";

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

const product = (code: string, overrides: object = {}) => ({
  id: `0f000000-0000-4000-8000-${code.padStart(12, "0")}`,
  external_code: code,
  name: `Product ${code}`,
  brand: "Fizzy",
  category: "Drinks",
  attributes: { Volume: "0.5 l" },
  active: true,
  ...overrides,
});

const PRODUCTS = `GET ${API}/projects/${IDS.project}/products`;

function server(
  products = [product("1"), product("2", { brand: null, attributes: {}, active: false })],
) {
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/tenants`, () => json(200, []))
    .on(PRODUCTS, () =>
      json(200, {
        total: products.length,
        products,
        brands: ["Crunch", "Fizzy"],
        categories: ["Drinks", "Snacks"],
      }),
    );
}

async function open(
  fake: FakeServer,
  path = `/projects/${IDS.project}/products`,
  who = projectAdmin(),
) {
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const productRequests = (fake: FakeServer) =>
  fake.requests
    .filter((r) => `${r.method} ${new URL(r.url).pathname}` === PRODUCTS)
    .map((r) => new URL(r.url));

describe("navigation", () => {
  test("Project admin: own projects link to their products and product lists", async () => {
    const fake = server().on(`GET ${API}/projects/${IDS.project}/product-lists`, () =>
      json(200, []),
    );
    const history = await open(fake, "/projects");
    await userEvent.click(await screen.findByRole("link", { name: "Products of Demo Merch" }));
    expect(await screen.findByRole("heading", { name: "Products: Demo Merch" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/products`);

    await userEvent.click(screen.getByRole("link", { name: "← Projects" }));
    await userEvent.click(await screen.findByRole("link", { name: "Product lists of Demo Merch" }));
    expect(await screen.findByRole("heading", { name: "Product lists: Demo Merch" })).toBeTruthy();
  });

  test("an observer gets no links", async () => {
    const observer = projectAdmin();
    observer.memberships = [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }];
    await open(server(), "/projects", observer);
    expect(await screen.findByText("Demo Merch")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Product/ })).toBeNull();
  });

  test("Platform admin: projects of a client link to their products and lists", async () => {
    await open(server(), `/tenants/${IDS.tenant}`, platformAdmin());
    expect(await screen.findByRole("link", { name: "Products of Demo Merch" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Product lists of Demo Merch" })).toBeTruthy();
  });
});

describe("list", () => {
  test("SKU with brand, category, attributes and status; search and filters go to the API", async () => {
    const fake = server();
    await open(fake);
    const table = await screen.findByRole("table", { name: "Products" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]?.textContent).toContain("Product 1");
    expect(rows[1]?.textContent).toContain("Fizzy");
    expect(rows[1]?.textContent).toContain("Volume: 0.5 l");
    expect(rows[1]?.textContent).toContain("Active");
    expect(rows[2]?.textContent).toContain("Inactive");

    const brands = within(screen.getByLabelText("Brand")).getAllByRole("option");
    expect(brands.map((o) => o.textContent)).toEqual(["All brands", "Crunch", "Fizzy"]);
    await userEvent.type(screen.getByLabelText("Search products"), "cola");
    await userEvent.selectOptions(screen.getByLabelText("Brand"), "Crunch");
    await userEvent.selectOptions(screen.getByLabelText("Category"), "Snacks");
    await waitFor(() => {
      const last = productRequests(fake).at(-1);
      expect(last?.searchParams.get("search")).toBe("cola");
      expect(last?.searchParams.get("brand")).toBe("Crunch");
      expect(last?.searchParams.get("category")).toBe("Snacks");
      expect(last?.searchParams.get("offset")).toBe("0");
    });
  });

  test("no SKU yet: asked to import; none matching a filter: said so", async () => {
    await open(server([]));
    expect(await screen.findByText("No products yet: import a file.")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Category"), "Drinks");
    expect(await screen.findByText("No products match.")).toBeTruthy();
  });

  test("paging over more than one page", async () => {
    const fake = new FakeServer()
      .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
      .on(PRODUCTS, (r) => {
        const offset = Number(new URL(r.url).searchParams.get("offset"));
        return json(200, {
          total: 70,
          products: [product(String(offset + 1))],
          brands: [],
          categories: [],
        });
      });
    await open(fake);
    expect(await screen.findByText(`1–${PAGE_SIZE} of 70`)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText(`51–70 of 70`)).toBeTruthy();
    expect(screen.getByRole("row", { name: /Product 51/ })).toBeTruthy();
  });

  test("a list that fails to load says so", async () => {
    await open(server().on(PRODUCTS, () => refused(403, "Only admins manage SKU")));
    expect(await screen.findByText("Could not load: Only admins manage SKU")).toBeTruthy();
  });

  test("attributes as text", () => {
    expect(attributesText({})).toBe("—");
    expect(attributesText({ Volume: "1 l", Pack: "6" })).toBe("Volume: 1 l; Pack: 6");
  });
});

describe("import", () => {
  test("the file goes to the API as base64; the counts and the rows with errors are shown", async () => {
    let sent: { format: string; content_base64: string } | undefined;
    const fake = server().on(`POST ${API}/projects/${IDS.project}/products/import`, async (r) => {
      sent = await r.json();
      return json(200, {
        created: 1,
        updated: 0,
        unchanged: 1,
        errors: [{ row: 4, column: "name", code: "required", message: "The SKU name is required" }],
      });
    });
    await open(fake);
    const text = "external_code,name\nSKU-1,Кола\n";
    await userEvent.upload(
      await screen.findByLabelText("Product file"),
      new File([text], "products.csv", { type: "text/csv" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Created: 1, updated: 0, unchanged: 1, rows with errors: 1",
    );
    expect(sent?.format).toBe("csv");
    const bytes = Uint8Array.from(atob(sent?.content_base64 ?? ""), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe(text);
    expect(screen.getByRole("table", { name: "Rows with errors" }).textContent).toContain(
      "The SKU name is required",
    );
    // The list is reloaded after an import.
    await waitFor(() => expect(productRequests(fake).length).toBeGreaterThan(1));
  });

  test("the template is downloaded as a CSV file", async () => {
    const createObjectURL = vi.fn(() => "blob:template");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await open(server());
    await userEvent.click(await screen.findByRole("button", { name: "Download template" }));
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe("products-template.csv");
    click.mockRestore();
  });
});
