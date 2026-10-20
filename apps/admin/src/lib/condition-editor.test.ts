import {
  type Condition,
  checkPublication,
  conditionIssues,
  type Literal,
  type Op,
  type Template,
  type VisitConfig,
} from "@sfa/config";
import { describe, expect, test } from "vitest";
import { conditionConfig, conditionTemplate } from "../testing/condition-config";
import {
  addItem,
  availableSources,
  brokenReferences,
  type ConditionPlace,
  type ConditionRow,
  canAddGroup,
  type EditorRoot,
  findSource,
  fitsAt,
  fromCondition,
  groupLevels,
  MAX_GROUP_DEPTH,
  newBrokenReferences,
  newRow,
  operatorsFor,
  removeItem,
  replaceItem,
  rowIssue,
  type SourceOption,
  setMode,
  setOperator,
  setSource,
  toCondition,
  type ValueField,
  type ValueType,
  valueField,
  valueFits,
} from "./condition-editor";
import { conditionNames, conditionText } from "./condition-text";

const template = conditionTemplate();
const names = conditionNames(template);
const catalog = { outletAttributes: ["format", "city"], productAttributes: ["size"] };

const cmp = (q: string, op: Op, value?: Literal): Condition =>
  value === undefined ? { q, op } : { q, op, value };
const attr = (name: string, value: string): Condition => ({ attr: name, op: "eq", value });

const roundTrip = (c: Condition | undefined) => toCondition(fromCondition(c, names));

describe("fromCondition / toCondition", () => {
  test("the sample template passes publication", () => {
    expect(checkPublication(conditionConfig(), [], { slice1: false })).toMatchObject({ ok: true });
  });

  test.each<[string, Condition]>([
    ["a bare comparison", cmp("on_shelf", "eq", false)],
    ["no value", cmp("shelf_photo", "answered")],
    ["a list value", { attr: "format", op: "in", value: ["super", "hyper"] }],
    ["an SKU attribute", { product_attr: "brand", op: "neq", value: "Acme" }],
    ["a group of one", { all: [cmp("on_shelf", "eq", true)] }],
    ["any of", { any: [attr("chain", "A"), attr("chain", "B")] }],
    [
      "three levels",
      {
        all: [
          attr("chain", "A"),
          { any: [attr("city", "X"), { all: [attr("region", "N"), cmp("facings", "gt", "2")] }] },
        ],
      },
    ],
    ["not at the root", { not: attr("chain", "A") }],
    ["not inside a group", { any: [attr("chain", "A"), { not: attr("city", "X") }] }],
    [
      "a group deeper than three",
      { all: [{ any: [{ all: [{ any: [attr("chain", "A"), attr("chain", "B")] }] }] }] },
    ],
  ])("%s is saved back unchanged", (_, c) => {
    expect(roundTrip(c)).toEqual(c);
  });

  test("unrecognized forms are kept as they are", () => {
    const odd = [
      { q: "on_shelf", attr: "chain", op: "eq", value: true },
      { q: "on_shelf", op: "eq", value: true, note: "x" },
      { q: "on_shelf", op: "like", value: true },
      { q: "on_shelf", op: "eq", value: { a: 1 } },
      { all: [] },
      { all: [attr("chain", "A")], any: [attr("chain", "B")] },
      { not: "x" },
      "x",
    ] as unknown as Condition[];
    for (const c of odd) {
      const root = fromCondition(c, names);
      expect(root.items).toMatchObject([{ kind: "readonly", reason: "unknown" }]);
      expect(toCondition(root)).toEqual(c);
    }
  });

  test("a bare comparison opens as All of with one row", () => {
    expect(fromCondition(cmp("on_shelf", "eq", false), names)).toEqual({
      kind: "group",
      mode: "all",
      bare: true,
      items: [{ kind: "row", source: { kind: "q", key: "on_shelf" }, op: "eq", value: false }],
    });
  });

  test("not and too deep groups are read-only with their text", () => {
    const deep: Condition = { all: [{ any: [{ all: [{ any: [attr("chain", "A")] }] }] }] };
    const root = fromCondition({ all: [{ not: cmp("on_shelf", "eq", true) }, deep] }, names);
    expect(root.items[0]).toEqual({
      kind: "readonly",
      reason: "not",
      condition: { not: cmp("on_shelf", "eq", true) },
      text: "not (On shelf? = Yes)",
    });
    // Root (1) → deep (2) → any (3) → all (4): the fourth level is read-only.
    expect(root.items[1]).toMatchObject({
      kind: "group",
      items: [{ kind: "group", items: [{ kind: "readonly", reason: "too_deep" }] }],
    });
  });

  test("without names the text names sources by key", () => {
    expect(fromCondition({ not: cmp("on_shelf", "eq", true) }).items[0]).toMatchObject({
      text: "not (on_shelf = true)",
    });
  });

  test("no condition is an empty root, and an empty root saves as none", () => {
    const root = fromCondition(undefined);
    expect(root).toEqual({ kind: "group", mode: "all", items: [], bare: true });
    expect(toCondition(root)).toBeUndefined();
  });
});

const row = (key: string, value: Literal): ConditionRow => ({
  kind: "row",
  source: { kind: "attr", key },
  op: "eq",
  value,
});

describe("changes of the tree", () => {
  test("a new condition with one row is bare, with two rows a group", () => {
    let root = addItem(fromCondition(undefined), [], row("chain", "A"));
    expect(toCondition(root)).toEqual(attr("chain", "A"));
    root = addItem(root, [], row("city", "X"));
    expect(toCondition(root)).toEqual({ all: [attr("chain", "A"), attr("city", "X")] });
    root = setMode(root, [], "any");
    expect(toCondition(root)).toEqual({ any: [attr("chain", "A"), attr("city", "X")] });
  });

  test("a bare root with one group keeps the group", () => {
    const group = { kind: "group" as const, mode: "any" as const, items: [row("chain", "A")] };
    const root = addItem(fromCondition(undefined), [], group);
    expect(toCondition(root)).toEqual({ all: [{ any: [attr("chain", "A")] }] });
  });

  test("groups nest up to three levels", () => {
    expect(MAX_GROUP_DEPTH).toBe(3);
    expect(canAddGroup([])).toBe(true);
    expect(canAddGroup([0])).toBe(true);
    expect(canAddGroup([0, 0])).toBe(false);
    const group = (): EditorRoot["items"][number] => ({ kind: "group", mode: "all", items: [] });
    let root = addItem(fromCondition(undefined), [], group());
    root = addItem(root, [0], group());
    expect(() => addItem(root, [0, 0], group())).toThrow(/at most 3/);
    expect(() => replaceItem(root, [0, 0, 0], group())).toThrow(/at most 3/);
    root = addItem(root, [0, 0], row("chain", "A"));
    expect(toCondition(root)).toEqual({ all: [{ all: [{ all: [attr("chain", "A")] }] }] });
  });

  test("a group with groups inside is checked by its own depth", () => {
    const inner: EditorRoot["items"][number] = {
      kind: "group",
      mode: "any",
      items: [{ kind: "group", mode: "all", items: [row("chain", "A")] }],
    };
    expect(groupLevels(inner)).toBe(2);
    expect(groupLevels(row("chain", "A"))).toBe(0);
    expect(fitsAt([], inner)).toBe(true);
    let root = addItem(fromCondition(undefined), [], inner);
    expect(fitsAt([0], inner)).toBe(false);
    expect(() => addItem(root, [0], inner)).toThrow(/at most 3/);
    root = addItem(root, [], row("city", "X"));
    expect(() => replaceItem(root, [0, 0], inner)).toThrow(/at most 3/);
    expect(toCondition(replaceItem(root, [1], inner))).toEqual({
      all: [{ any: [{ all: [attr("chain", "A")] }] }, { any: [{ all: [attr("chain", "A")] }] }],
    });
  });

  test("replace and remove; an emptied nested group is dropped", () => {
    let root = fromCondition({ all: [attr("chain", "A"), { any: [attr("city", "X")] }] }, names);
    root = replaceItem(root, [1, 0], row("city", "Y"));
    expect(toCondition(root)).toEqual({ all: [attr("chain", "A"), { any: [attr("city", "Y")] }] });
    root = removeItem(root, [1, 0]);
    expect(toCondition(root)).toEqual({ all: [attr("chain", "A")] });
    root = removeItem(root, [0]);
    expect(toCondition(root)).toBeUndefined();
  });

  test("a read-only item can be replaced by a row", () => {
    const root = fromCondition({ not: attr("chain", "A") }, names);
    expect(toCondition(replaceItem(root, [0], row("chain", "B")))).toEqual(attr("chain", "B"));
  });

  test("bad paths throw", () => {
    const root = fromCondition(attr("chain", "A"), names);
    expect(() => removeItem(root, [])).toThrow(/root/);
    expect(() => replaceItem(root, [], row("chain", "B"))).toThrow(/root/);
    expect(() => addItem(root, [0], row("chain", "B"))).toThrow(/No group at 0/);
  });
});

/** `config` with `condition` at `place` of its template. */
function withCondition(place: ConditionPlace, condition: Condition): VisitConfig {
  const t = conditionTemplate();
  if (place.kind === "applies_to") t.applies_to = condition;
  else if (place.kind === "product_filter") {
    const repeat = t.blocks[1]?.repeat;
    if (repeat?.mode === "per_product") repeat.product_filter = condition;
  } else if (place.kind === "block") {
    const block = t.blocks[place.block];
    if (block !== undefined) block.visible_if = condition;
  } else {
    const q = t.blocks[place.block]?.questions[place.question];
    if (q !== undefined) q.visible_if = condition;
  }
  return conditionConfig(t);
}

const fullCatalog = { ...catalog, productLists: ["core"] };
const issuesAt = (place: ConditionPlace, condition: Condition) =>
  conditionIssues(withCondition(place, condition), fullCatalog);

const keys = (options: SourceOption[]) => options.map((o) => `${o.source.kind}:${o.source.key}`);

const PLACES: ConditionPlace[] = [
  { kind: "applies_to" },
  { kind: "product_filter" },
  ...template.blocks.map((_, block) => ({ kind: "block" as const, block })),
  ...template.blocks.flatMap((b, block) =>
    b.questions.map((_, question) => ({ kind: "question" as const, block, question })),
  ),
];

describe("availableSources", () => {
  const outlet = ["attr:city", "attr:region", "attr:chain", "attr:channel", "attr:format"];
  const product = ["product_attr:brand", "product_attr:category", "product_attr:size"];

  test("applies_to reads only outlet attributes: standard ones and the project's, once each", () => {
    expect(keys(availableSources(template, { kind: "applies_to" }, catalog))).toEqual(outlet);
  });

  test("product_filter reads outlet and SKU attributes", () => {
    expect(keys(availableSources(template, { kind: "product_filter" }, catalog))).toEqual([
      ...outlet,
      ...product,
    ]);
  });

  test("a block condition reads earlier single blocks, never SKU attributes", () => {
    expect(keys(availableSources(template, { kind: "block", block: 0 }))).toEqual(
      outlet.slice(0, 4),
    );
    // Neither the per_product block itself nor the per_product block before the promo block.
    const general = ["q:promo_present", "q:store_type", "q:displays", "q:shelf_photo"];
    expect(keys(availableSources(template, { kind: "block", block: 1 }, catalog))).toEqual([
      ...general,
      ...outlet,
    ]);
    expect(keys(availableSources(template, { kind: "block", block: 2 }, catalog))).toEqual([
      ...general,
      ...outlet,
    ]);
  });

  test("a question reads questions above it; in a per_product block also SKU attributes", () => {
    const general = ["q:promo_present", "q:store_type", "q:displays", "q:shelf_photo"];
    expect(
      keys(availableSources(template, { kind: "question", block: 0, question: 2 }, catalog)),
    ).toEqual(["q:promo_present", "q:store_type", ...outlet]);
    expect(
      keys(availableSources(template, { kind: "question", block: 1, question: 1 }, catalog)),
    ).toEqual([...general, "q:on_shelf", ...outlet, ...product]);
    expect(
      keys(availableSources(template, { kind: "question", block: 2, question: 1 }, catalog)),
    ).toEqual([...general, "q:promo_period", ...outlet]);
  });

  test("a question carries its label, type and options", () => {
    const options = availableSources(template, { kind: "question", block: 2, question: 0 });
    expect(findSource(options, { kind: "q", key: "store_type" })).toEqual({
      source: { kind: "q", key: "store_type" },
      label: "Store type",
      type: "select",
      options: [
        { key: "super", label: "Super" },
        { key: "hyper", label: "Hyper" },
      ],
    });
    expect(findSource(options, { kind: "q", key: "on_shelf" })).toBeUndefined();
  });

  test("a repeated key is offered once", () => {
    const t = conditionTemplate();
    t.blocks[2]?.questions.push({
      key: "promo_present",
      type: "text",
      label: "Dup",
      required: false,
    });
    const options = availableSources(t, { kind: "question", block: 2, question: 6 });
    expect(options.filter((o) => o.source.key === "promo_present")).toHaveLength(1);
  });

  test("a repeated key means the first question, even one of a per_product block", () => {
    const t = conditionTemplate();
    t.blocks[2]?.questions.push(
      { key: "on_shelf", type: "text", label: "Dup", required: false },
      { key: "last", type: "text", label: "Last", required: false },
    );
    const place: ConditionPlace = { kind: "question", block: 2, question: 6 };
    expect(findSource(availableSources(t, place), { kind: "q", key: "on_shelf" })).toBeUndefined();
    const last = t.blocks[2]?.questions[6];
    if (last !== undefined) last.visible_if = cmp("on_shelf", "answered");
    const issues = conditionIssues(conditionConfig(t), undefined).map((i) => i.code);
    expect(issues).toEqual(["per_product_reference"]);
  });

  test("offers exactly what publication accepts at every place", () => {
    const questionKeys = template.blocks.flatMap((b) => b.questions.map((q) => q.key));
    for (const place of PLACES) {
      const offered = new Set(keys(availableSources(template, place, catalog)));
      const candidates: Condition[] = [
        ...questionKeys.map((q) => cmp(q, "answered")),
        { attr: "chain", op: "answered" },
        { attr: "format", op: "answered" },
        { product_attr: "brand", op: "answered" },
        { product_attr: "size", op: "answered" },
      ];
      for (const c of candidates) {
        const [kind, key] = Object.entries(c)[0] as [string, string];
        const accepted = issuesAt(place, c).length === 0;
        expect({ place, source: `${kind}:${key}`, accepted }).toEqual({
          place,
          source: `${kind}:${key}`,
          accepted: offered.has(`${kind}:${key}`),
        });
      }
    }
  });
});

const ALL_OPS: Op[] = [
  "eq",
  "neq",
  "in",
  "nin",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
  "answered",
  "not_answered",
];

/** A source of each type, read from the last question of the sample template. */
const PROBES: [ValueType, string][] = [
  ["boolean", "promo_present"],
  ["select", "store_type"],
  ["multiselect", "displays"],
  ["photo", "shelf_photo"],
  ["daterange", "promo_period"],
  ["date", "promo_start"],
  ["number", "facings"],
  ["text", "comment"],
  ["attribute", "chain"],
];
const LAST: ConditionPlace = { kind: "question", block: 2, question: 4 };
const lastOptions = availableSources(template, LAST, catalog);

function sample(field: ValueField): Literal | undefined {
  if (field.kind === "none") return undefined;
  const one: Record<typeof field.kind, Literal> = {
    boolean: true,
    number: "12.50",
    date: "2026-10-20",
    text: "x",
    option: field.options[0]?.key ?? "",
  };
  return field.list ? [one[field.kind] as string] : one[field.kind];
}

const asCondition = (r: ConditionRow): Condition =>
  toCondition({ kind: "group", mode: "all", items: [r], bare: true }) as Condition;

describe("operators and values", () => {
  test("by type, as ADR-0024 п. 2–3", () => {
    expect(operatorsFor("boolean")).toEqual(["eq", "neq", "in", "nin", "answered", "not_answered"]);
    expect(operatorsFor("money")).toContain("gte");
    expect(operatorsFor("multiselect")).toEqual(["contains", "answered", "not_answered"]);
    expect(operatorsFor("photo")).toEqual(["answered", "not_answered"]);
    expect(operatorsFor("attribute")).not.toContain("gt");
    expect(operatorsFor("attribute")).not.toContain("contains");
  });

  test("every operator offered with a value of its field passes publication; others do not", () => {
    for (const [type, key] of PROBES) {
      const source = lastOptions.find((o) => o.source.key === key) as SourceOption;
      expect(source.type).toBe(type);
      for (const op of ALL_OPS) {
        const offered = operatorsFor(type).includes(op);
        const field = offered
          ? valueField(source, op)
          : ({ kind: "text", list: false, options: [] } as const);
        const value = sample(field);
        const r: ConditionRow = {
          ...newRow(source),
          op,
          ...(value === undefined ? {} : { value }),
        };
        if (offered) expect(rowIssue(r, lastOptions)).toBeUndefined();
        else expect(rowIssue(r, lastOptions)).toBe("operator_not_allowed");
        const codes = issuesAt(LAST, asCondition(r)).map((i) => i.code);
        expect({ type, op, codes }).toEqual({
          type,
          op,
          codes: offered ? [] : ["operator_not_allowed"],
        });
      }
    }
  });

  test("the value field by source and operator", () => {
    const select = findSource(lastOptions, { kind: "q", key: "store_type" }) as SourceOption;
    expect(valueField(select, "in")).toEqual({
      kind: "option",
      list: true,
      options: select.options,
    });
    expect(valueField(select, "answered")).toEqual({ kind: "none" });
    const money = findSource(
      availableSources(template, { kind: "question", block: 1, question: 1 }),
      {
        kind: "q",
        key: "on_shelf",
      },
    ) as SourceOption;
    expect(valueField(money, "eq")).toMatchObject({ kind: "boolean", list: false });
  });

  test("values publication rejects are invalid in the editor too", () => {
    const bad: [string, Op, Literal][] = [
      ["store_type", "eq", "mini"],
      ["promo_start", "gt", "2026-02-31"],
      ["promo_start", "gt", "20261020"],
      ["facings", "gt", "1.0.0"],
      ["facings", "eq", "01"],
      ["promo_present", "eq", "yes"],
      ["comment", "eq", 5],
      ["store_type", "in", ["super", "mini"]],
      ["store_type", "eq", ["super"]],
      ["store_type", "in", "super"],
    ];
    for (const [key, op, value] of bad) {
      const r: ConditionRow = { kind: "row", source: { kind: "q", key }, op, value };
      expect({ key, value, issue: rowIssue(r, lastOptions) }).toEqual({
        key,
        value,
        issue: "value_invalid",
      });
      expect(issuesAt(LAST, asCondition(r)).map((i) => i.code)).toEqual(["invalid_literal"]);
    }
    const answered: ConditionRow = {
      kind: "row",
      source: { kind: "q", key: "shelf_photo" },
      op: "answered",
      value: "x",
    };
    expect(rowIssue(answered, lastOptions)).toBe("value_invalid");
  });

  test("a number may also be a JSON number", () => {
    const facings = findSource(lastOptions, { kind: "q", key: "facings" }) as SourceOption;
    expect(valueFits(valueField(facings, "gt"), 3)).toBe(true);
    expect(valueFits(valueField(facings, "gt"), Number.NaN)).toBe(false);
    expect(valueFits({ kind: "none" }, undefined)).toBe(true);
  });

  test("a missing value, an empty list and an unavailable source", () => {
    const missing: ConditionRow = { kind: "row", source: { kind: "q", key: "facings" }, op: "gt" };
    expect(rowIssue(missing, lastOptions)).toBe("value_missing");
    expect(rowIssue({ ...missing, op: "in", value: [] }, lastOptions)).toBe("value_missing");
    // on_shelf is in the per_product block: not readable from the promo block.
    expect(rowIssue({ ...missing, source: { kind: "q", key: "on_shelf" } }, lastOptions)).toBe(
      "source_unavailable",
    );
  });

  test("a new row takes the first operator of its source and no value", () => {
    const by = (key: string) => lastOptions.find((o) => o.source.key === key) as SourceOption;
    expect(newRow(by("store_type"))).toEqual({
      kind: "row",
      source: { kind: "q", key: "store_type" },
      op: "eq",
    });
    expect(newRow(by("displays")).op).toBe("contains");
    expect(newRow(by("shelf_photo")).op).toBe("answered");
  });

  test("another operator moves the value between one and a list, or drops it", () => {
    const store = findSource(lastOptions, { kind: "q", key: "store_type" }) as SourceOption;
    const eq: ConditionRow = { ...newRow(store), value: "super" };
    const inList = setOperator(eq, store, "in");
    expect(inList).toMatchObject({ op: "in", value: ["super"] });
    expect(setOperator(inList, store, "neq")).toMatchObject({ op: "neq", value: "super" });
    expect(setOperator(eq, store, "answered")).toEqual({
      kind: "row",
      source: store.source,
      op: "answered",
    });
    expect(setOperator({ ...eq, op: "in", value: [] }, store, "eq")).not.toHaveProperty("value");
  });

  test("another source keeps the operator and value only when they fit", () => {
    const by = (key: string) => lastOptions.find((o) => o.source.key === key) as SourceOption;
    const chain: ConditionRow = { ...newRow(by("chain")), op: "in", value: ["super"] };
    // An attribute string list fits store_type only if every item is an option key.
    expect(setSource(chain, by("store_type"))).toEqual({
      kind: "row",
      source: { kind: "q", key: "store_type" },
      op: "in",
      value: ["super"],
    });
    expect(setSource({ ...chain, value: ["mini"] }, by("store_type"))).not.toHaveProperty("value");
    expect(setSource(chain, by("facings"))).toMatchObject({ op: "in" });
    // multiselect has no in: contains, and "super" is not one of its options.
    expect(setSource({ ...chain, value: ["pallet"] }, by("displays"))).toEqual({
      kind: "row",
      source: { kind: "q", key: "displays" },
      op: "contains",
      value: "pallet",
    });
    expect(setSource(chain, by("displays"))).not.toHaveProperty("value");
  });
});

/** The template with block `from` moved to position `to`. */
function moveBlock(t: Template, from: number, to: number): Template {
  const blocks = [...t.blocks];
  const [block] = blocks.splice(from, 1);
  if (block !== undefined) blocks.splice(to, 0, block);
  return { ...t, blocks: blocks as Template["blocks"] };
}

describe("brokenReferences («only backwards»)", () => {
  const promoIf = (): Template => {
    const t = conditionTemplate();
    const promo = t.blocks[2];
    if (promo !== undefined) promo.visible_if = cmp("promo_present", "eq", true);
    const start = promo?.questions[1];
    if (start !== undefined) start.visible_if = cmp("promo_period", "answered");
    return t;
  };

  test("none while every reference points back", () => {
    expect(brokenReferences(conditionConfig(promoIf()))).toEqual([]);
  });

  test("a question moved below its condition", () => {
    const after = conditionConfig(moveBlock(promoIf(), 0, 2));
    expect(brokenReferences(after)).toEqual([
      expect.objectContaining({
        path: "templates.0.blocks.1.visible_if.q",
        code: "forward_reference",
        owner: "promo",
        question: "promo_present",
      }),
    ]);
  });

  test("a question moved after the one whose condition reads it", () => {
    const t = promoIf();
    const promo = t.blocks[2];
    if (promo !== undefined) promo.questions.reverse();
    expect(brokenReferences(conditionConfig(t))).toEqual([
      expect.objectContaining({
        path: "templates.0.blocks.2.questions.3.visible_if.q",
        code: "forward_reference",
        owner: "promo_start",
        question: "promo_period",
      }),
    ]);
  });

  test("a deleted question and a question moved into a per_product block", () => {
    const t = promoIf();
    const [period] = t.blocks[2]?.questions.splice(0, 1) ?? [];
    expect(brokenReferences(conditionConfig(t))).toMatchObject([
      { code: "unknown_question", owner: "promo_start", question: "promo_period" },
    ]);
    if (period !== undefined) t.blocks[1]?.questions.push(period);
    expect(brokenReferences(conditionConfig(t))).toMatchObject([
      { code: "per_product_reference", owner: "promo_start", question: "promo_period" },
    ]);
  });

  test("other issues are not reference issues", () => {
    const t = promoIf();
    t.applies_to = cmp("promo_present", "eq", true);
    const promo = t.blocks[2];
    if (promo !== undefined) promo.visible_if = cmp("promo_present", "gt", true);
    expect(brokenReferences(conditionConfig(t))).toEqual([]);
  });

  test("newBrokenReferences: only what the change broke", () => {
    const before = promoIf();
    const start = before.blocks[2]?.questions[1];
    if (start !== undefined) start.visible_if = cmp("gone", "answered");
    const after = moveBlock(before, 0, 2);
    expect(brokenReferences(conditionConfig(after))).toHaveLength(2);
    expect(newBrokenReferences(conditionConfig(before), conditionConfig(after))).toMatchObject([
      { code: "forward_reference", owner: "promo", question: "promo_present" },
    ]);
  });

  test("newBrokenReferences: the same keys in another template are another reference", () => {
    const broken = promoIf();
    const start = broken.blocks[2]?.questions[1];
    if (start !== undefined) start.visible_if = cmp("gone", "answered");
    const fine = promoIf();
    const before: VisitConfig = { ...conditionConfig(broken), templates: [broken, fine] };
    const after: VisitConfig = { ...before, templates: [broken, broken] };
    expect(newBrokenReferences(before, after)).toMatchObject([
      { path: "templates.1.blocks.2.questions.1.visible_if.q", owner: "promo_start" },
    ]);
  });
});

describe("S2-4 built in the editor", () => {
  test("Promo block at hyper outlets, a question by an earlier answer; publication accepts", () => {
    const t = conditionTemplate();
    const blockPlace: ConditionPlace = { kind: "block", block: 2 };
    const blockSources = availableSources(t, blockPlace, catalog);
    const format = findSource(blockSources, { kind: "attr", key: "format" }) as SourceOption;
    const blockRoot = addItem(fromCondition(undefined), [], { ...newRow(format), value: "hyper" });

    const questionPlace: ConditionPlace = { kind: "question", block: 2, question: 1 };
    const qSources = availableSources(t, questionPlace, catalog);
    const promo = findSource(qSources, { kind: "q", key: "promo_present" }) as SourceOption;
    const qRoot = addItem(fromCondition(undefined), [], { ...newRow(promo), value: true });

    const blockIf = toCondition(blockRoot) as Condition;
    const questionIf = toCondition(qRoot) as Condition;
    expect(blockIf).toEqual({ attr: "format", op: "eq", value: "hyper" });
    expect(questionIf).toEqual({ q: "promo_present", op: "eq", value: true });
    expect(conditionText(questionIf, names)).toBe("Promo present? = Yes");

    const config = withCondition(questionPlace, questionIf);
    const block = config.templates[0].blocks[2];
    if (block !== undefined) block.visible_if = blockIf;
    expect(checkPublication(config, [], { slice1: false, catalog: fullCatalog })).toMatchObject({
      ok: true,
    });
  });
});
