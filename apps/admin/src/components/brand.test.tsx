import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Brand } from "./brand";

test("the product icon goes with the app's name and is decorative", () => {
  const { container } = render(<Brand />);
  expect(screen.getByText("OctoSFA Admin").tagName).toBe("SPAN");
  const icon = container.querySelector("img");
  expect(icon?.getAttribute("src")).toMatch(/octosfa-logo\.svg$/);
  // The name is right next to it, so screen readers skip the image.
  expect(screen.queryByRole("img")).toBeNull();
});
