// Task 2.8, ADR-0028 п. 8: summary of changes between two versions.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { configChanges } from "./changes.ts";
import type { VisitConfig } from "./generated/visit-config.ts";
import { parseVisitConfig } from "./visit-config.ts";

const fixtures = resolve(import.meta.dirname, "../../../contracts/fixtures/configs");
// biome-ignore lint/suspicious/noExplicitAny: tests edit raw documents freely
type Doc = any;
const standard = (): Doc =>
  JSON.parse(readFileSync(resolve(fixtures, "standard_visit.json"), "utf8"));

/** The document with defaults filled in, as `checkPublication` returns it. */
function parsed(document: Doc): VisitConfig {
  const result = parseVisitConfig(document);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.config;
}

const changes = (before: Doc, after: Doc) => configChanges(parsed(before), parsed(after));

describe("configChanges", () => {
  test("the same document, version stamps and property order aside: no changes", () => {
    const after = standard();
    after.config_version = 8;
    after.published_at = "2026-10-20T10:00:00Z";
    const question = after.templates[0].blocks[1].questions[1];
    after.templates[0].blocks[1].questions[1] = Object.fromEntries(
      Object.entries(question).reverse(),
    );
    expect(changes(standard(), after)).toEqual([]);
  });

  test("a default written out is not a change", () => {
    const before = standard();
    delete before.templates[0].blocks[0].questions[0].allow_gallery;
    const after = standard();
    after.templates[0].blocks[0].questions[0].allow_gallery = false;
    expect(changes(before, after)).toEqual([]);
  });

  test("added and removed questions, blocks and templates, in document order", () => {
    const before = standard();
    const after = standard();
    const [template] = after.templates;
    template.blocks[0].questions.push({ key: "shelf_ok", type: "boolean", label: "Shelf ok?" });
    template.blocks.push({
      key: "extra",
      title: "Extra",
      repeat: { mode: "single" },
      questions: [{ key: "comment", type: "text", label: "Comment" }],
    });
    const removedBlock = template.blocks.splice(1, 1)[0];
    after.templates.push({
      key: "audit",
      title: "Audit",
      blocks: [
        {
          key: "audit_block",
          title: "A",
          repeat: { mode: "single" },
          questions: [{ key: "a", type: "boolean", label: "A" }],
        },
      ],
    });
    const removedTemplates = after.templates.splice(1, before.templates.length - 1);

    const t = template.key;
    expect(changes(before, after)).toEqual([
      { kind: "question", action: "added", template: t, key: "shelf_ok", title: "Shelf ok?" },
      { kind: "block", action: "added", template: t, key: "extra", title: "Extra" },
      { kind: "question", action: "added", template: t, key: "comment", title: "Comment" },
      {
        kind: "block",
        action: "removed",
        template: t,
        key: removedBlock.key,
        title: removedBlock.title,
      },
      ...removedBlock.questions.map((q: Doc) => ({
        kind: "question",
        action: "removed",
        template: t,
        key: q.key,
        title: q.label,
      })),
      { kind: "template", action: "added", template: "audit", key: "audit", title: "Audit" },
      ...removedTemplates.map((r: Doc) => ({
        kind: "template",
        action: "removed",
        template: r.key,
        key: r.key,
        title: r.title,
      })),
    ]);
  });

  test("changed fields and conditions are named apart", () => {
    const before = standard();
    const after = standard();
    const [template] = after.templates;
    template.title = "Standard visit 2";
    template.allow_unplanned = false;
    const price = template.blocks[1].questions[1];
    price.label = "Shelf price";
    price.visible_if = { q: "on_shelf", op: "eq", value: false };
    template.blocks[1].repeat.product_filter = { product_attr: "brand", op: "eq", value: "Acme" };
    template.blocks[0].visible_if = { attr: "chain", op: "eq", value: "Zabka" };
    template.applies_to = { attr: "channel", op: "eq", value: "retail" };

    const t = template.key;
    expect(changes(before, after)).toEqual([
      {
        kind: "template",
        action: "changed",
        template: t,
        key: t,
        title: "Standard visit 2",
        fields: ["allow_unplanned", "title"],
        conditions: ["applies_to"],
      },
      {
        kind: "block",
        action: "changed",
        template: t,
        key: "before",
        title: "Before work",
        conditions: ["visible_if"],
      },
      {
        kind: "block",
        action: "changed",
        template: t,
        key: "availability",
        title: "Availability",
        conditions: ["product_filter"],
      },
      {
        kind: "question",
        action: "changed",
        template: t,
        key: "shelf_price",
        title: "Shelf price",
        fields: ["label"],
        conditions: ["visible_if"],
      },
    ]);
  });

  test("a removed condition and a changed product list", () => {
    const before = standard();
    const after = standard();
    const block = after.templates[0].blocks[1];
    delete block.questions[1].visible_if;
    block.repeat.product_list = "other_list";
    const t = after.templates[0].key;
    expect(changes(before, after)).toEqual([
      {
        kind: "block",
        action: "changed",
        template: t,
        key: "availability",
        title: "Availability",
        fields: ["repeat"],
      },
      {
        kind: "question",
        action: "changed",
        template: t,
        key: "shelf_price",
        title: "Price",
        conditions: ["visible_if"],
      },
    ]);
  });

  test("reordered blocks and questions: `order` of the parent; moved question: `block`", () => {
    const before = standard();
    const after = standard();
    const [template] = after.templates;
    template.blocks.reverse();
    const availability = template.blocks.find((b: Doc) => b.key === "availability");
    // [on_shelf, shelf_price, oos_reason] → [shelf_price, on_shelf], oos_reason moves to `after`.
    const [onShelf, price, moved] = availability.questions;
    availability.questions = [price, onShelf];
    template.blocks.find((b: Doc) => b.key === "after").questions.push(moved);
    const t = template.key;

    const result = changes(before, after);
    expect(result).toContainEqual(
      expect.objectContaining({ kind: "template", key: t, fields: ["order"] }),
    );
    expect(result).toContainEqual(
      expect.objectContaining({ kind: "block", key: "availability", fields: ["order"] }),
    );
    expect(result).toContainEqual(
      expect.objectContaining({ kind: "question", key: moved.key, fields: ["block"] }),
    );
    // Questions that only changed places are not changed themselves.
    expect(result.filter((c) => c.kind === "question")).toHaveLength(1);
  });

  test("a question added in the middle does not reorder the others", () => {
    const before = standard();
    const after = standard();
    after.templates[0].blocks[1].questions.splice(1, 0, {
      key: "facings",
      type: "number",
      label: "Facings",
    });
    expect(changes(before, after)).toEqual([
      {
        kind: "question",
        action: "added",
        template: after.templates[0].key,
        key: "facings",
        title: "Facings",
      },
    ]);
  });

  test("changed options and type parameters are fields", () => {
    const before = standard();
    const after = standard();
    const reason = after.templates[0].blocks[1].questions[2];
    reason.options.push({ key: "damaged", label: "Damaged" });
    expect(changes(before, after)).toEqual([
      expect.objectContaining({ kind: "question", key: reason.key, fields: ["options"] }),
    ]);
  });
});
