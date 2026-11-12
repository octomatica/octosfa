// Task O.17 (docs/scenarios/orders.md, O-2, O-6, O-12, RFC-7): what the specs of O.9 and O.10
// leave out, end to end. A client «Oflow» of its own is set up through the admin API as Platform
// admin: a Project admin, a supervisor with a field worker of their team and a field worker of no
// team. The first test imports stock files on «Order directories»: a row with an error shows its
// number and column while the other rows load, the same file again changes nothing, a file without
// a SKU deactivates its stock (O-2). The second one sends two orders through the mobile API as the
// app does, after the price has gone up on the server (O-6): the server takes its own price, the
// card shows «Prices changed», and within a minute the report «Orders», built by the mart worker of
// the stand, counts the orders and sums by staff; the supervisor sees only the team (O-12).
// Touches no project of «Acme». The second test builds on the first (the client, the warehouse),
// so the file runs serially.
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { ADMIN_API, adminLogin, call, goToSection, MOBILE_API, signIn, signOut } from "./api";
import { PASSWORD, USERS } from "./env";

test.describe.configure({ mode: "serial" });

/** RFC-5 «Обновление витрин»: an order is in the reports within a minute of its arrival. */
const FRESHNESS_MS = 60_000;

const PA = "oflow-pa@e2e.test";
const SUP = "oflow-sup@e2e.test";
const TEAM = "oflow-team@e2e.test";
const OTHER = "oflow-other@e2e.test";

/** A published configuration: an accepted order takes its currency (ADR-0128 п. 3). */
const DOCUMENT = {
  schema_version: 1,
  config_version: 1,
  published_at: "2026-11-12T09:00:00Z",
  currency: "PLN",
  templates: [
    {
      key: "oflow_visit",
      title: "Oflow visit",
      allow_unplanned: true,
      blocks: [
        {
          key: "oflow_shelf",
          title: "Shelf",
          required: true,
          repeat: { mode: "single" },
          questions: [{ key: "oflow_ok", type: "boolean", label: "Shelf ok?", required: true }],
        },
      ],
    },
  ],
};

interface Oflow {
  project: string;
  token: string;
  ids: Record<string, string>;
  passwords: Record<string, string>;
}

const csv = (text: string) => Buffer.from(text).toString("base64");

async function importDirectory(o: Oflow, directory: string, text: string) {
  const result = await call<{ errors: unknown[] }>(
    `${ADMIN_API}/projects/${o.project}/order-directories/${directory}/import`,
    {
      method: "POST",
      token: o.token,
      body: JSON.stringify({ format: "csv", content_base64: csv(text) }),
    },
  );
  expect(result.errors).toEqual([]);
}

async function seed(): Promise<Oflow> {
  const { access_token: platform } = await adminLogin(USERS.platformAdmin, PASSWORD);
  const tenant = await call<{ id: string }>(`${ADMIN_API}/tenants`, {
    method: "POST",
    token: platform,
    body: JSON.stringify({ name: "Oflow" }),
  });
  const { id: project } = await call<{ id: string }>(`${ADMIN_API}/tenants/${tenant.id}/projects`, {
    method: "POST",
    token: platform,
    body: JSON.stringify({ name: "Oflow Sales", timezone: "Europe/Warsaw" }),
  });
  const passwords: Record<string, string> = {};
  const ids: Record<string, string> = {};
  for (const [email, name, role, boss] of [
    [PA, "Oflow Admin", "project_admin", null],
    [SUP, "Oflow Super", "supervisor", null],
    [TEAM, "Team Seller", "field_worker", SUP],
    [OTHER, "Other Seller", "field_worker", null],
  ] as const) {
    const created = await call<{ user: { id: string }; password: string | null }>(
      `${ADMIN_API}/projects/${project}/users`,
      {
        method: "POST",
        token: platform,
        body: JSON.stringify({
          email,
          name,
          role,
          supervisor_id: boss ? (ids[boss] ?? null) : null,
          ...(role === "field_worker" ? { can_order: true } : {}),
        }),
      },
    );
    passwords[email] = created.password ?? "";
    ids[email] = created.user.id;
  }
  const { access_token: token } = await adminLogin(PA, passwords[PA] ?? "");
  const o: Oflow = { project, token, ids, passwords };

  const draftUrl = `${ADMIN_API}/projects/${project}/config-draft`;
  const draft = await call<{ revision: number }>(draftUrl, { token });
  const saved = await call<{ revision: number }>(draftUrl, {
    method: "PUT",
    token,
    body: JSON.stringify({ revision: draft.revision, document: DOCUMENT }),
  });
  await call(`${draftUrl}/publish`, {
    method: "POST",
    token,
    body: JSON.stringify({ revision: saved.revision }),
  });
  for (const [path, text] of [
    ["outlets/import", "external_code,name,city,timezone\nOF-1,Oflow shop,Gdańsk,Europe/Warsaw\n"],
    [
      "products/import",
      "external_code,name\nOF-A,Apple juice\nOF-B,Birch water\nOF-C,Cherry juice\n",
    ],
  ] as const) {
    await call(`${ADMIN_API}/projects/${project}/${path}`, {
      method: "POST",
      token,
      body: JSON.stringify({ format: "csv", content_base64: csv(text) }),
    });
  }
  const outlets = await call<{ outlets: { id: string }[] }>(
    `${ADMIN_API}/projects/${project}/outlets?search=OF-1`,
    { token },
  );
  ids.outlet = outlets.outlets[0]?.id ?? "";
  for (const worker of [TEAM, OTHER]) {
    await call(`${ADMIN_API}/projects/${project}/assignments`, {
      method: "POST",
      token,
      body: JSON.stringify({ user_id: ids[worker], outlet_ids: [ids.outlet] }),
    });
  }
  await importDirectory(o, "price-lists", "external_code,name\nOF-PL,Base\n");
  await importDirectory(o, "prices", "price_list_code,product_code,price\nOF-PL,OF-A,100.00\n");
  await importDirectory(o, "counterparties", "external_code,name\nOF-CP,Oflow LLC\n");
  await importDirectory(
    o,
    "contracts",
    "external_code,name,outlet_code,counterparty_code,price_list_code\nOF-K,Shop contract,OF-1,OF-CP,OF-PL\n",
  );
  await call(`${ADMIN_API}/projects/${project}/order-settings`, {
    method: "PATCH",
    token,
    body: JSON.stringify({ enabled: true, vat_rate: "23" }),
  });
  return o;
}

/** Id of a directory row by its code, from the admin lists (contracts come in a page). */
async function idOf(o: Oflow, list: string, code: string): Promise<string> {
  const body = await call<
    { id: string; external_code: string }[] | { contracts: { id: string; external_code: string }[] }
  >(`${ADMIN_API}/projects/${o.project}/order-directories/${list}`, { token: o.token });
  const rows = Array.isArray(body) ? body : body.contracts;
  const found = rows.find((r) => r.external_code === code);
  expect(found, `${list} ${code}`).toBeDefined();
  return found?.id ?? "";
}

/** «Send» of the app: an order of [quantity] apple juices the phone priced at 100.00. */
async function sendOrder(o: Oflow, email: string, quantity: number): Promise<string> {
  const mobile = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email,
      password: o.passwords[email],
      device: {
        device_id: `e2e-${email}`,
        model: "Pixel 8",
        os_version: "Android 15",
        app_version: "0.5.0",
      },
    }),
  });
  const products = await call<{ products: { id: string; external_code: string }[] }>(
    `${ADMIN_API}/projects/${o.project}/products?search=OF-A`,
    { token: o.token },
  );
  const priceList = await idOf(o, "price-lists", "OF-PL");
  const contract = await idOf(o, "contracts", "OF-K");
  const id = randomUUID();
  // Tomorrow in Warsaw: the earliest delivery date (spec §7.4).
  const tomorrow = new Date(Date.now() + 36 * 3600_000).toLocaleDateString("sv-SE", {
    timeZone: "Europe/Warsaw",
  });
  await call(`${MOBILE_API}/projects/${o.project}/orders/${id}`, {
    method: "PUT",
    token: mobile.access_token,
    headers: { "x-device-time": new Date().toISOString() },
    body: JSON.stringify({
      outlet_id: o.ids.outlet,
      contract_id: contract,
      // The warehouse of the first test.
      warehouse_id: await idOf(o, "warehouses", "OF-W"),
      price_list_id: priceList,
      delivery_date: tomorrow,
      promo_participation: false,
      created_on_device_at: new Date().toISOString(),
      device_total_sum: (quantity * 100).toFixed(2),
      lines: [{ product_id: products.products[0]?.id, quantity, price_list_id: priceList }],
    }),
  });
  return id;
}

/** The import card of [title] on the open section of «Order directories». */
const importCard = (page: Page, title: string) =>
  page.getByLabel(`File: ${title}`).locator("xpath=../..");

async function importOnScreen(page: Page, title: string, name: string, text: string) {
  await page.getByLabel(`File: ${title}`).setInputFiles({
    name,
    mimeType: "text/csv",
    buffer: Buffer.from(text),
  });
  await importCard(page, title).getByRole("button", { name: "Import", exact: true }).click();
}

/** Minutes since midnight in Europe/Warsaw, the zone of the project. */
function warsawMinutes(): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return part("hour") * 60 + part("minute");
}

/** Waits so that the orders and the checks stay within one day in Warsaw («today» moves). */
function awayFromMidnight(): number {
  const m = warsawMinutes();
  if (m >= 23 * 60 + 56) return (24 * 60 + 5 - m) * 60_000;
  if (m < 5) return (5 - m) * 60_000;
  return 0;
}

/** Set by the first test, read by the second one (the tests of a file run in order, one worker). */
let oflow: Oflow;

test("O-2: a stock file with an error row on the screen, the same file again, a full import", async ({
  page,
}) => {
  oflow = await seed();
  await signIn(page, PA, oflow.passwords[PA]);
  await page.getByRole("link", { name: "Oflow Sales", exact: true }).click();
  await goToSection(page, "Order directories");
  await page.getByRole("tab", { name: "Warehouses" }).click();
  await importOnScreen(
    page,
    "Import warehouses",
    "warehouses.csv",
    "external_code,name\nOF-W,Main\n",
  );
  await expect(importCard(page, "Import warehouses").getByRole("status")).toHaveText(
    "Created: 1, updated: 0, unchanged: 0, deactivated: 0",
  );

  // Row 4 has a negative quantity: it is shown with its number and column, the others load.
  const stock = "warehouse_code,product_code,quantity\nOF-W,OF-A,10\nOF-W,OF-B,5\nOF-W,OF-C,-1\n";
  await importOnScreen(page, "Import stock", "stock.csv", stock);
  const card = importCard(page, "Import stock");
  await expect(card.getByRole("status")).toHaveText(
    "Created: 2, updated: 0, unchanged: 0, deactivated: 0, rows with errors: 1",
  );
  const errors = card.getByRole("table", { name: "Rows with errors" });
  await expect(errors.getByRole("row").filter({ hasText: "quantity" })).toContainText("4");
  await expect(errors).toContainText("A whole number from 0");

  // The same file again: nothing new, nothing doubled.
  await importOnScreen(page, "Import stock", "stock.csv", stock);
  await expect(card.getByRole("status")).toHaveText(
    "Created: 0, updated: 0, unchanged: 2, deactivated: 0, rows with errors: 1",
  );

  // The whole warehouse without OF-B: its stock is deactivated (spec R-DATA-5).
  await importOnScreen(
    page,
    "Import stock",
    "stock-2.csv",
    "warehouse_code,product_code,quantity\nOF-W,OF-A,10\nOF-W,OF-C,7\n",
  );
  await expect(card.getByRole("status")).toHaveText(
    "Created: 1, updated: 0, unchanged: 1, deactivated: 1",
  );
  const warehouse = await idOf(oflow, "warehouses", "OF-W");
  const active = await call<{ rows: { product: { external_code: string } }[] }>(
    `${ADMIN_API}/projects/${oflow.project}/order-directories/warehouses/${warehouse}/stock?active=true`,
    { token: oflow.token },
  );
  expect(active.rows.map((s) => s.product.external_code).sort()).toEqual(["OF-A", "OF-C"]);
});

test("O-6, O-12: orders sent through the API take the server's price and reach the report «Orders»", async ({
  page,
}) => {
  const wait = awayFromMidnight();
  test.setTimeout(180_000 + wait);
  await page.waitForTimeout(wait);

  // The price goes up on the server after the phones priced the orders at 100.00 (O-6).
  await importDirectory(oflow, "prices", "price_list_code,product_code,price\nOF-PL,OF-A,110.00\n");
  const team = await sendOrder(oflow, TEAM, 2);
  await sendOrder(oflow, OTHER, 1);
  const sentAt = Date.now();
  const order = await call<{
    total_sum: string;
    device_total_sum: string;
    prices_changed: boolean;
  }>(`${ADMIN_API}/projects/${oflow.project}/orders/${team}`, { token: oflow.token });
  expect(order).toMatchObject({
    total_sum: "220.0000",
    device_total_sum: "200.0000",
    prices_changed: true,
  });

  await signIn(page, PA, oflow.passwords[PA]);
  await page.goto(`/projects/${oflow.project}/orders/${team}`);
  await expect(page.getByRole("status").filter({ hasText: "Prices changed" })).toBeVisible();

  // O-12: the report counts both orders within a minute: the Project admin sees the whole project.
  const openReport = async () => {
    await page.goto(`/projects/${oflow.project}/reports`);
    await page
      .getByRole("table", { name: "Reports" })
      .getByRole("link", { name: "Orders" })
      .click();
    await expect(page.getByRole("heading", { name: "Orders", level: 1 })).toBeVisible();
  };
  await openReport();
  const left = () => Math.max(1_000, FRESHNESS_MS - (Date.now() - sentAt));
  const sum = page.getByLabel("Order sum");
  await expect(async () => {
    await page.reload();
    await expect(sum.first()).toContainText("330", { timeout: 2_000 });
  }).toPass({ timeout: left(), intervals: [1_000, 2_000] });
  const rows = page.getByRole("region", { name: "Orders by staff, outlet and day: rows" });
  await expect(rows.getByRole("row").filter({ hasText: "Team Seller" })).toBeVisible();
  await expect(rows.getByRole("row").filter({ hasText: "Other Seller" })).toBeVisible();
  await signOut(page);

  // The supervisor sees only the team.
  await signIn(page, SUP, oflow.passwords[SUP]);
  await openReport();
  await expect(page.getByLabel("Order sum").first()).toContainText("220");
  await expect(rows.getByRole("row").filter({ hasText: "Team Seller" })).toBeVisible();
  await expect(rows.getByRole("row").filter({ hasText: "Other Seller" })).toHaveCount(0);
});
