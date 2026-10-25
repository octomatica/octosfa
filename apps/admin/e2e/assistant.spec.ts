// Acceptance of task A.3 (docs/scenarios/assistant.md, ADR-0122): «Ask assistant» of the top bar
// against the API with the fake Claude API of the run (fake-anthropic.mjs). A-1: the answer in
// Russian with the link to the article and the button to the screen, an invented address removed;
// A-3: a follow-up question goes with the conversation, which survives another screen; A-4: the
// observer gets no link to an article of the Project admin and no screen buttons. Moves between
// screens are clicks: a `goto` reloads the page, and a reload ends the conversation (В2). Changes no
// data.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { adminLogin, goToSection, signIn } from "./api";
import { PASSWORD, USERS } from "./env";

const retailOf = async (email: string) =>
  (await adminLogin(email, PASSWORD)).user.memberships[0]?.project_id ?? "";

async function ask(page: Page, panel: Locator, label: string, question: string) {
  await panel.getByRole("textbox", { name: label }).fill(question);
  await page.keyboard.press("Enter");
}

test.describe("in Russian", () => {
  test.use({ locale: "ru-RU" });

  test("A-1: the answer with the article and the screen", async ({ page }) => {
    const retail = await retailOf(USERS.projectAdmin);
    await page.goto("/login");
    await page.getByLabel("Email").fill(USERS.projectAdmin);
    await page.getByLabel("Пароль").fill(PASSWORD);
    await page.getByRole("button", { name: "Войти" }).click();
    await page.waitForURL((url) => url.pathname !== "/login");
    await page.goto(`/projects/${retail}/outlets`);

    await page.getByRole("button", { name: "Спросить помощника" }).click();
    const panel = page.getByRole("complementary", { name: "Помощник" });
    // The suggestions are the headings of the article of the screen.
    const suggestions = panel.getByRole("region", { name: "Для этого экрана" });
    await expect(
      suggestions.getByRole("button", { name: "Загрузить точки из файла" }),
    ).toBeVisible();
    await ask(page, panel, "Ваш вопрос", "Как загрузить точки из Excel?");

    const answer = panel.getByRole("list", { name: "Разговор" });
    await expect(
      answer.getByText("Нажмите Импорт и выберите файл.", { exact: false }),
    ).toBeVisible();
    // The invented address is no link, its text stays.
    await expect(answer.getByText("Подробнее — на сайте.", { exact: false })).toBeVisible();
    await expect(answer.getByRole("link", { name: "сайте" })).toHaveCount(0);
    const articles = answer.getByRole("navigation", { name: "Статьи справки" });
    await expect(articles.getByRole("link", { name: "Точки" })).toBeVisible();
    await expect(answer.getByRole("button", { name: "Полезно", exact: true })).toBeVisible();

    // The link opens the article in Help, the panel stays; the button goes back to the screen.
    await articles.getByRole("link", { name: "Точки" }).click();
    await expect(page).toHaveURL(/\/help\?article=project-admin%2Foutlets/);
    await expect(page.getByRole("article", { name: "Точки" })).toBeVisible();
    await answer.getByRole("button", { name: "Открыть «Точки»" }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${retail}/outlets$`));
    await expect(panel).toBeVisible();
  });
});

test("A-3: the follow-up question and another screen", async ({ page }) => {
  const retail = await retailOf(USERS.projectAdmin);
  await signIn(page, USERS.projectAdmin);
  await page.goto(`/projects/${retail}/outlets`);
  await page.getByRole("button", { name: "Ask assistant" }).click();
  const panel = page.getByRole("complementary", { name: "Assistant" });
  await ask(page, panel, "Your question", "How do I import outlets from Excel?");
  await expect(panel.getByRole("button", { name: "Helpful", exact: true })).toHaveCount(1);

  // Another screen: the panel and the conversation stay.
  await goToSection(page, "Visits");
  await expect(page).toHaveURL(new RegExp(`/projects/${retail}/visits`));
  await expect(panel.getByText("How do I import outlets from Excel?")).toBeVisible();
  await ask(page, panel, "Your question", "And if the file has errors?");
  await expect(panel.getByText("Taking your earlier questions (1) into account:")).toBeVisible();
  await expect(
    panel.getByText("Rows with errors are not imported", { exact: false }),
  ).toBeVisible();

  await panel.getByRole("button", { name: "Not helpful" }).last().click();
  await expect(panel.getByText("Thanks for the rating")).toBeVisible();
  await panel.getByRole("button", { name: "New conversation" }).click();
  await expect(panel.getByRole("list", { name: "Conversation" })).toHaveCount(0);
});

test("A-4: the observer gets no article and no screen of the Project admin", async ({ page }) => {
  await signIn(page, USERS.observer);
  await page.getByRole("button", { name: "Ask assistant" }).click();
  const panel = page.getByRole("complementary", { name: "Assistant" });
  await ask(page, panel, "Your question", "How do I change the visit template?");
  const answer = panel.getByRole("list", { name: "Conversation" });
  await expect(answer.getByText("Your role cannot do this", { exact: false })).toBeVisible();
  await expect(answer.getByRole("button", { name: "Helpful", exact: true })).toBeVisible();
  // The link to the article of the Project admin is removed, its text stays.
  await expect(answer.getByText("See Visit template.", { exact: false })).toBeVisible();
  await expect(answer.getByRole("link")).toHaveCount(0);
  await expect(answer.getByRole("navigation", { name: "Go to the screen" })).toHaveCount(0);
});
