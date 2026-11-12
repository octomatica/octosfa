// «Orders» of the project settings (task O.9, RFC-7 «Настройки проекта», ADR-0135, scenario O-1):
// the switch with the VAT rate, the switches of the order form, the connector and the API key shown
// once — on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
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
import { projectMenu } from "@/testing/project-menu";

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
const ORDERS = `${API}/projects/${IDS.project}/order-settings`;
const KEY = `${API}/projects/${IDS.project}/api-key`;
const NEW_KEY = `sfa_${"A".repeat(43)}`;
const CONNECTOR = `${API}/projects/${IDS.project}/order-connector`;
const SECRET = `whsec_${"B".repeat(43)}`;
const SECRET_2 = `whsec_${"C".repeat(43)}`;

type Key = { prefix: string; created_at: string; last_used_at: string | null };

type Connector = {
  connector: "none" | "webhook";
  webhook_url: string | null;
  webhook_secret: { prefix: string; created_at: string } | null;
  secrets_available: boolean;
};
const NONE: Connector = {
  connector: "none",
  webhook_url: null,
  webhook_secret: null,
  secrets_available: true,
};

function server(key: Key | null = null, connector: Connector = NONE) {
  let orders = {
    enabled: false,
    allow_price_list_edit: false,
    allow_warehouse_edit: true,
    discount_edit: false,
    delivery_type_enabled: false,
    promo_enabled: false,
    vat_rate: null as string | null,
  };
  let live = key;
  let conn = connector;
  return new FakeServer()
    .on(`GET ${CONNECTOR}`, () => json(200, conn))
    .on(`PUT ${CONNECTOR}`, async (request) => {
      const body = (await request.clone().json()) as {
        connector: "none" | "webhook";
        webhook_url?: string;
      };
      if (body.connector === "webhook" && !conn.secrets_available && !conn.webhook_secret) {
        return refused(503, "Webhook secrets are not configured on this server");
      }
      const first = body.connector === "webhook" && !conn.webhook_secret;
      conn = {
        ...conn,
        connector: body.connector,
        webhook_url: body.webhook_url ?? conn.webhook_url,
        webhook_secret: first
          ? { prefix: "whsec_BBBBBB", created_at: "2026-11-11T10:00:00.000Z" }
          : conn.webhook_secret,
      };
      return json(200, { ...conn, secret: first ? SECRET : null });
    })
    .on(`POST ${CONNECTOR}/webhook-secret`, () => {
      if (!conn.secrets_available) return refused(503, "Webhook secrets are not configured");
      conn = {
        ...conn,
        webhook_secret: { prefix: "whsec_CCCCCC", created_at: "2026-11-11T11:00:00.000Z" },
      };
      return json(201, { ...conn.webhook_secret, secret: SECRET_2 });
    })
    .on(`GET ${API}/projects/${IDS.project}`, () =>
      json(200, { ...PROJECT, orders_enabled: orders.enabled }),
    )
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/projects/${IDS.project}/settings`, () =>
      json(200, {
        mark_rest_on_shelf: false,
        edit_window_hours: 0,
        sync_reminder_time: "19:00",
        price_hint: false,
      }),
    )
    .on(`GET ${ORDERS}`, () => json(200, orders))
    .on(`PATCH ${ORDERS}`, async (request) => {
      const body = (await request.clone().json()) as Partial<typeof orders>;
      const next = { ...orders, ...body };
      if (next.enabled && next.vat_rate === null) {
        return refused(400, "body/vat_rate Set the VAT rate before turning orders on");
      }
      orders = next;
      return json(200, orders);
    })
    .on(`GET ${KEY}`, () => json(200, { api_key: live }))
    .on(`POST ${KEY}`, () => {
      live = { prefix: "sfa_AAAAAAAA", created_at: "2026-11-11T10:00:00.000Z", last_used_at: null };
      return json(201, { ...live, key: NEW_KEY });
    })
    .on(`DELETE ${KEY}`, () => {
      live = null;
      return new Response(null, { status: 204 });
    });
}

async function open(fake: FakeServer) {
  const body = sessionBody(projectAdmin());
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [`/projects/${IDS.project}/settings`] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return queryClient;
}

const patches = (fake: FakeServer) =>
  Promise.all(
    fake.requests
      .filter((r) => r.method === "PATCH" && new URL(r.url).pathname === ORDERS)
      .map((r) => r.clone().json()),
  );

describe("order settings (O-1)", () => {
  test("off by default; orders are not turned on without a VAT rate", async () => {
    const fake = server();
    await open(fake);
    const form = await screen.findByRole("form", { name: "Orders" });
    const toggle = within(form).getByRole("switch", { name: "Orders on" }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(within(form).getByText(/Phones show no «Orders» tab/)).toBeTruthy();
    const warehouse = within(form).getByRole("checkbox", {
      name: /Warehouse can be changed/,
    }) as HTMLInputElement;
    expect(warehouse.checked).toBe(true);
    const save = within(form).getByRole("button", { name: "Save" });
    expect(save.hasAttribute("disabled")).toBe(true);

    await userEvent.click(toggle);
    await userEvent.click(save);
    expect(await within(form).findByText("Set the VAT rate to turn orders on")).toBeTruthy();
    expect(await patches(fake)).toEqual([]);
  });

  test("the rate and the switches are saved together, only what changed", async () => {
    const fake = server();
    await open(fake);
    const form = await screen.findByRole("form", { name: "Orders" });
    // Orders off: no «Orders» in the menu (ADR-0136 п. 7); saved on, the item shows.
    const menu = await projectMenu();
    expect(await menu.findByRole("link", { name: "Settings" })).toBeTruthy();
    expect(menu.queryByRole("link", { name: "Orders" })).toBeNull();
    await userEvent.click(within(form).getByRole("switch", { name: "Orders on" }));
    const rate = within(form).getByLabelText("VAT rate");
    await userEvent.type(rate, "abc");
    expect(
      within(form).getByText("A number from 0 to less than 100, at most 2 decimal places"),
    ).toBeTruthy();
    await userEvent.clear(rate);
    await userEvent.type(rate, "22");
    await userEvent.click(within(form).getByRole("checkbox", { name: /Discounts/ }));
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect(await patches(fake)).toEqual([{ enabled: true, discount_edit: true, vat_rate: "22" }]),
    );
    expect(await within(form).findByText("Saved")).toBeTruthy();
    expect(within(form).getByText(/Field workers with «Can create orders»/)).toBeTruthy();
    expect(await menu.findByRole("link", { name: "Orders" })).toBeTruthy();
  });

  test("a refusal of the API about the rate is shown at the field", async () => {
    const fake = server();
    fake.on(`PATCH ${ORDERS}`, () => refused(400, "body/vat_rate The rate is not accepted"));
    await open(fake);
    const form = await screen.findByRole("form", { name: "Orders" });
    await userEvent.type(within(form).getByLabelText("VAT rate"), "7,5");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByText("The rate is not accepted")).toBeTruthy();
    expect(await patches(fake)).toEqual([{ vat_rate: "7.5" }]);
    // Editing the rate takes the refusal away: it was about the old value.
    await userEvent.type(within(form).getByLabelText("VAT rate"), "0");
    expect(within(form).queryByText("The rate is not accepted")).toBeNull();
  });
});

const connectorPuts = (fake: FakeServer) =>
  Promise.all(
    fake.requests
      .filter((r) => r.method === "PUT" && new URL(r.url).pathname === CONNECTOR)
      .map((r) => r.clone().json()),
  );

describe("connector (task O.8, ADR-0134)", () => {
  test("«None» by default; «Webhook» needs an https:// address; the first save shows the secret once", async () => {
    const fake = server();
    await open(fake);
    const form = await screen.findByRole("form", { name: "Connector" });
    const none = within(form).getByRole("radio", { name: /None/ }) as HTMLInputElement;
    expect(none.checked).toBe(true);
    const save = within(form).getByRole("button", { name: "Save" });
    expect(save.hasAttribute("disabled")).toBe(true);

    await userEvent.click(within(form).getByRole("radio", { name: /Webhook/ }));
    await userEvent.click(save);
    expect(within(form).getByText("Enter the https:// address of the webhook")).toBeTruthy();
    const url = within(form).getByLabelText("Webhook address");
    await userEvent.type(url, "http://erp.example.com");
    expect(
      within(form).getByText("An https:// address without a login, at most 2000 characters"),
    ).toBeTruthy();
    await userEvent.clear(url);
    await userEvent.type(url, "https://erp.example.com/orders");
    expect(await connectorPuts(fake)).toEqual([]);
    await userEvent.click(save);

    const shown = await screen.findByRole("status", { name: "New webhook secret" });
    expect((within(shown).getByLabelText("Webhook secret") as HTMLInputElement).value).toBe(SECRET);
    expect(within(shown).getByText(/shown only now/)).toBeTruthy();
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    expect(await connectorPuts(fake)).toEqual([
      { connector: "webhook", webhook_url: "https://erp.example.com/orders" },
    ]);
    expect(within(form).getByText("Saved")).toBeTruthy();

    await userEvent.click(within(shown).getByRole("button", { name: "Done" }));
    expect(screen.queryByDisplayValue(SECRET)).toBeNull();
    expect(screen.getByText("whsec_BBBBBB…")).toBeTruthy();
  });

  test("replace the secret asks first; back to «None» keeps the address", async () => {
    const fake = server(null, {
      connector: "webhook",
      webhook_url: "https://erp.example.com/orders",
      webhook_secret: { prefix: "whsec_BBBBBB", created_at: "2026-11-11T10:00:00.000Z" },
      secrets_available: true,
    });
    await open(fake);
    expect(await screen.findByText("whsec_BBBBBB…")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Replace secret" }));
    expect(screen.getByText(/the current one stops signing at once/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Yes, replace secret" }));
    const shown = await screen.findByRole("status", { name: "New webhook secret" });
    expect((within(shown).getByLabelText("Webhook secret") as HTMLInputElement).value).toBe(
      SECRET_2,
    );
    await userEvent.click(within(shown).getByRole("button", { name: "Done" }));
    expect(screen.getByText("whsec_CCCCCC…")).toBeTruthy();

    const form = screen.getByRole("form", { name: "Connector" });
    await userEvent.click(within(form).getByRole("radio", { name: /None/ }));
    expect(within(form).queryByLabelText("Webhook address")).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await connectorPuts(fake)).toEqual([{ connector: "none" }]));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.queryByText("Webhook secret")).toBeNull();
  });

  test("a server without secrets: the warning stays the only text of a 503", async () => {
    const fake = server(null, { ...NONE, secrets_available: false });
    await open(fake);
    const form = await screen.findByRole("form", { name: "Connector" });
    await userEvent.click(within(form).getByRole("radio", { name: /Webhook/ }));
    const warning = /Webhook secrets are not set up on this server/;
    expect(within(form).getByText(warning)).toBeTruthy();
    await userEvent.type(within(form).getByLabelText("Webhook address"), "https://erp.example.com");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    // The 503 says what the warning above already says: no second copy of it.
    await waitFor(async () => expect(await connectorPuts(fake)).toHaveLength(1));
    await waitFor(() =>
      expect(within(form).getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(
        false,
      ),
    );
    expect(within(form).getAllByText(warning)).toHaveLength(1);
    expect(within(form).queryByRole("alert")).toBeNull();
  });

  test("a saved webhook on a server without secrets cannot replace it; a refusal of the address is at the field", async () => {
    const fake = server(null, {
      connector: "webhook",
      webhook_url: "https://erp.example.com/orders",
      // Issued while the server had its key; the key was taken away since.
      webhook_secret: { prefix: "whsec_BBBBBB", created_at: "2026-11-11T10:00:00.000Z" },
      secrets_available: false,
    });
    fake.on(`PUT ${CONNECTOR}`, () => refused(400, "body/webhook_url The address is refused"));
    await open(fake);
    expect(await screen.findByText("whsec_BBBBBB…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Replace secret" }).hasAttribute("disabled")).toBe(
      true,
    );
    const form = screen.getByRole("form", { name: "Connector" });
    const url = within(form).getByLabelText("Webhook address");
    await userEvent.clear(url);
    await userEvent.type(url, "https://erp.example.com/v2");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByText("The address is refused")).toBeTruthy();
    expect(within(form).queryByRole("alert")).toBeNull();
  });

  test("the secret cannot be replaced: the refusal in plain words", async () => {
    const fake = server(null, {
      connector: "webhook",
      webhook_url: "https://erp.example.com/orders",
      webhook_secret: { prefix: "whsec_BBBBBB", created_at: "2026-11-11T10:00:00.000Z" },
      secrets_available: true,
    });
    fake.on(`POST ${CONNECTOR}/webhook-secret`, () => refused(503, "no key"));
    await open(fake);
    await userEvent.click(await screen.findByRole("button", { name: "Replace secret" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, replace secret" }));
    const region = screen.getByRole("region", { name: "Connector" });
    expect((await within(region).findByRole("alert")).textContent).toMatch(
      /Webhook secrets are not set up on this server/,
    );
  });

  test("no secret and no key in the query cache: only in the panel shown once", async () => {
    const queryClient = await open(server());
    const form = await screen.findByRole("form", { name: "Connector" });
    await userEvent.click(within(form).getByRole("radio", { name: /Webhook/ }));
    await userEvent.type(within(form).getByLabelText("Webhook address"), "https://erp.example.com");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    let shown = await screen.findByRole("status", { name: "New webhook secret" });
    const cached = () =>
      JSON.stringify(
        queryClient
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      );
    expect(cached()).not.toContain(SECRET);
    expect(
      queryClient.getQueryData(["projects", IDS.project, "order-connector"]),
    ).not.toHaveProperty("secret");
    await userEvent.click(within(shown).getByRole("button", { name: "Done" }));
    // «Done» forgets the call that brought the secret, «Saved» with it.
    expect(within(form).queryByText("Saved")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Replace secret" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, replace secret" }));
    shown = await screen.findByRole("status", { name: "New webhook secret" });
    expect(cached()).not.toContain(SECRET_2);
    expect(queryClient.getQueryData(["projects", IDS.project, "order-connector"])).toMatchObject({
      webhook_secret: { prefix: "whsec_CCCCCC" },
    });
    await userEvent.click(within(shown).getByRole("button", { name: "Done" }));

    await userEvent.click(screen.getByRole("button", { name: "Issue API key" }));
    shown = await screen.findByRole("status", { name: "New API key" });
    expect(cached()).not.toContain(NEW_KEY);
    expect(queryClient.getQueryData(["projects", IDS.project, "api-key"])).toEqual({
      api_key: {
        prefix: "sfa_AAAAAAAA",
        created_at: "2026-11-11T10:00:00.000Z",
        last_used_at: null,
      },
    });
  });

  test("the connector cannot be read: the error, the rest of «Orders» works", async () => {
    const fake = server();
    fake.on(`GET ${CONNECTOR}`, () => refused(403, "Forbidden"));
    await open(fake);
    const region = await screen.findByRole("region", { name: "Connector" });
    expect((await within(region).findByRole("alert")).textContent).toContain("Forbidden");
    expect(screen.getByRole("form", { name: "Orders" })).toBeTruthy();
  });
});

describe("API key", () => {
  test("issued and shown once with «Copy»; Done hides it, the prefix stays", async () => {
    const fake = server();
    await open(fake);
    expect(await screen.findByText("No API key.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Issue API key" }));
    const shown = await screen.findByRole("status", { name: "New API key" });
    expect((within(shown).getByLabelText("API key") as HTMLInputElement).value).toBe(NEW_KEY);
    expect(within(shown).getByText(/shown only now/)).toBeTruthy();
    // Closing the tab asks while the key is on the screen.
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);

    await userEvent.click(within(shown).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("status", { name: "New API key" })).toBeNull();
    expect(screen.queryByDisplayValue(NEW_KEY)).toBeNull();
    expect(screen.getByText("sfa_AAAAAAAA…")).toBeTruthy();
    expect(screen.getByText("Never")).toBeTruthy();
    expect(fake.calls()).toContain(`POST ${KEY}`);
  });

  test("«Copy» puts the key on the clipboard; a refused clipboard says to copy by hand", async () => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("no"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await open(server());
    await userEvent.click(await screen.findByRole("button", { name: "Issue API key" }));
    const shown = await screen.findByRole("status", { name: "New API key" });
    await userEvent.click(within(shown).getByRole("button", { name: "Copy" }));
    expect(await within(shown).findByText("Copied to the clipboard.")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(NEW_KEY);
    await userEvent.click(within(shown).getByRole("button", { name: "Copy" }));
    expect(await within(shown).findByText(/Could not copy/)).toBeTruthy();
    // Focus selects the whole key for copying by hand.
    const input = within(shown).getByLabelText("API key") as HTMLInputElement;
    input.focus();
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, NEW_KEY.length]);
  });

  test("replace asks first; revoke asks and leaves no key", async () => {
    const fake = server({
      prefix: "sfa_OLDOLDOL",
      created_at: "2026-11-01T10:00:00.000Z",
      last_used_at: "2026-11-10T09:30:00.000Z",
    });
    await open(fake);
    expect(await screen.findByText("sfa_OLDOLDOL…")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Replace key" }));
    expect(screen.getByText(/the current one stops working at once/)).toBeTruthy();
    expect(fake.calls()).not.toContain(`POST ${KEY}`);
    await userEvent.click(screen.getByRole("button", { name: "Yes, replace key" }));
    const shown = await screen.findByRole("status", { name: "New API key" });
    await userEvent.click(within(shown).getByRole("button", { name: "Done" }));

    await userEvent.click(screen.getByRole("button", { name: "Revoke key" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, revoke key" }));
    expect(await screen.findByText("No API key.")).toBeTruthy();
    expect(fake.calls()).toContain(`DELETE ${KEY}`);
  });
});
