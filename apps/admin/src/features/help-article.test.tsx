import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { HelpArticleView } from "./help-article";

const article = (body: string) => ({
  id: "faq",
  section: undefined,
  title: "Questions",
  roles: ["observer" as const],
  routes: [],
  order: 0,
  body,
});

test("an outside link opens in a new tab; an anchor stays on the page", () => {
  render(<HelpArticleView article={article("[Site](https://example.com) and [up](#top)")} />);
  const site = screen.getByRole("link", { name: "Site" });
  expect(site.getAttribute("target")).toBe("_blank");
  expect(site.getAttribute("rel")).toBe("noreferrer");
  expect(screen.getByRole("link", { name: "up" }).getAttribute("target")).toBeNull();
});

test("a javascript: link loses its address", () => {
  render(<HelpArticleView article={article("[Run](javascript:alert(1))")} />);
  expect(screen.getByText("Run").getAttribute("href")).toBe("");
});

test("raw HTML of an article is not rendered as HTML", () => {
  const { container } = render(
    <HelpArticleView article={article('Text <img src="x" onerror="alert(1)"> <b>bold</b>')} />,
  );
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("b")).toBeNull();
});

test("Markdown becomes headings and lists under the title", () => {
  render(<HelpArticleView article={article("## Part\n\n- one\n- two")} />);
  expect(screen.getByRole("heading", { name: "Questions" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Part" })).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
});
