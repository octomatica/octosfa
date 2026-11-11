// Task O.9 (docs/scenarios/orders.md, O-1, RFC-7 «Настройки проекта», «Справочники: загрузка»,
// ADR-0135): «Orders» end to end. A client «Ord» of its own is set up through the admin API as
// Platform admin: a project with a Project admin and a field worker. The Project admin cannot turn
// orders on without the VAT rate, turns them on with it and gives the field worker «Can create
// orders» on the card: only then does the phone's pull carry `settings.orders.enabled`. Then a price
// list file is imported on «Order directories» and its prices open from the list. Touches no
// project of «Acme».
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { expect, test } from "@playwright/test";
import { ADMIN_API, adminLogin, call, goToSection, MOBILE_API, signIn } from "./api";
import { PASSWORD, USERS } from "./env";

const PA = "ord-pa@e2e.test";
const FIELD = "ord-field@e2e.test";

interface Ord {
  project: string;
  field: string;
  passwords: Record<string, string>;
}

async function seed(): Promise<Ord> {
  const { access_token: token } = await adminLogin(USERS.platformAdmin, PASSWORD);
  const tenant = await call<{ id: string }>(`${ADMIN_API}/tenants`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Ord" }),
  });
  const { id: project } = await call<{ id: string }>(`${ADMIN_API}/tenants/${tenant.id}/projects`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Ord Sales", timezone: "Europe/Warsaw" }),
  });
  const passwords: Record<string, string> = {};
  let field = "";
  for (const [email, name, role] of [
    [PA, "Ord Admin", "project_admin"],
    [FIELD, "Ord Worker", "field_worker"],
  ] as const) {
    const created = await call<{ user: { id: string }; password: string | null }>(
      `${ADMIN_API}/projects/${project}/users`,
      { method: "POST", token, body: JSON.stringify({ email, name, role, supervisor_id: null }) },
    );
    passwords[email] = created.password ?? "";
    if (email === FIELD) field = created.user.id;
  }
  // A SKU for the prices of the file.
  await call(`${ADMIN_API}/projects/${project}/products/import`, {
    method: "POST",
    token,
    body: JSON.stringify({
      format: "csv",
      content_base64: Buffer.from("external_code,name\nORD-1,Orange juice\n").toString("base64"),
    }),
  });
  return { project, field, passwords };
}

/** `settings.orders.enabled` of the field worker's next sync. */
async function phoneOrders(ord: Ord): Promise<boolean> {
  const { access_token: token } = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email: FIELD,
      password: ord.passwords[FIELD],
      device: {
        device_id: "e2e-ord",
        model: "Pixel 8",
        os_version: "Android 15",
        app_version: "0.5.0",
      },
    }),
  });
  const pull = await call<{ settings: { orders: { enabled: boolean } } }>(
    `${MOBILE_API}/projects/${ord.project}/sync/pull`,
    { method: "POST", token, body: JSON.stringify({ streams: {} }) },
  );
  return pull.settings.orders.enabled;
}

test("orders are turned on with the VAT rate and «Can create orders»; a price list is imported", async ({
  page,
}) => {
  const ord = await seed();
  expect(await phoneOrders(ord)).toBe(false);

  await signIn(page, PA, ord.passwords[PA]);
  await page.getByRole("link", { name: "Ord Sales", exact: true }).click();
  await goToSection(page, "Settings");
  const form = page.getByRole("form", { name: "Orders" });
  const toggle = form.getByRole("switch", { name: "Orders on" });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Set the VAT rate to turn orders on")).toBeVisible();

  await form.getByLabel("VAT rate").fill("22");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Saved")).toBeVisible();
  // Orders are on, but the field worker has no «Can create orders» yet.
  expect(await phoneOrders(ord)).toBe(false);

  // The connector: «Webhook» with its address; the secret is shown once (O.8, ADR-0134).
  const connector = page.getByRole("form", { name: "Connector" });
  await connector.getByRole("radio", { name: /Webhook/ }).check();
  await connector.getByLabel("Webhook address").fill("https://erp.example.com/orders");
  await connector.getByRole("button", { name: "Save" }).click();
  const shown = page.getByRole("status", { name: "New webhook secret" });
  const secret = await shown.getByLabel("Webhook secret").inputValue();
  expect(secret).toMatch(/^whsec_/);
  await shown.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(`${secret.slice(0, 12)}…`)).toBeVisible();
  const { access_token: token } = await adminLogin(PA, ord.passwords[PA] ?? "");
  expect(
    await call<{ connector: string; webhook_url: string }>(
      `${ADMIN_API}/projects/${ord.project}/order-connector`,
      { token },
    ),
  ).toMatchObject({ connector: "webhook", webhook_url: "https://erp.example.com/orders" });

  await page.goto(`/projects/${ord.project}/users/${ord.field}`);
  const card = page.getByRole("form", { name: "User" });
  await card.getByRole("checkbox", { name: /Can create orders/ }).check();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  expect(await phoneOrders(ord)).toBe(true);

  // A price list and its prices from files; the list shows the price as the API stores it.
  await goToSection(page, "Order directories");
  await page.getByRole("tab", { name: "Price lists" }).click();
  await page.getByLabel("File: Import price lists").setInputFiles({
    name: "price-lists.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("external_code,name\nBASE,Base prices\n"),
  });
  const lists = page.getByLabel("File: Import price lists").locator("xpath=../..");
  await lists.getByRole("button", { name: "Import", exact: true }).click();
  await expect(lists.getByRole("status")).toHaveText(
    "Created: 1, updated: 0, unchanged: 0, deactivated: 0",
  );
  await page.getByLabel("File: Import prices").setInputFiles({
    name: "prices.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("price_list_code,product_code,price\nBASE,ORD-1,12.50\n"),
  });
  const prices = page.getByLabel("File: Import prices").locator("xpath=../..");
  await prices.getByRole("button", { name: "Import", exact: true }).click();
  await expect(prices.getByRole("status")).toHaveText(
    "Created: 1, updated: 0, unchanged: 0, deactivated: 0",
  );

  const table = page.getByRole("table", { name: "Price lists" });
  await expect(table.getByText("BASE", { exact: true })).toBeVisible();
  await table.getByRole("button", { name: "Prices" }).click();
  const rows = page.getByRole("table", { name: /Prices of BASE/ });
  await expect(rows.getByText("ORD-1 · Orange juice")).toBeVisible();
  await expect(rows.getByText("12.5", { exact: true })).toBeVisible();
});
