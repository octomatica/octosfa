// Product lists screen (task 2.5, S2-2, S2-I1): create, entries, import, on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import { listFormErrors } from "@/features/create-list-form";
import { PAGE_SIZE } from "@/features/list-controls";
import type { Api } from "@/lib/api";
import { ApiError } from "@/lib/errors";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  refused,
  sessionBody,
} from "@/testing/fake-api";
import { ruleOutlets } from "./product-lists-page";

const API = "/api/admin/v1";
const LISTS = `${API}/projects/${IDS.project}/product-lists`;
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

const STATIC = {
  id: "0d000000-0000-4000-8000-000000000001",
  key: "msl",
  name: "Must stock",
  kind: "static",
  active: true,
  size: 2,
};
const MATRIX = {
  id: "0d000000-0000-4000-8000-000000000002",
  key: "main_matrix",
  name: "Main matrix",
  kind: "matrix",
  active: true,
  size: 3,
};

const product = (code: string) => ({
  id: `0f000000-0000-4000-8000-${code.padStart(12, "0")}`,
  external_code: code,
  name: `Product ${code}`,
  brand: null,
  category: null,
  weight_kg: "0",
  vat_rate: null,
  attributes: {},
  active: true,
});
const OUTLET = { id: "0e000000-0000-4000-8000-000000000001", external_code: "S-1", name: "Shop" };

const entries = (list: typeof STATIC) => ({
  list,
  total: list.size,
  entries:
    list.kind === "static"
      ? [product("1"), product("2")].map((p) => ({ product: p, outlet: null, outlet_match: {} }))
      : [
          { product: product("1"), outlet: null, outlet_match: { chain: "A", channel: "Super" } },
          { product: product("2"), outlet: OUTLET, outlet_match: {} },
          { product: product("1"), outlet: null, outlet_match: {} },
        ],
});

function server(lists = [STATIC, MATRIX]) {
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${LISTS}`, () => json(200, lists))
    .on(`GET ${LISTS}/${STATIC.id}/entries`, () => json(200, entries(STATIC)))
    .on(`GET ${LISTS}/${MATRIX.id}/entries`, () => json(200, entries(MATRIX)));
}

async function open(fake: FakeServer) {
  const body = sessionBody(projectAdmin());
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({
    initialEntries: [`/projects/${IDS.project}/product-lists`],
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
}

describe("lists", () => {
  test("key, name, kind and size of every list", async () => {
    await open(server());
    const table = await screen.findByRole("table", { name: "Product lists" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]?.textContent).toBe("mslMust stockStatic list2 SKU");
    expect(rows[2]?.textContent).toBe("main_matrixMain matrixAssortment matrix3 rules");
  });

  test("no lists yet: asked to create one", async () => {
    await open(server([]));
    expect(await screen.findByText("No lists yet: create one.")).toBeTruthy();
  });

  test("a static list shows its SKU", async () => {
    await open(server());
    await userEvent.click(await screen.findByRole("button", { name: "Open msl" }));
    const table = await screen.findByRole("table", { name: "List SKU" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(table.textContent).toContain("Product 2");
    expect(screen.getByRole("heading", { name: "Must stock (msl) · Static list" })).toBeTruthy();
  });

  test("a matrix shows whom each rule picks", async () => {
    await open(server());
    await userEvent.click(await screen.findByRole("button", { name: "Open main_matrix" }));
    const table = await screen.findByRole("table", { name: "Matrix rules" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]?.textContent).toContain("chain = A, channel = Super");
    expect(rows[2]?.textContent).toContain("S-1 · Shop");
    expect(rows[3]?.textContent).toContain("Every outlet");
  });

  test("an empty list asks for a file; entries page by page", async () => {
    const pages: string[] = [];
    const fake = server([{ ...STATIC, size: 0 }, MATRIX]).on(
      `GET ${LISTS}/${MATRIX.id}/entries`,
      (r) => {
        const offset = new URL(r.url).searchParams.get("offset") ?? "";
        pages.push(offset);
        return json(200, { ...entries(MATRIX), total: 60 });
      },
    );
    fake.on(`GET ${LISTS}/${STATIC.id}/entries`, () =>
      json(200, { list: STATIC, total: 0, entries: [] }),
    );
    await open(fake);
    await userEvent.click(await screen.findByRole("button", { name: "Open msl" }));
    expect(await screen.findByText("No SKU yet: import a file.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Open main_matrix" }));
    expect(await screen.findByText(`1–${PAGE_SIZE} of 60`)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("51–60 of 60")).toBeTruthy();
    expect(pages).toEqual(["0", "50"]);
  });
});

describe("new list", () => {
  test("created with key, name and kind, then opened", async () => {
    let sent: unknown;
    const created = { ...MATRIX, id: "0d000000-0000-4000-8000-000000000003", key: "m2", size: 0 };
    let lists = [STATIC];
    const fake = server()
      .on(`GET ${LISTS}`, () => json(200, lists))
      .on(`POST ${LISTS}`, async (r) => {
        sent = await r.json();
        lists = [STATIC, created];
        return json(201, created);
      })
      .on(`GET ${LISTS}/${created.id}/entries`, () =>
        json(200, { list: created, total: 0, entries: [] }),
      );
    await open(fake);
    await userEvent.type(await screen.findByLabelText("Key"), " m2 ");
    await userEvent.type(screen.getByLabelText("List name"), "Main matrix");
    await userEvent.selectOptions(screen.getByLabelText("Kind"), "matrix");
    await userEvent.click(screen.getByRole("button", { name: "Create list" }));
    expect(await screen.findByText("No rules yet: import a file.")).toBeTruthy();
    expect(sent).toEqual({ key: "m2", name: "Main matrix", kind: "matrix" });
    expect((screen.getByLabelText("Key") as HTMLInputElement).value).toBe("");
  });

  test("bad fields are refused at the field without a request", async () => {
    const fake = server();
    await open(fake);
    await userEvent.type(await screen.findByLabelText("Key"), "Main");
    await userEvent.click(screen.getByRole("button", { name: "Create list" }));
    expect(
      await screen.findByText("Lower-case latin letters, digits and _, starting with a letter"),
    ).toBeTruthy();
    expect(screen.getByText("Name is required")).toBeTruthy();
    expect(fake.calls()).not.toContain(`POST ${LISTS}`);
  });

  test("a taken key (409) is shown at the key", async () => {
    const fake = server().on(`POST ${LISTS}`, () =>
      refused(409, "A list with this key already exists"),
    );
    await open(fake);
    await userEvent.type(await screen.findByLabelText("Key"), "msl");
    await userEvent.type(screen.getByLabelText("List name"), "Again");
    await userEvent.click(screen.getByRole("button", { name: "Create list" }));
    const error = await screen.findByText("A list with this key already exists");
    expect(screen.getByLabelText("Key").getAttribute("aria-describedby")).toBe(error.id);
  });

  test.each([
    [new ApiError(400, "body/key must match pattern"), { key: "body/key must match pattern" }],
    [new ApiError(400, "body/name too long"), { name: "body/name too long" }],
    [new ApiError(403, "Forbidden"), { form: "Forbidden" }],
    [
      new TypeError("Failed to fetch"),
      { form: "Cannot reach the server. Check your connection and try again." },
    ],
  ])("listFormErrors(%s)", (err, errors) => {
    expect(listFormErrors(err)).toEqual(errors);
  });
});

describe("import", () => {
  test("a matrix file: the counts and the rows with errors; the list is read again", async () => {
    let sent: { format: string } | undefined;
    let listReads = 0;
    const fake = server()
      .on(`GET ${LISTS}`, () => {
        listReads += 1;
        return json(200, [STATIC, MATRIX]);
      })
      .on(`POST ${LISTS}/${MATRIX.id}/import`, async (r) => {
        sent = await r.json();
        return json(200, {
          accepted: 2,
          added: 5,
          removed: 1,
          errors: [
            { row: 4, column: "product_code", code: "unknown_product", message: "No SKU" },
            { row: 6, column: "Size", code: "unknown_attribute", message: "Not an attribute" },
          ],
        });
      });
    await open(fake);
    await userEvent.click(await screen.findByRole("button", { name: "Open main_matrix" }));
    await userEvent.upload(
      screen.getByLabelText("List file"),
      new File(["product_code\nX\n"], "matrix.xlsx"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Rules: 2, outlet × SKU added: 5, removed: 1, rows with errors: 2",
    );
    expect(sent?.format).toBe("xlsx");
    expect(
      within(screen.getByRole("table", { name: "Rows with errors" })).getAllByRole("row"),
    ).toHaveLength(3);
    await waitFor(() => expect(listReads).toBeGreaterThan(1));
  });

  test("a static file: the counts", async () => {
    const fake = server().on(`POST ${LISTS}/${STATIC.id}/import`, () =>
      json(200, { accepted: 2, added: 1, removed: 0, errors: [] }),
    );
    await open(fake);
    await userEvent.click(await screen.findByRole("button", { name: "Open msl" }));
    await userEvent.upload(
      screen.getByLabelText("List file"),
      new File(["product_code\n1\n"], "l.csv"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("status")).textContent).toBe("SKU: 2, added: 1, removed: 0");
  });

  test.each([
    ["msl", "static-list-template.csv"],
    ["main_matrix", "matrix-template.csv"],
  ])("the template of %s is downloaded", async (key, fileName) => {
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:t"), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await open(server());
    await userEvent.click(await screen.findByRole("button", { name: `Open ${key}` }));
    await userEvent.click(screen.getByRole("button", { name: "Download template" }));
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(fileName);
    click.mockRestore();
  });
});

test("ruleOutlets", () => {
  expect(ruleOutlets({ product: product("1"), outlet: null, outlet_match: {} })).toBe(
    "Every outlet",
  );
});
