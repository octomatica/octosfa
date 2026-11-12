// Task O.10 (docs/scenarios/orders.md, O-6, O-10, O-11, RFC-7 «Админка», ADR-0136): the order list,
// the card and Excel by role. A client «Olist» of its own is set up through the admin API as
// Platform admin: a Project admin, a supervisor with a field worker of their team, a field worker of
// no team and a client observer. The directories and two accepted orders are written straight into
// the tables (as O.7 leaves them, prices of the phone and the server apart for one); the project
// has orders on and hides staff names for the observer. Turned off, «Orders» leaves the menu but
// the list and the card still open by a link (ADR-0136 п. 7). Excel is prepared by the worker of
// the stand. Touches no project of «Acme».
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { ADMIN_API, adminLogin, call, goToSection, projectMenu, signIn, signOut } from "./api";
import { PASSWORD, USERS } from "./env";

// Required at run time: Playwright's own loader cannot link exceljs' dependencies as an import.
const ExcelJS = createRequire(import.meta.url)("exceljs") as typeof import("exceljs");

const PA = "olist-pa@e2e.test";
const SUP = "olist-sup@e2e.test";
const TEAM = "olist-team@e2e.test";
const OTHER = "olist-other@e2e.test";
const CLIENT = "olist-client@e2e.test";

interface Olist {
  project: string;
  orders: { team: string; other: string };
  passwords: Record<string, string>;
}

async function seed(): Promise<Olist> {
  const { access_token: token } = await adminLogin(USERS.platformAdmin, PASSWORD);
  const tenant = await call<{ id: string }>(`${ADMIN_API}/tenants`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Olist" }),
  });
  const { id: project } = await call<{ id: string }>(`${ADMIN_API}/tenants/${tenant.id}/projects`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Olist Sales", timezone: "Europe/Warsaw" }),
  });
  const passwords: Record<string, string> = {};
  const ids: Record<string, string> = {};
  for (const [email, name, role, boss] of [
    [PA, "Olist Admin", "project_admin", null],
    [SUP, "Olist Super", "supervisor", null],
    [TEAM, "Team Seller", "field_worker", SUP],
    [OTHER, "Other Seller", "field_worker", null],
    [CLIENT, "Olist Client", "observer", null],
  ] as const) {
    const created = await call<{ user: { id: string }; password: string | null }>(
      `${ADMIN_API}/projects/${project}/users`,
      {
        method: "POST",
        token,
        body: JSON.stringify({
          email,
          name,
          role,
          supervisor_id: boss ? (ids[boss] ?? null) : null,
        }),
      },
    );
    passwords[email] = created.password ?? "";
    ids[email] = created.user.id;
  }

  const orders = { team: randomUUID(), other: randomUUID() };
  const db = new pg.Client({ connectionString: process.env.E2E_OWNER_DATABASE_URL });
  await db.connect();
  try {
    const [outlet, product, priceList, warehouse, counterparty, contract] = Array.from(
      { length: 6 },
      () => randomUUID(),
    );
    const t = tenant.id;
    await db.query(
      `UPDATE project SET hide_staff_names = true, orders_enabled = true, order_vat_rate = 23
       WHERE id = $1`,
      [project],
    );
    await db.query(
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
       VALUES ($1, $2, $3, 'OL-1', 'Olist shop', 'Europe/Warsaw')`,
      [outlet, t, project],
    );
    await db.query(
      `INSERT INTO product (id, tenant_id, project_id, external_code, name, weight_kg, active)
       VALUES ($1, $2, $3, 'OL-SKU', 'Apple juice', 1, true)`,
      [product, t, project],
    );
    for (const [table, id, code, name] of [
      ["price_list", priceList, "OL-PL", "Base"],
      ["warehouse", warehouse, "OL-W", "Central"],
      ["counterparty", counterparty, "OL-CP", "Olist LLC"],
    ] as const) {
      await db.query(
        `INSERT INTO ${table} (id, tenant_id, project_id, external_code, name)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, t, project, code, name],
      );
    }
    await db.query(
      `INSERT INTO contract (id, tenant_id, project_id, external_code, name, outlet_id,
                             counterparty_id, price_list_id, active)
       VALUES ($1, $2, $3, 'OL-K', 'Shop contract', $4, $5, $6, true)`,
      [contract, t, project, outlet, counterparty, priceList],
    );
    // The team's order: prices changed (the phone had 100.00), sent. The other one: failed.
    for (const [orderId, n, email, device, transfer, accepted] of [
      [orders.team, 1, TEAM, "100.00", "sent", "2026-11-12T08:05:00Z"],
      [orders.other, 2, OTHER, "110.00", "failed", "2026-11-12T08:10:00Z"],
    ] as const) {
      await db.query(
        `INSERT INTO sales_order (id, tenant_id, project_id, number, user_id, outlet_id, contract_id,
           warehouse_id, price_list_id, delivery_date, currency, line_count, total_quantity,
           total_sum, total_vat, total_weight_kg, device_total_sum, prices_changed, content_hash,
           created_on_device_at, accepted_at, transfer_status, transfer_attempts, transfer_error,
           transferred_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, '2026-11-20', 'PLN', 1, 10, 110, 20.57, 10,
           $10, $13, $15, '2026-11-12T08:00:00Z', $12, $11, 1, $14, $16)`,
        [
          orderId,
          t,
          project,
          n,
          ids[email],
          outlet,
          contract,
          warehouse,
          priceList,
          device,
          transfer,
          accepted,
          Number(device) !== 110,
          transfer === "failed" ? "HTTP 500" : null,
          `e2e-${orderId}`,
          transfer === "sent" ? "2026-11-12T08:06:00Z" : null,
        ],
      );
      await db.query(
        `INSERT INTO sales_order_line (tenant_id, project_id, order_id, position, product_id,
           quantity, price_list_id, unit_price, discounted_unit_price, line_sum, vat_rate, vat,
           weight_kg)
         VALUES ($1, $2, $3, 0, $4, 10, $5, 11, 11, 110, 23, 20.57, 10)`,
        [t, project, orderId, product, priceList],
      );
    }
  } finally {
    await db.end();
  }
  return { project, orders, passwords };
}

/** «Excel» of the screen as the worker prepared it: its sheets by name. */
async function excel(page: Page) {
  await page.getByRole("button", { name: "Excel" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "The file is ready" })).toBeVisible({
    timeout: 60_000,
  });
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download" }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/^Orders .*\.xlsx$/);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await saved.path());
  await dialog.getByRole("button", { name: "Close" }).click();
  expect(workbook.worksheets.map((s) => s.name)).toEqual(["Orders", "Lines", "Parameters"]);
  const sheet = workbook.getWorksheet("Orders");
  // `values` of a row is sparse (from 1): `Array.from` makes its holes undefined.
  const header = Array.from((sheet?.getRow(1).values as unknown[]) ?? []);
  const rows: Record<string, unknown>[] = [];
  sheet?.eachRow((row, n) => {
    if (n === 1) return;
    const values = row.values as unknown[];
    rows.push(Object.fromEntries(header.map((h, i) => [String(h), values[i]])));
  });
  return rows;
}

const grid = (page: Page) => page.getByRole("region", { name: "Orders" });

test("O-10, O-11: the order list, the card and Excel by role", async ({ page }) => {
  const olist = await seed();

  // The Project admin: every order; the card with «Prices changed» and «Retry transfer».
  await signIn(page, PA, olist.passwords[PA]);
  await page.getByRole("link", { name: "Olist Sales", exact: true }).click();
  await goToSection(page, "Orders");
  await expect(page.getByRole("heading", { name: "Orders: Olist Sales" })).toBeVisible();
  await expect(grid(page).getByText("Team Seller")).toBeVisible();
  await expect(grid(page).getByText("Other Seller")).toBeVisible();
  await page.getByLabel("Transfer").selectOption({ label: "Failed" });
  await expect(grid(page).getByText("Team Seller")).toHaveCount(0);
  await expect(grid(page).getByText("Other Seller")).toBeVisible();
  const failedOnly = await excel(page);
  expect(failedOnly.map((r) => [r.Number, r.Employee, r.Transfer])).toEqual([
    [2, "Other Seller", "Failed"],
  ]);
  await page.getByRole("button", { name: "Clear filters" }).click();
  const all = await excel(page);
  expect(all.map((r) => r.Number)).toEqual([2, 1]);

  // «Retry transfer» needs the webhook (ADR-0134 п. 8).
  const { access_token: pa } = await adminLogin(PA, olist.passwords[PA] ?? "");
  await call(`${ADMIN_API}/projects/${olist.project}/order-connector`, {
    method: "PUT",
    token: pa,
    body: JSON.stringify({ connector: "webhook", webhook_url: "https://erp.example.com/orders" }),
  });
  await grid(page).getByRole("link", { name: "Open order No. 1" }).click();
  await expect(
    page.getByRole("heading", { name: "Order No. 1 · OL-1 · Olist shop" }),
  ).toBeVisible();
  await expect(page.getByLabel("Order details").getByText("OL-K · Shop contract")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Prices changed" })).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Lines" }).getByText("OL-SKU · Apple juice"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Retry transfer" }).click();
  await expect(page.getByText("The order is queued for a new transfer.")).toBeVisible();
  await signOut(page);

  // A supervisor: their team's order only; another one by a direct link — «No such order».
  await signIn(page, SUP, olist.passwords[SUP]);
  await page.goto(`/projects/${olist.project}/orders`);
  await expect(grid(page).getByText("Team Seller")).toBeVisible();
  await expect(grid(page).getByText("Other Seller")).toHaveCount(0);
  const team = await excel(page);
  expect(team.map((r) => [r.Number, r.Employee])).toEqual([[1, "Team Seller"]]);
  await page.goto(`/projects/${olist.project}/orders/${olist.orders.other}`);
  await expect(page.getByText("No such order in this project.")).toBeVisible();
  await signOut(page);

  // The client observer: every order, read only, names hidden on the screen and in the file.
  await signIn(page, CLIENT, olist.passwords[CLIENT]);
  await page.goto(`/projects/${olist.project}/orders`);
  await expect(grid(page).getByText("Staff member")).toHaveCount(2);
  await expect(page.getByLabel("Employee")).toHaveCount(0);
  const client = await excel(page);
  expect(client.map((r) => r.Employee)).toEqual(["Staff member", "Staff member"]);
  await grid(page).getByRole("link", { name: "Open order No. 2" }).click();
  await expect(
    page.getByLabel("Transfer to the accounting system").getByText("HTTP 500"),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry transfer" })).toHaveCount(0);
  await signOut(page);

  // Orders turned off: no «Orders» in the menu; the accepted orders still open by a link.
  await call(`${ADMIN_API}/projects/${olist.project}/order-settings`, {
    method: "PATCH",
    token: pa,
    body: JSON.stringify({ enabled: false }),
  });
  await signIn(page, PA, olist.passwords[PA]);
  await page.getByRole("link", { name: "Olist Sales", exact: true }).click();
  await expect(projectMenu(page).getByRole("link", { name: "Visits" })).toBeVisible();
  await expect(projectMenu(page).getByRole("link", { name: "Orders" })).toHaveCount(0);
  await page.goto(`/projects/${olist.project}/orders`);
  await expect(grid(page).getByText("Team Seller")).toBeVisible();
  await page.goto(`/projects/${olist.project}/orders/${olist.orders.team}`);
  await expect(
    page.getByRole("heading", { name: "Order No. 1 · OL-1 · Olist shop" }),
  ).toBeVisible();
  await expect(page.getByLabel("Order details").getByText("OL-K · Shop contract")).toBeVisible();
});
