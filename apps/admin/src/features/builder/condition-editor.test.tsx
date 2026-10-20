// The condition editor alone (task 2.10): lists of options and yes/no, a read-only part removed, and
// a condition that changed in the draft elsewhere.
import type { Condition } from "@sfa/config";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { projectCatalog } from "@/lib/builder/preview";
import { conditionTemplate } from "@/testing/condition-config";
import { ConditionEditor } from "./condition-editor";
import { BuilderContext, type BuilderState } from "./context";

const state = { catalog: projectCatalog([], []) } as unknown as BuilderState;

function editor(condition: unknown, onChange = vi.fn()) {
  const view = (c: unknown) => (
    <BuilderContext.Provider value={state}>
      <ConditionEditor
        title="Show if…"
        kind="visible_if"
        place={{ kind: "question", block: 2, question: 4 }}
        template={conditionTemplate()}
        condition={c}
        onChange={onChange}
      />
    </BuilderContext.Provider>
  );
  const result = render(view(condition));
  return { onChange, rerender: (c: unknown) => result.rerender(view(c)) };
}

const words = () => screen.getByLabelText("In words").textContent;

describe("ConditionEditor", () => {
  test("in / not in over options and yes/no are chosen by checkboxes", async () => {
    const { onChange } = editor({ q: "store_type", op: "in", value: ["super"] });
    const values = screen.getByRole("group", { name: "Values" });
    await userEvent.click(within(values).getByRole("checkbox", { name: "Hyper" }));
    expect(onChange).toHaveBeenLastCalledWith({
      q: "store_type",
      op: "in",
      value: ["super", "hyper"],
    });
    await userEvent.click(within(values).getByRole("checkbox", { name: "Super" }));
    await userEvent.click(within(values).getByRole("checkbox", { name: "Hyper" }));
    expect(onChange).toHaveBeenLastCalledWith({ q: "store_type", op: "in" });
    expect(screen.getByText("Enter a value.")).toBeTruthy();

    await userEvent.selectOptions(screen.getByLabelText("Source"), "q:promo_present");
    await userEvent.selectOptions(screen.getByLabelText("Operator"), "nin");
    await userEvent.click(screen.getByRole("checkbox", { name: "No" }));
    expect(onChange).toHaveBeenLastCalledWith({ q: "promo_present", op: "nin", value: [false] });
    expect(words()).toBe("Show if Promo present? not in (No)");
  });

  test("a read-only part is removed; a condition changed elsewhere opens anew", async () => {
    const not: Condition = { not: { attr: "city", op: "eq", value: "Warsaw" } };
    const { onChange, rerender } = editor({ all: [not, { attr: "chain", op: "eq", value: "A" }] });
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onChange).toHaveBeenLastCalledWith({ all: [{ attr: "chain", op: "eq", value: "A" }] });
    rerender({ attr: "city", op: "neq", value: "Kyiv" });
    expect(words()).toBe("Show if city ≠ Kyiv");
    // What the editor itself saved does not reopen it.
    rerender({ all: [{ attr: "chain", op: "eq", value: "A" }] });
    expect(words()).toBe("Show if chain = A");
  });

  test("a value that is not a scalar of its field shows empty", () => {
    editor({ attr: "city", op: "eq", value: ["a"] });
    expect((screen.getByLabelText("Value") as HTMLInputElement).value).toBe("");
    expect(screen.getByText("Not a value of this source.")).toBeTruthy();
  });
});
