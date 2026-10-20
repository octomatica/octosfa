// The tree of the visit builder and operations on it (task 2.9): round trip without losing fields,
// moves within and between blocks, removal, keys from text, unique keys, keys locked once published.
import { describe, expect, test } from "vitest";
import {
  addBlock,
  addOption,
  addQuestion,
  addTemplate,
  applyDrop,
  type BuilderDoc,
  blockEndId,
  canDrop,
  fromDocument,
  isKeyEditable,
  isTypeEditable,
  locate,
  moveBlock,
  moveOption,
  moveQuestion,
  nodeAtPath,
  nodeName,
  removeNode,
  setKey,
  setQuestionType,
  setRepeat,
  setText,
  takenKeys,
  toDocument,
  updateNode,
  updateRoot,
} from "./document";
import { NO_PUBLISHED_KEYS, publishedKeys } from "./keys";

const DOCUMENT = {
  schema_version: 1,
  config_version: 3,
  currency: "EUR",
  templates: [
    {
      key: "visit",
      title: "Visit",
      applies_to: { attr: "format", op: "eq", value: "super" },
      allow_unplanned: true,
      blocks: [
        {
          key: "before",
          title: "Before",
          required: true,
          repeat: { mode: "single" },
          questions: [
            { key: "photo_before", type: "photo", label: "Shelf", min_count: 1 },
            {
              key: "promo",
              type: "select",
              label: "Promo",
              options: [
                { key: "none", label: "None" },
                { key: "leaflet", label: "Leaflet" },
              ],
              visible_if: { q: "photo_before", op: "answered" },
            },
          ],
        },
        {
          key: "sku",
          title: "SKU",
          repeat: {
            mode: "per_product",
            product_list: "core",
            product_filter: { product_attr: "brand", op: "eq", value: "X" },
          },
          questions: [{ key: "on_shelf", type: "boolean", label: "On shelf?" }],
        },
      ],
    },
  ],
};

const doc = (): BuilderDoc => {
  const d = fromDocument(structuredClone(DOCUMENT));
  if (!d) throw new Error("not a document");
  return d;
};

/** Ids by key (and `question/option` for options). */
function idOf(d: BuilderDoc, key: string): string {
  for (const t of d.templates) {
    if (t.data.key === key) return t.id;
    for (const b of t.blocks) {
      if (b.data.key === key) return b.id;
      for (const q of b.questions) {
        if (q.data.key === key) return q.id;
        for (const o of q.options ?? []) if (`${q.data.key}/${o.data.key}` === key) return o.id;
      }
    }
  }
  throw new Error(`no ${key}`);
}

const questionKeys = (d: BuilderDoc) =>
  d.templates[0]?.blocks.map((b) => b.questions.map((q) => q.data.key));

describe("document ⇄ tree", () => {
  test("round trip keeps every field, conditions included", () => {
    expect(toDocument(doc())).toEqual(DOCUMENT);
  });

  test("an empty draft starts a new document", () => {
    const d = fromDocument(null);
    expect(d && toDocument(d)).toEqual({ schema_version: 1, templates: [] });
  });

  test("missing lists are empty lists", () => {
    const d = fromDocument({ templates: [{ key: "t", blocks: [{ key: "b" }] }] });
    expect(d && toDocument(d)).toEqual({
      templates: [{ key: "t", blocks: [{ key: "b", questions: [] }] }],
    });
    expect(fromDocument({ currency: "EUR" })?.templates).toEqual([]);
  });

  test("a document the tree cannot hold is refused", () => {
    expect(fromDocument([])).toBeUndefined();
    expect(fromDocument("x")).toBeUndefined();
    expect(fromDocument({ templates: {} })).toBeUndefined();
    expect(fromDocument({ templates: [1] })).toBeUndefined();
    expect(fromDocument({ templates: [{ blocks: "x" }] })).toBeUndefined();
    expect(fromDocument({ templates: [{ blocks: [{ questions: [null] }] }] })).toBeUndefined();
  });

  test("options that are not a list of objects stay a field of the question", () => {
    const d = fromDocument({
      templates: [{ blocks: [{ questions: [{ key: "q", options: [1] }, { key: "r" }] }] }],
    });
    const [q, r] = d?.templates[0]?.blocks[0]?.questions ?? [];
    expect(q?.options).toBeUndefined();
    expect(q?.data.options).toEqual([1]);
    expect(r?.options).toBeUndefined();
    expect(d && toDocument(d)).toEqual({
      templates: [{ blocks: [{ questions: [{ key: "q", options: [1] }, { key: "r" }] }] }],
    });
  });
});

describe("finding nodes", () => {
  test("locate gives the kind and the ancestors", () => {
    const d = doc();
    expect(locate(d, idOf(d, "visit"))?.kind).toBe("template");
    const option = locate(d, idOf(d, "promo/leaflet"));
    expect(option).toMatchObject({ kind: "option", index: 1 });
    expect(option?.question?.data.key).toBe("promo");
    expect(option?.block?.data.key).toBe("before");
    expect(locate(d, "nope")).toBeUndefined();
  });

  test("a path of a publication issue points at the deepest node", () => {
    const d = doc();
    expect(nodeAtPath(d, "templates.0.blocks.1.questions.0.type")).toBe(idOf(d, "on_shelf"));
    expect(nodeAtPath(d, "templates.0.blocks.0.questions.1.options.1.key")).toBe(
      idOf(d, "promo/leaflet"),
    );
    expect(nodeAtPath(d, "templates.0.blocks.1.repeat")).toBe(idOf(d, "sku"));
    expect(nodeAtPath(d, "templates.0.title")).toBe(idOf(d, "visit"));
    expect(nodeAtPath(d, "templates.4")).toBeUndefined();
    expect(nodeAtPath(d, "currency")).toBeUndefined();
  });

  test("names: title or label, then the key", () => {
    const d = doc();
    const t = d.templates[0];
    expect(t && nodeName(t)).toBe("Visit");
    expect(
      nodeName({ id: "x", data: { key: "k", label: " " }, fresh: false, autoKey: false }),
    ).toBe("k");
    expect(nodeName({ id: "x", data: {}, fresh: false, autoKey: false })).toBe("Untitled");
  });
});

describe("moving", () => {
  test("within a block", () => {
    const d = doc();
    const moved = moveQuestion(d, idOf(d, "promo"), idOf(d, "before"), 0);
    expect(questionKeys(moved)).toEqual([["promo", "photo_before"], ["on_shelf"]]);
  });

  test("between blocks, at a position; the condition goes with the question", () => {
    const d = doc();
    const moved = moveQuestion(d, idOf(d, "promo"), idOf(d, "sku"), 0);
    expect(questionKeys(moved)).toEqual([["photo_before"], ["promo", "on_shelf"]]);
    const end = moveQuestion(d, idOf(d, "photo_before"), idOf(d, "sku"), 99);
    expect(questionKeys(end)).toEqual([["promo"], ["on_shelf", "photo_before"]]);
    const promo = toDocument(moved).templates as typeof DOCUMENT.templates;
    expect(promo[0]?.blocks[1]?.questions[0]).toEqual(
      DOCUMENT.templates[0]?.blocks[0]?.questions[1],
    );
  });

  test("not into another template, not a block as a question", () => {
    const d = addBlock(addTemplate(doc(), NO_PUBLISHED_KEYS).doc, "", NO_PUBLISHED_KEYS).doc;
    const other = addTemplate(d, NO_PUBLISHED_KEYS);
    const block = addBlock(other.doc, other.id, NO_PUBLISHED_KEYS);
    expect(moveQuestion(block.doc, idOf(block.doc, "promo"), block.id, 0)).toBe(block.doc);
    expect(moveQuestion(block.doc, idOf(block.doc, "sku"), idOf(block.doc, "before"), 0)).toBe(
      block.doc,
    );
  });

  test("blocks and options", () => {
    const d = doc();
    const blocks = moveBlock(d, idOf(d, "sku"), 0);
    expect(blocks.templates[0]?.blocks.map((b) => b.data.key)).toEqual(["sku", "before"]);
    expect(moveBlock(d, idOf(d, "promo"), 0)).toBe(d);
    const options = moveOption(d, idOf(d, "promo/leaflet"), 0);
    expect(locate(options, idOf(d, "promo"))?.question?.options?.map((o) => o.data.key)).toEqual([
      "leaflet",
      "none",
    ]);
    expect(moveOption(d, idOf(d, "promo"), 0)).toBe(d);
  });
});

describe("adding and removing", () => {
  test("a template, a block, a question and an option with keys from their text", () => {
    const empty = fromDocument(null);
    if (!empty) throw new Error();
    const t = addTemplate(empty, NO_PUBLISHED_KEYS);
    const b = addBlock(t.doc, t.id, NO_PUBLISHED_KEYS);
    const q = addQuestion(b.doc, b.id, NO_PUBLISHED_KEYS);
    const select = setQuestionType(q.doc, q.id, "select", NO_PUBLISHED_KEYS);
    const o = addOption(select, q.id, NO_PUBLISHED_KEYS);
    expect(toDocument(o.doc)).toEqual({
      schema_version: 1,
      templates: [
        {
          key: "new_template",
          title: "New template",
          blocks: [
            {
              key: "new_block",
              title: "New block",
              required: false,
              repeat: { mode: "single" },
              questions: [
                {
                  key: "new_question",
                  type: "select",
                  label: "New question",
                  required: false,
                  options: [
                    { key: "option_1", label: "Option 1" },
                    { key: "option_2", label: "Option 2" },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
  });

  test("new keys are unique in the template and skip published keys", () => {
    const d = doc();
    const published = publishedKeys([{ templates: [{ blocks: [{ key: "new_question_2" }] }] }]);
    const first = addQuestion(d, idOf(d, "before"), published);
    const second = addQuestion(first.doc, idOf(d, "sku"), published);
    expect(locate(first.doc, first.id)?.question?.data.key).toBe("new_question");
    expect(locate(second.doc, second.id)?.question?.data.key).toBe("new_question_3");
    const block = addBlock(d, d.templates[0]?.id ?? "", NO_PUBLISHED_KEYS);
    expect(locate(block.doc, block.id)?.block?.data.key).toBe("new_block");
  });

  test("adding to what does not exist changes nothing", () => {
    const d = doc();
    expect(addBlock(d, "nope", NO_PUBLISHED_KEYS).doc).toBe(d);
    expect(addQuestion(d, idOf(d, "visit"), NO_PUBLISHED_KEYS).doc).toBe(d);
    expect(addOption(d, idOf(d, "before"), NO_PUBLISHED_KEYS).doc).toBe(d);
  });

  test("removal takes the children along", () => {
    const d = doc();
    expect(questionKeys(removeNode(d, idOf(d, "before")))).toEqual([["on_shelf"]]);
    expect(questionKeys(removeNode(d, idOf(d, "photo_before")))).toEqual([["promo"], ["on_shelf"]]);
    const noOption = removeNode(d, idOf(d, "promo/none"));
    expect(locate(noOption, idOf(d, "promo"))?.question?.options).toHaveLength(1);
    expect(removeNode(d, idOf(d, "visit")).templates).toEqual([]);
  });
});

describe("keys", () => {
  test("a new element's key follows its text until the admin types one", () => {
    const d = doc();
    const q = addQuestion(d, idOf(d, "before"), NO_PUBLISHED_KEYS);
    const renamed = setText(q.doc, q.id, "Shelf photo", NO_PUBLISHED_KEYS);
    expect(locate(renamed, q.id)?.question?.data).toMatchObject({
      key: "shelf_photo",
      label: "Shelf photo",
    });
    // `promo` is taken in the template: the next free one.
    const clash = setText(q.doc, q.id, "Promo", NO_PUBLISHED_KEYS);
    expect(locate(clash, q.id)?.question?.data.key).toBe("promo_2");
    const typed = setKey(renamed, q.id, "my_key");
    const after = setText(typed, q.id, "Other text", NO_PUBLISHED_KEYS);
    expect(locate(after, q.id)?.question?.data).toMatchObject({
      key: "my_key",
      label: "Other text",
    });
  });

  test("a loaded element keeps its key when its text changes", () => {
    const d = doc();
    const next = setText(d, idOf(d, "before"), "Before work", NO_PUBLISHED_KEYS);
    expect(locate(next, idOf(d, "before"))?.block?.data).toMatchObject({
      key: "before",
      title: "Before work",
    });
    expect(setText(d, "nope", "x", NO_PUBLISHED_KEYS)).toBe(d);
  });

  test("option keys follow their label among the options of the question", () => {
    const d = doc();
    const o = addOption(d, idOf(d, "promo"), publishedKeys([DOCUMENT]));
    expect(locate(o.doc, o.id)?.option?.data.key).toBe("option_3");
    const renamed = setText(o.doc, o.id, "Leaflet", publishedKeys([DOCUMENT]));
    expect(locate(renamed, o.id)?.option?.data).toMatchObject({
      key: "leaflet_2",
      label: "Leaflet",
    });
  });

  test("taken keys: templates among templates; blocks and questions share the template", () => {
    const d = doc();
    expect(takenKeys(d, idOf(d, "visit"))).toEqual(new Set());
    expect(takenKeys(d, idOf(d, "promo"))).toEqual(
      new Set(["before", "photo_before", "sku", "on_shelf"]),
    );
    expect(takenKeys(d, idOf(d, "promo/none"))).toEqual(new Set(["leaflet"]));
    expect(takenKeys(d, "nope")).toEqual(new Set());
  });

  test("locked once a published version has the key; new elements stay editable", () => {
    const d = doc();
    const published = publishedKeys([DOCUMENT]);
    expect(isKeyEditable(d, idOf(d, "visit"), published)).toBe(false);
    expect(isKeyEditable(d, idOf(d, "sku"), published)).toBe(false);
    expect(isKeyEditable(d, idOf(d, "promo"), published)).toBe(false);
    expect(isKeyEditable(d, idOf(d, "promo/none"), published)).toBe(false);
    // Before the first publication everything is editable.
    expect(isKeyEditable(d, idOf(d, "promo"), NO_PUBLISHED_KEYS)).toBe(true);
    // An element of the draft that no version has yet.
    const unpublished = publishedKeys([{ templates: [{ key: "visit" }] }]);
    expect(isKeyEditable(d, idOf(d, "promo"), unpublished)).toBe(true);
    expect(isKeyEditable(d, idOf(d, "promo/none"), unpublished)).toBe(true);
    // A new element typed with a published key is still the admin's to change.
    const q = addQuestion(d, idOf(d, "before"), published);
    expect(isKeyEditable(setKey(q.doc, q.id, "promo"), q.id, published)).toBe(true);
    expect(isKeyEditable(d, "nope", published)).toBe(false);
  });
});

describe("fields", () => {
  test("updates set and remove fields; the root too", () => {
    const d = doc();
    const next = updateNode(d, idOf(d, "visit"), {
      allow_unplanned: undefined,
      gps: { required: true },
    });
    expect(next.templates[0]?.data).toEqual({
      key: "visit",
      title: "Visit",
      applies_to: DOCUMENT.templates[0]?.applies_to,
      gps: { required: true },
    });
    expect(updateRoot(d, { currency: "PLN" }).root.currency).toBe("PLN");
  });

  test("another type keeps the common fields and the condition, drops the old parameters", () => {
    const d = doc();
    const promo = idOf(d, "promo");
    const multi = setQuestionType(d, promo, "multiselect", NO_PUBLISHED_KEYS);
    expect(locate(multi, promo)?.question?.options).toHaveLength(2);
    const number = setQuestionType(
      updateNode(multi, promo, { min_selected: 1 }),
      promo,
      "number",
      NO_PUBLISHED_KEYS,
    );
    const q = locate(number, promo)?.question;
    expect(q?.options).toBeUndefined();
    expect(q?.data).toEqual({
      key: "promo",
      type: "number",
      label: "Promo",
      visible_if: { q: "photo_before", op: "answered" },
    });
    expect(setQuestionType(d, promo, "select", NO_PUBLISHED_KEYS)).toBe(d);
    expect(setQuestionType(d, idOf(d, "before"), "text", NO_PUBLISHED_KEYS)).toBe(d);
  });

  test("date bounds survive date ⇄ daterange; money bounds do not become numbers", () => {
    const d = doc();
    const id = idOf(d, "on_shelf");
    const date = updateNode(setQuestionType(d, id, "date", NO_PUBLISHED_KEYS), id, {
      min: "-30d",
    });
    const range = setQuestionType(date, id, "daterange", NO_PUBLISHED_KEYS);
    expect(locate(range, id)?.question?.data.min).toBe("-30d");
    const money = updateNode(setQuestionType(d, id, "money", NO_PUBLISHED_KEYS), id, {
      min: "1.50",
    });
    expect(
      locate(setQuestionType(money, id, "number", NO_PUBLISHED_KEYS), id)?.question?.data.min,
    ).toBe(undefined);
    const odd = updateNode(d, id, { type: "rating" });
    expect(
      locate(setQuestionType(odd, id, "text", NO_PUBLISHED_KEYS), id)?.question?.data.type,
    ).toBe("text");
  });

  test("repeat: per_product keeps its filter while it stays per_product", () => {
    const d = doc();
    const sku = idOf(d, "sku");
    const other = setRepeat(d, sku, "per_product", "promo_list");
    expect(locate(other, sku)?.block?.data.repeat).toEqual({
      mode: "per_product",
      product_list: "promo_list",
      product_filter: { product_attr: "brand", op: "eq", value: "X" },
    });
    const single = setRepeat(d, sku, "single");
    expect(locate(single, sku)?.block?.data.repeat).toEqual({ mode: "single" });
    const back = setRepeat(single, sku, "per_product");
    expect(locate(back, sku)?.block?.data.repeat).toEqual({ mode: "per_product" });
    expect(setRepeat(d, idOf(d, "promo"), "single")).toBe(d);
  });
});

describe("drag and drop", () => {
  test("a question on a question or on the end of a block", () => {
    const d = doc();
    const promo = idOf(d, "promo");
    expect(questionKeys(applyDrop(d, promo, idOf(d, "on_shelf")))).toEqual([
      ["photo_before"],
      ["promo", "on_shelf"],
    ]);
    expect(questionKeys(applyDrop(d, promo, blockEndId(idOf(d, "sku"))))).toEqual([
      ["photo_before"],
      ["on_shelf", "promo"],
    ]);
    expect(
      questionKeys(applyDrop(d, idOf(d, "photo_before"), blockEndId(idOf(d, "before")))),
    ).toEqual([["promo", "photo_before"], ["on_shelf"]]);
    expect(questionKeys(applyDrop(d, promo, idOf(d, "photo_before")))).toEqual([
      ["promo", "photo_before"],
      ["on_shelf"],
    ]);
  });

  test("a block on a block, an option on an option of its question", () => {
    const d = doc();
    expect(
      applyDrop(d, idOf(d, "before"), idOf(d, "sku")).templates[0]?.blocks.map((b) => b.data.key),
    ).toEqual(["sku", "before"]);
    const moved = applyDrop(d, idOf(d, "promo/none"), idOf(d, "promo/leaflet"));
    expect(locate(moved, idOf(d, "promo"))?.question?.options?.map((o) => o.data.key)).toEqual([
      "leaflet",
      "none",
    ]);
  });

  test("nowhere else", () => {
    const base = doc();
    const other = addTemplate(base, NO_PUBLISHED_KEYS);
    const block = addBlock(other.doc, other.id, NO_PUBLISHED_KEYS);
    const d = addOption(block.doc, idOf(block.doc, "promo"), NO_PUBLISHED_KEYS).doc;
    const cases: [string, string][] = [
      [idOf(d, "promo"), idOf(d, "promo")],
      [idOf(d, "promo"), idOf(d, "sku")],
      [idOf(d, "sku"), idOf(d, "promo")],
      [idOf(d, "promo"), block.id],
      [idOf(d, "promo"), blockEndId(block.id)],
      [idOf(d, "sku"), blockEndId(idOf(d, "before"))],
      [idOf(d, "promo"), blockEndId("nope")],
      [idOf(d, "sku"), block.id],
      [idOf(d, "visit"), other.id],
      ["nope", idOf(d, "promo")],
      [idOf(d, "promo"), "nope"],
    ];
    for (const [active, over] of cases) {
      expect(canDrop(d, active, over), `${active} → ${over}`).toBe(false);
      expect(applyDrop(d, active, over)).toBe(d);
    }
    expect(canDrop(d, idOf(d, "promo"), idOf(d, "on_shelf"))).toBe(true);
  });

  test("an option not on an option of another question", () => {
    const d = doc();
    const select = setQuestionType(d, idOf(d, "on_shelf"), "select", NO_PUBLISHED_KEYS);
    const otherOption = locate(select, idOf(d, "on_shelf"))?.question?.options?.[0]?.id ?? "";
    expect(canDrop(select, idOf(d, "promo/none"), otherOption)).toBe(false);
  });
});

describe("published: by the key an element was loaded with", () => {
  test("typing a published key into an unpublished element of the draft does not lock it", () => {
    const d = doc();
    // `promo` is in the draft but not published; `before` is published.
    const published = publishedKeys([
      { templates: [{ key: "visit", blocks: [{ key: "before" }] }] },
    ]);
    const promo = idOf(d, "promo");
    const typed = setKey(d, promo, "before");
    expect(isKeyEditable(typed, promo, published)).toBe(true);
    const back = setKey(typed, promo, "promo_2");
    expect(isKeyEditable(back, promo, published)).toBe(true);
    // A published element stays locked whatever its key holds now.
    const before = idOf(d, "before");
    expect(isKeyEditable(setKey(d, before, "renamed"), before, published)).toBe(false);
  });

  test("an option is locked by the loaded keys of its question and itself", () => {
    const d = doc();
    const published = publishedKeys([DOCUMENT]);
    const none = idOf(d, "promo/none");
    expect(isKeyEditable(setKey(d, idOf(d, "promo"), "other"), none, published)).toBe(false);
    const added = addOption(d, idOf(d, "promo"), published);
    expect(isKeyEditable(setKey(added.doc, added.id, "none"), added.id, published)).toBe(true);
  });

  test("the type of a published question cannot change", () => {
    const d = doc();
    const published = publishedKeys([DOCUMENT]);
    const promo = idOf(d, "promo");
    expect(isTypeEditable(d, promo, published)).toBe(false);
    expect(setQuestionType(d, promo, "text", published)).toBe(d);
    expect(isTypeEditable(d, promo, NO_PUBLISHED_KEYS)).toBe(true);
    const q = addQuestion(d, idOf(d, "before"), published);
    expect(isTypeEditable(setKey(q.doc, q.id, "promo"), q.id, published)).toBe(true);
    expect(isTypeEditable(d, idOf(d, "before"), NO_PUBLISHED_KEYS)).toBe(false);
    expect(isTypeEditable(d, "nope", NO_PUBLISHED_KEYS)).toBe(false);
  });
});
