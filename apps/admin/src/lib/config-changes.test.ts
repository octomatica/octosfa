import { describe, expect, test } from "vitest";
import { type ConfigChange, describeChange, summarizeChanges } from "./config-changes";

const change = (c: Partial<ConfigChange>): ConfigChange => ({
  kind: "question",
  action: "added",
  template: "visit",
  key: "k",
  title: "T",
  ...c,
});

describe("summarizeChanges", () => {
  test("counts by action and kind, then conditions by element (RFC-4 example)", () => {
    expect(
      summarizeChanges([
        change({ title: "Fridge ok?" }),
        change({ title: "Facings" }),
        change({ action: "changed", title: "Price", conditions: ["visible_if"] }),
        change({ kind: "block", action: "changed", title: "Promo", fields: ["title"] }),
        change({ kind: "template", action: "removed", title: "Audit" }),
      ]),
    ).toBe("2 questions added, 1 template removed, 1 block changed, condition changed at “Price”");
  });

  test("no changes", () => {
    expect(summarizeChanges([])).toBe("No changes against the previous version");
  });
});

describe("describeChange", () => {
  test("added and removed elements", () => {
    expect(describeChange(change({ title: "Fridge ok?" }))).toBe("Question “Fridge ok?” added");
    expect(describeChange(change({ kind: "block", action: "removed", title: "Promo" }))).toBe(
      "Block “Promo” removed",
    );
  });

  test("changed fields and conditions", () => {
    expect(
      describeChange(
        change({
          kind: "template",
          action: "changed",
          title: "Visit",
          fields: ["order", "title"],
          conditions: ["applies_to"],
        }),
      ),
    ).toBe("Template “Visit” changed: order, title, condition applies_to");
  });
});
