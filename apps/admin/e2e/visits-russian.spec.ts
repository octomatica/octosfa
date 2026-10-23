// Acceptance of task R.3 (docs/scenarios/i18n-ru.md, ADR-0094): «Русский» in the user menu turns
// every screen to Russian and survives a reload; «System» brings back the browser's English. The
// screenshots of the run are for proofreading the Russian texts. Runs after visits-reports.spec.ts,
// which fills the reports of «Acme Audit». Changes nothing on the stack.
import { expect, type Page, test } from "@playwright/test";
import { projectMenu } from "./api";
import { PASSWORD, USERS } from "./env";

const heading = (page: Page, name: string | RegExp) =>
  expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

test("R.3: the admin in Russian, chosen in the user menu", async ({ page }, testInfo) => {
  const shot = (name: string) =>
    page.screenshot({ path: testInfo.outputPath(`ru-${name}.png`), fullPage: true });

  await page.goto("/login");
  await page.getByLabel("Email").fill(USERS.platformAdmin);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await heading(page, "Clients");

  await page.getByRole("button", { name: /^User menu/ }).click();
  await page.getByRole("group", { name: "Language" }).getByText("Русский", { exact: true }).click();
  await heading(page, "Клиенты");
  await page.keyboard.press("Escape");
  await shot("01-clients");

  await page.getByRole("link", { name: "Журнал доступа" }).click();
  await heading(page, "Журнал доступа");
  await expect(page.getByRole("button", { name: "Выгрузить CSV" })).toBeVisible();
  await shot("02-access-log");

  await page.getByRole("link", { name: "Версии приложения" }).click();
  await heading(page, "Версии приложения");
  await shot("03-app-versions");

  await page.getByRole("link", { name: "Справка", exact: true }).click();
  await heading(page, "Справка");
  // R-7: the article is the Russian one.
  await expect(page.getByRole("article", { name: "Клиенты и проекты" })).toBeVisible();
  await shot("04-help");

  await page.getByRole("link", { name: "Клиенты", exact: true }).click();
  await page.getByRole("link", { name: "Acme", exact: true }).click();
  await shot("05-client");

  const menu = projectMenu(page, "Проект");
  await page.getByRole("link", { name: "Acme Audit", exact: true }).click();
  await expect(menu.getByText("Работа в поле")).toBeVisible();
  await menu.getByRole("link", { name: "Визиты", exact: true }).click();
  await heading(page, "Визиты: Acme Audit");
  await shot("06-visits");

  await menu.getByRole("link", { name: "Пользователи", exact: true }).click();
  await heading(page, "Пользователи: Acme Audit");
  await shot("07-users");

  await menu.getByRole("link", { name: "Настройки", exact: true }).click();
  await heading(page, "Настройки проекта: Acme Audit");
  await shot("08-settings");

  await menu.getByRole("link", { name: "Отчёты", exact: true }).click();
  await heading(page, "Отчёты: Acme Audit");
  await expect(page.getByRole("columnheader", { name: "Виден клиенту" })).toBeVisible();
  await shot("09-reports");

  await page.getByRole("link", { name: /OOS/ }).click();
  const filters = page.getByRole("region", { name: "Фильтры" });
  await expect(filters.getByLabel("Период")).toBeVisible();
  await expect(filters.getByRole("option", { name: "Последние 30 дней" })).toBeAttached();
  const rows = page.getByRole("region", { name: /: строки$/ }).first();
  await expect(rows.getByText("Cola 0.5").first()).toBeVisible();
  await shot("10-report");

  // The choice survives a reload.
  await page.reload();
  await expect(page.getByRole("region", { name: "Фильтры" })).toBeVisible();

  // «System» follows the browser again: English.
  await page.getByRole("button", { name: /^Меню пользователя/ }).click();
  await page.getByRole("group", { name: "Язык" }).getByText("Системный", { exact: true }).click();
  await expect(page.getByRole("region", { name: "Filters" })).toBeVisible();
});
