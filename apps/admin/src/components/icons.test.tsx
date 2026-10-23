// Icons (ADR-0099): screens take them from the one map, the search field and the empty state show
// theirs, and an icon never changes the accessible name of what it sits in.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { EmptyState } from "./empty-state";
import { AddIcon, NoMatchIcon } from "./icons";
import { SearchInput } from "./search-input";
import { Button } from "./ui/button";

const SRC = join(__dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("icons", () => {
  test("only the map imports lucide-react", () => {
    const direct = sources(SRC)
      .filter((f) => !f.endsWith(join("components", "icons.ts")))
      .filter((f) => !f.endsWith(".test.tsx") && !f.endsWith(".test.ts"))
      .filter((f) => /from "lucide-react(\/[^"]*)?"/.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f));
    expect(direct).toEqual([]);
  });

  test("an icon next to the text is hidden from screen readers", () => {
    render(
      <Button>
        <AddIcon className="size-4" />
        Add outlet
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Add outlet" });
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  test("the search field has the magnifier and stays a search box", () => {
    render(<SearchInput aria-label="Search outlets" placeholder="Code or name" className="w-40" />);
    const box = screen.getByRole("searchbox", { name: "Search outlets" });
    expect(box.className).toContain("pl-8");
    const wrapper = box.parentElement as HTMLElement;
    expect(wrapper.className).toContain("w-40");
    expect(wrapper.querySelector("svg")).not.toBeNull();
  });

  test("the empty state shows its icon above the text", () => {
    const { container } = render(<EmptyState icon={NoMatchIcon}>No outlets match.</EmptyState>);
    expect(screen.getByText("No outlets match.")).toBeTruthy();
    expect(container.querySelector("svg.lucide-search-x")).not.toBeNull();
  });
});
