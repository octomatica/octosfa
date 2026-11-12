// Orders of a project and the card of an order (task O.10, RFC-7 «Админка», O-6, O-10, O-11) on a
// fake API.
import type { components } from "@sfa/api-client";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import { setLanguagePreference } from "@/i18n/locale";
import type { Api } from "@/lib/api";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  refused,
  sessionBody,
  user,
} from "@/testing/fake-api";
import { openSection, projectMenu } from "@/testing/project-menu";

type OrderSummary = components["schemas"]["OrderSummary"];
type OrderCard = components["schemas"]["OrderCard"];

const API = "/api/admin/v1";
const P = `${API}/projects/${IDS.project}`;
const PROJECT = {
  id: IDS.project,
  tenant_id: IDS.tenant,
  name: "Demo Merch",
  status: "draft",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  orders_enabled: true,
  created_at: "2026-10-15T08:00:00.000Z",
};
const ANNA = { id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" };
const BOB = { id: "0c000000-0000-4000-8000-000000000006", name: "Bob Field" };
const ref = (n: number, code: string, name: string) => ({
  id: `0d000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  external_code: code,
  name,
});

const summary = (n: number, overrides: Partial<OrderSummary> = {}): OrderSummary => ({
  id: `0e000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  number: n,
  accepted_at: "2026-10-17T07:30:00.000Z",
  delivery_date: "2026-10-19",
  author: ANNA,
  outlet: ref(1, "SHOP-1", "Shop one"),
  line_count: 2,
  total_quantity: 5,
  total_sum: "123.40",
  total_vat: "23.08",
  currency: "PLN",
  device_total_sum: "123.40",
  prices_changed: false,
  transfer: { status: "sent", attempts: 1, error: null, transferred_at: null, next_at: null },
  ...overrides,
});

const card = (overrides: Partial<OrderCard> = {}): OrderCard => ({
  ...summary(1, {
    prices_changed: true,
    device_total_sum: "120.00",
    transfer: {
      status: "failed",
      attempts: 3,
      error: "HTTP 500",
      transferred_at: null,
      next_at: "2026-10-17T08:00:00.000Z",
    },
  }),
  status: "accepted",
  created_on_device_at: "2026-10-17T07:20:00.000Z",
  visit_id: null,
  contract: ref(2, "C-1", "Main contract"),
  counterparty: ref(3, "CP-1", "Shop Ltd"),
  warehouse: ref(4, "W-1", "Central"),
  price_list: ref(5, "PL-1", "Base"),
  delivery_method: "pickup",
  promo: null,
  promo_participation: false,
  discount_percent: "5",
  comment: "Ring the bell",
  total_weight_kg: "2.5",
  lines: [
    {
      position: 0,
      product: ref(6, "SKU-1", "Juice"),
      quantity: 3,
      price_list: ref(5, "PL-1", "Base"),
      discount_percent: null,
      unit_price: "20.00",
      discounted_unit_price: "19.00",
      line_sum: "57.00",
      vat_rate: "23",
      vat: "10.66",
      weight_kg: "1.5",
    },
  ],
  final_lines: [],
  final_lines_at: null,
  can_retry: true,
  ...overrides,
});

const LIST = `GET ${P}/orders`;
const CARD = `GET ${P}/orders/${summary(1).id}`;
const RETRY = `POST ${P}/orders/${summary(1).id}/retry-transfer`;

function server(orders: OrderSummary[] = [summary(1), summary(2, { author: BOB })]) {
  return new FakeServer()
    .on(`GET ${P}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/tenants`, () => json(200, []))
    .on(`GET ${P}/exports`, () => json(200, []))
    .on(LIST, () => json(200, { orders, next_cursor: null }))
    .on(`GET ${P}/visit-authors`, () => json(200, [ANNA, BOB]))
    .on(CARD, () => json(200, card()));
}

async function open(
  fake: FakeServer,
  path = `/projects/${IDS.project}/orders`,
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

const member = (role: SessionUser["memberships"][number]["role"]) =>
  user({ memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role }] });

const listQueries = (fake: FakeServer) =>
  fake.requests
    .filter((r) => `${r.method} ${new URL(r.url).pathname}` === LIST)
    .map((r) => Object.fromEntries(new URL(r.url).searchParams));

describe("the order list", () => {
  test("«Orders» in the menu of a project; rows with sums, «Prices changed» and the transfer", async () => {
    const fake = server([
      summary(1, { prices_changed: true, device_total_sum: "120.00" }),
      summary(2, {
        author: BOB,
        transfer: { status: null, attempts: 0, error: null, transferred_at: null, next_at: null },
      }),
    ]);
    const history = await open(fake, "/projects");
    await openSection("Demo Merch", "Orders");
    expect(await screen.findByRole("heading", { name: "Orders: Demo Merch" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/orders`);
    const table = within(await screen.findByRole("region", { name: "Orders" }));
    expect(await table.findAllByText("SHOP-1 · Shop one")).toHaveLength(2);
    expect(table.getByText(/Prices changed/)).toBeTruthy();
    expect(table.getByText("No connector")).toBeTruthy();
    expect(table.getByText("Sent")).toBeTruthy();
    // The project's zone: 07:30 UTC is 09:30 in Warsaw.
    expect(table.getAllByText(/09:30/).length).toBe(2);
    expect(screen.getByText("2 orders")).toBeTruthy();
    expect(listQueries(fake)[0]).toEqual({ limit: "50" });
  });

  test("filters go to the API; «Clear filters» drops them; no match", async () => {
    const fake = server();
    await open(fake);
    await screen.findByText("2 orders");
    fake.on(LIST, () => json(200, { orders: [], next_cursor: null }));
    fireEvent.change(screen.getByLabelText("Accepted from"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("Accepted to"), { target: { value: "2026-10-31" } });
    await userEvent.type(screen.getByLabelText("Outlet"), " SHOP ");
    await userEvent.selectOptions(
      await screen.findByLabelText("Employee"),
      await screen.findByRole("option", { name: "Bob Field" }),
    );
    await userEvent.selectOptions(screen.getByLabelText("Transfer"), "Failed");
    expect(await screen.findByText("No orders match.")).toBeTruthy();
    await waitFor(() =>
      expect(listQueries(fake).at(-1)).toEqual({
        from: "2026-10-01",
        to: "2026-10-31",
        outlet: "SHOP",
        user_id: BOB.id,
        transfer_status: "failed",
        limit: "50",
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(await screen.findByText("No orders yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  test("«Load more» asks the next page by the cursor", async () => {
    const fake = server().on(LIST, (r) =>
      new URL(r.url).searchParams.get("cursor") === "c1"
        ? json(200, { orders: [summary(3)], next_cursor: null })
        : json(200, { orders: [summary(1), summary(2)], next_cursor: "c1" }),
    );
    await open(fake);
    expect(await screen.findByText("2 orders shown")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("3 orders")).toBeTruthy();
    expect(listQueries(fake).at(-1)).toEqual({ cursor: "c1", limit: "50" });
  });

  test("Excel exports the order list with the screen's filters (ADR-0076)", async () => {
    const created = {
      id: "0e100000-0000-4000-8000-000000000001",
      kind: "orders",
      status: "queued",
      title: "Orders 2026-10-22",
      file_name: "Orders 2026-10-22.xlsx",
      done: 0,
      total: null,
      progress: null,
      size_bytes: null,
      error: null,
      created_at: "2026-10-22T08:00:00.000Z",
      finished_at: null,
      expires_at: "2026-10-29T08:00:00.000Z",
      downloaded: false,
    };
    const fake = server()
      .on(`POST ${P}/exports`, () => json(202, created))
      .on(`GET ${P}/exports/${created.id}`, () => json(200, created));
    await open(fake);
    await screen.findByText("2 orders");
    await userEvent.selectOptions(screen.getByLabelText("Transfer"), "No connector");
    await userEvent.click(screen.getByRole("button", { name: "Excel" }));
    expect(await screen.findByRole("dialog", { name: "Preparing the file…" })).toBeTruthy();
    const posted = fake.requests.filter(
      (r) => `${r.method} ${new URL(r.url).pathname}` === `POST ${P}/exports`,
    );
    expect(await posted[0]?.clone().json()).toEqual({ kind: "orders", transfer_status: "none" });
  });

  test("an observer of a project hiding names: «Staff member», no employee filter (O-11)", async () => {
    const fake = server([summary(1, { author: { id: ANNA.id, name: "Staff member" } })]).on(
      `GET ${P}`,
      () => json(200, { ...PROJECT, hide_staff_names: true }),
    );
    await open(fake, undefined, member("observer"));
    expect(await screen.findByText("Staff member")).toBeTruthy();
    expect(screen.queryByLabelText("Employee")).toBeNull();
    expect(fake.calls()).not.toContain(`GET ${P}/visit-authors`);
    expect((await projectMenu()).getByRole("link", { name: "Orders" })).toBeTruthy();
  });

  test("a supervisor and the observer have «Orders» in the menu", async () => {
    for (const role of ["supervisor", "observer"] as const) {
      await open(server(), `/projects/${IDS.project}/visits`, member(role));
      expect(await (await projectMenu()).findByRole("link", { name: "Orders" })).toBeTruthy();
      cleanup();
    }
  });

  test("orders off: no «Orders» in the menu of any role, the list and the card still open by a link (ADR-0136 п. 7)", async () => {
    const off = () =>
      server().on(`GET ${P}`, () => json(200, { ...PROJECT, orders_enabled: false }));
    for (const who of [projectAdmin(), member("supervisor"), member("observer")]) {
      await open(off(), `/projects/${IDS.project}/visits`, who);
      const menu = await projectMenu();
      expect(await menu.findByRole("link", { name: "Visits" })).toBeTruthy();
      expect(await menu.findByText("Demo Merch")).toBeTruthy();
      expect(menu.queryByRole("link", { name: "Orders" })).toBeNull();
      cleanup();
    }
    await open(off());
    expect(await screen.findByRole("heading", { name: "Orders: Demo Merch" })).toBeTruthy();
    expect(await screen.findByRole("gridcell", { name: "Bob Field" })).toBeTruthy();
    expect((await projectMenu()).queryByRole("link", { name: "Orders" })).toBeNull();
    cleanup();
    await open(off(), `/projects/${IDS.project}/orders/${summary(1).id}`);
    expect(
      await screen.findByRole("heading", { name: "Order No. 1 · SHOP-1 · Shop one" }),
    ).toBeTruthy();
    expect(
      within(screen.getByLabelText("Order details")).getByText("C-1 · Main contract"),
    ).toBeTruthy();
  });

  test("in Russian", async () => {
    setLanguagePreference("ru");
    try {
      await open(server());
      expect(await screen.findByRole("heading", { name: "Заказы: Demo Merch" })).toBeTruthy();
      expect(await screen.findByText("2 заказа")).toBeTruthy();
      expect(
        within(screen.getByRole("region", { name: "Заказы" })).getAllByText("Передан"),
      ).toHaveLength(2);
    } finally {
      setLanguagePreference("system");
    }
  });
});

describe("the order card", () => {
  const cardPath = `/projects/${IDS.project}/orders/${summary(1).id}`;

  test("from the list: header, lines, totals with the phone total, transfer (O-6)", async () => {
    const history = await open(server());
    await userEvent.click(await screen.findByRole("link", { name: "Open order No. 1" }));
    await waitFor(() => expect(history.location.pathname).toBe(cardPath));
    expect(
      await screen.findByRole("heading", { name: "Order No. 1 · SHOP-1 · Shop one" }),
    ).toBeTruthy();
    const facts = within(screen.getByLabelText("Order details"));
    expect(facts.getByText("C-1 · Main contract")).toBeTruthy();
    expect(facts.getByText("CP-1 · Shop Ltd")).toBeTruthy();
    expect(facts.getByText("Pickup")).toBeTruthy();
    expect(facts.getByText("Ring the bell")).toBeTruthy();
    expect(facts.getByText("5 %")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toMatch(/Prices changed.*120\.00/);
    const lines = within(screen.getByRole("table", { name: "Lines" }));
    expect(lines.getByText("SKU-1 · Juice")).toBeTruthy();
    expect(lines.getByText(/57\.00/)).toBeTruthy();
    expect(lines.getByText("23 %")).toBeTruthy();
    expect(lines.getByText("1.5 kg")).toBeTruthy();
    const totals = within(screen.getByLabelText("Totals"));
    expect(totals.getByText("Total on the phone")).toBeTruthy();
    expect(totals.getByText("2.5 kg")).toBeTruthy();
    expect(
      screen.getByText("The accounting system has not returned final lines yet."),
    ).toBeTruthy();
    expect(screen.getByText("HTTP 500")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
  });

  test("«Retry transfer» posts the retry and reloads the card", async () => {
    const fake = server().on(RETRY, () => json(202, {}));
    await open(fake, cardPath);
    await userEvent.click(await screen.findByRole("button", { name: "Retry transfer" }));
    expect(await screen.findByText("The order is queued for a new transfer.")).toBeTruthy();
    expect(fake.calls().filter((c) => c === RETRY)).toHaveLength(1);
    await waitFor(() => expect(fake.calls().filter((c) => c === CARD).length).toBe(2));
  });

  test("a refused retry says why", async () => {
    const fake = server().on(RETRY, () => refused(409, "No connector is set up"));
    await open(fake, cardPath);
    await userEvent.click(await screen.findByRole("button", { name: "Retry transfer" }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Could not save: No connector is set up",
    );
  });

  test("without `can_retry` (the observer, no webhook): no button; final lines when returned", async () => {
    const fake = server().on(CARD, () =>
      json(
        200,
        card({
          can_retry: false,
          transfer: { status: null, attempts: 0, error: null, transferred_at: null, next_at: null },
          final_lines: [
            {
              position: 0,
              product: ref(6, "SKU-1", "Juice"),
              quantity: 0,
              discount_percent: null,
              unit_price: "20.00",
              line_sum: "0.00",
              vat: "0.00",
              weight_kg: "0",
            },
          ],
          final_lines_at: "2026-10-18T10:00:00.000Z",
        }),
      ),
    );
    await open(fake, cardPath, member("observer"));
    expect(await screen.findByRole("table", { name: "Final lines" })).toBeTruthy();
    expect(screen.getByText(/Returned .*12:00/)).toBeTruthy();
    expect(
      screen.getByText(
        "The project had no connector when the order came: it stays in the admin and Excel.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry transfer" })).toBeNull();
  });

  test("another team's or a missing order: «No such order»", async () => {
    const fake = server().on(CARD, () => refused(404, "Not found"));
    await open(fake, cardPath, member("supervisor"));
    expect(await screen.findByText("No such order in this project.")).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: "← Orders" }));
    expect(await screen.findByRole("heading", { name: "Orders: Demo Merch" })).toBeTruthy();
  });
});
