import type { Condition } from "@sfa/config";
import { describe, expect, test } from "vitest";
import { conditionTemplate } from "../testing/condition-config";
import {
  conditionNames,
  conditionText,
  describeCondition,
  describePlace,
  joinParts,
} from "./condition-text";

const names = conditionNames(conditionTemplate());
const text = (c: unknown) => conditionText(c as Condition, names);

describe("conditionText", () => {
  test("the RFC-4 example: questions by label, a boolean as Yes/No, attributes by key", () => {
    expect(
      joinParts(
        describePlace(
          "visible_if",
          {
            all: [
              { q: "on_shelf", op: "eq", value: false },
              { attr: "format", op: "in", value: ["super", "hyper"] },
            ],
          },
          names,
        ),
      ),
    ).toBe("Show if On shelf? = No and format in (super, hyper)");
  });

  test("options by their label; an unknown option or question by key", () => {
    expect(text({ q: "store_type", op: "nin", value: ["super", "hyper"] })).toBe(
      "Store type not in (Super, Hyper)",
    );
    expect(text({ q: "displays", op: "contains", value: "pallet" })).toBe(
      "Displays includes Pallet",
    );
    expect(text({ q: "store_type", op: "eq", value: "mini" })).toBe("Store type = mini");
    expect(text({ q: "gone", op: "neq", value: true })).toBe("gone ≠ true");
  });

  test("every operator", () => {
    expect(text({ q: "shelf_price", op: "gt", value: "10.5" })).toBe("Price > 10.5");
    expect(text({ q: "facings", op: "gte", value: 2 })).toBe("Facings ≥ 2");
    expect(text({ q: "promo_start", op: "lt", value: "2026-11-01" })).toBe(
      "Promo start < 2026-11-01",
    );
    expect(text({ q: "facings", op: "lte", value: 9 })).toBe("Facings ≤ 9");
    expect(text({ q: "shelf_photo", op: "answered" })).toBe("Shelf photo is answered");
    expect(text({ product_attr: "brand", op: "not_answered" })).toBe("brand is not answered");
    expect(text({ q: "comment", op: "eq", value: "ok" })).toBe("Comment = ok");
  });

  test("a value not filled in yet reads as ?", () => {
    expect(text({ q: "facings", op: "gt" })).toBe("Facings > ?");
    expect(text({ attr: "city", op: "in", value: [] })).toBe("city in (?)");
    expect(text({ attr: "city", op: "eq", value: { a: 1 } })).toBe("city = ?");
  });

  test("nested groups of more than one item are in parentheses, a single item is not", () => {
    expect(
      text({
        any: [
          { attr: "chain", op: "eq", value: "A" },
          {
            all: [
              { q: "promo_present", op: "eq", value: true },
              { any: [{ attr: "city", op: "eq", value: "Kraków" }] },
            ],
          },
        ],
      }),
    ).toBe("chain = A or (Promo present? = Yes and city = Kraków)");
  });

  test("not and unrecognized forms", () => {
    expect(text({ not: { attr: "chain", op: "eq", value: "A" } })).toBe("not (chain = A)");
    expect(text({ all: [] })).toBe("an unrecognized condition");
    expect(text({ any: "x" })).toBe("an unrecognized condition");
    expect(text({ attr: "chain", op: "like", value: "A" })).toBe("an unrecognized condition");
    expect(text({ op: "eq", value: "A" })).toBe("an unrecognized condition");
    expect(text(null)).toBe("an unrecognized condition");
  });

  test("parts mark the sources and the values", () => {
    expect(describeCondition({ q: "on_shelf", op: "eq", value: true }, names)).toEqual([
      { text: "On shelf?", kind: "source" },
      { text: " =", kind: "plain" },
      { text: " ", kind: "plain" },
      { text: "Yes", kind: "value" },
    ]);
  });

  test("without a template every source is named by key", () => {
    expect(conditionText({ q: "on_shelf", op: "eq", value: true }, conditionNames(undefined))).toBe(
      "on_shelf = true",
    );
  });

  test("the first question of a key names it", () => {
    const template = conditionTemplate();
    template.blocks[2]?.questions.push({
      key: "on_shelf",
      type: "boolean",
      label: "Duplicate",
      required: false,
    });
    expect(conditionNames(template).questions.get("on_shelf")?.label).toBe("On shelf?");
  });
});

describe("describePlace", () => {
  test("leading words by place, and what no condition means", () => {
    const c: Condition = { attr: "channel", op: "eq", value: "retail" };
    expect(joinParts(describePlace("applies_to", c, names))).toBe(
      "Use at outlets where channel = retail",
    );
    expect(joinParts(describePlace("product_filter", c, names))).toBe(
      "Only SKU where channel = retail",
    );
    expect(joinParts(describePlace("visible_if", undefined, names))).toBe("Always shown");
    expect(joinParts(describePlace("applies_to", undefined, names))).toBe("Use at every outlet");
    expect(joinParts(describePlace("product_filter", undefined, names))).toBe(
      "Every SKU of the list",
    );
  });
});
