// Task 2.14, S2-A1: answers of all types as text and per_product blocks as rows by SKU.
import { describe, expect, test } from "vitest";
import {
  answerText,
  attributesText,
  type CardProductBlock,
  type CardSingleBlock,
  cardContent,
  dateText,
  NO_ANSWER,
  productText,
  type VisitDetail,
  type VisitPhoto,
} from "./visit-format";

const OPTIONS = [
  { key: "oos", label: "Out of stock" },
  { key: "delisted", label: "Delisted" },
];

describe("answerText", () => {
  test("by the type of the question", () => {
    expect(answerText(true, { type: "boolean" })).toBe("Yes");
    expect(answerText(false)).toBe("No");
    expect(answerText(12, { type: "number" })).toBe("12");
    expect(answerText(2.5, { type: "number", unit: "kg" })).toBe("2.5 kg");
    expect(answerText("12.50", { type: "money" }, "PLN")).toBe("12.50 PLN");
    expect(answerText("12.50", { type: "money" }, null)).toBe("12.50");
    expect(answerText("Line one", { type: "text" })).toBe("Line one");
    expect(answerText("oos", { type: "select", options: OPTIONS })).toBe("Out of stock");
    expect(answerText(["delisted", "oos"], { type: "multiselect", options: OPTIONS })).toBe(
      "Delisted, Out of stock",
    );
    expect(answerText("2026-10-17", { type: "date" })).toBe("17 Oct 2026");
    expect(answerText({ from: "2026-10-01", to: "2026-10-31" }, { type: "daterange" })).toBe(
      "From 1 Oct 2026 to 31 Oct 2026",
    );
  });

  test("no answer, and values not in the format of their type, as they are", () => {
    expect(answerText(undefined, { type: "number" })).toBe(NO_ANSWER);
    expect(answerText(null)).toBe(NO_ANSWER);
    expect(answerText([], { type: "multiselect", options: OPTIONS })).toBe(NO_ANSWER);
    // An option the version does not know: its key.
    expect(answerText("gone", { type: "select", options: OPTIONS })).toBe("gone");
    expect(answerText(["gone", 3], { type: "multiselect", options: OPTIONS })).toBe("gone, 3");
    expect(answerText("12", { type: "number", unit: "pcs" })).toBe("12");
    expect(answerText(12, { type: "money" }, "PLN")).toBe("12");
    expect(answerText("2026-13-45", { type: "date" })).toBe("2026-13-45");
    expect(answerText(20261017, { type: "date" })).toBe("20261017");
    expect(answerText({ from: "2026-10-01" }, { type: "daterange" })).toBe('{"from":"2026-10-01"}');
    expect(answerText({ count: 3 })).toBe('{"count":3}');
  });

  test("dateText reads only YYYY-MM-DD", () => {
    expect(dateText("2026-02-29")).toBeUndefined();
    expect(dateText("2026-10-17T00:00:00Z")).toBeUndefined();
    expect(dateText(undefined)).toBeUndefined();
  });

  test("attributesText: by name; none — a dash", () => {
    expect(attributesText({ format: "super", chain: "Lidl" })).toBe("chain: Lidl, format: super");
    expect(attributesText({})).toBe(NO_ANSWER);
  });

  test("productText: code and name; a SKU without code — its name", () => {
    expect(productText({ id: "x", external_code: "SKU-1", name: "Cola", attrs: null })).toBe(
      "SKU-1 · Cola",
    );
    expect(productText({ id: "x", external_code: "", name: "Unknown SKU", attrs: null })).toBe(
      "Unknown SKU",
    );
  });
});

const SKU1 = "0e000000-0000-4000-8000-0000000000c1";
const SKU2 = "0e000000-0000-4000-8000-0000000000c2";
const SKU3 = "0e000000-0000-4000-8000-0000000000c3";

const photo = (id: string, key: string, productId: string | null): VisitPhoto => ({
  id,
  question_key: key,
  product_id: productId,
  taken_at: "2026-10-17T07:00:00.000Z",
  source: "camera",
  location: null,
  status: "pending",
  uploaded_at: null,
  size_bytes: null,
  url: null,
  url_expires_at: null,
});

function visit(): VisitDetail {
  return {
    id: "0e000000-0000-4000-8000-000000000001",
    local_date: "2026-10-17",
    status: "completed",
    started_at: "2026-10-17T07:00:00.000Z",
    finished_at: "2026-10-17T07:25:00.000Z",
    start: null,
    finish: null,
    outlet: {
      id: "0d000000-0000-4000-8000-000000000001",
      external_code: "SHOP-1",
      name: "Shop 1",
      address: null,
      city: null,
      timezone: "Europe/Warsaw",
    },
    author: { id: "0c000000-0000-4000-8000-000000000005", name: "Anna" },
    config_version: 2,
    currency: "PLN",
    context: null,
    template: {
      key: "sku",
      title: "SKU check",
      blocks: [
        {
          key: "intro",
          title: "Intro",
          repeat: "single",
          products: [],
          questions: [{ key: "open", label: "Open?", type: "boolean" }],
        },
        {
          key: "avail",
          title: "Availability",
          repeat: "per_product",
          products: [
            { id: SKU1, external_code: "SKU-1", name: "Cola", attrs: null },
            { id: SKU2, external_code: "SKU-2", name: "Water", attrs: null },
          ],
          questions: [
            { key: "on_shelf", label: "On shelf?", type: "boolean" },
            { key: "shelf_photo", label: "Shelf", type: "photo" },
          ],
        },
      ],
    },
    revision: 1,
    device_time: "2026-10-17T07:26:00.000Z",
    received_at: "2026-10-17T07:27:00.000Z",
    answers: [
      { question_key: "open", product_id: null, value: true },
      { question_key: "on_shelf", product_id: SKU1, value: true },
      { question_key: "on_shelf", product_id: SKU2, value: false },
      { question_key: "shelf_photo", product_id: SKU1, value: ["p1"] },
      // Not where the template has them: a SKU on a single question, none on a per_product one.
      { question_key: "open", product_id: SKU3, value: false },
      { question_key: "on_shelf", product_id: null, value: true },
    ],
    photos: [photo("p1", "shelf_photo", SKU1), photo("p2", "gone", null)],
  };
}

describe("cardContent", () => {
  test("a single block by questions; a per_product block by rows of SKU and its questions", () => {
    const { blocks, other } = cardContent(visit());
    const [intro, avail] = blocks as [CardSingleBlock, CardProductBlock];
    expect(intro.questions.map((q) => [q.key, q.value])).toEqual([["open", true]]);
    expect(avail.repeat).toBe("per_product");
    expect(avail.questions.map((q) => q.key)).toEqual(["on_shelf", "shelf_photo"]);
    expect(avail.rows.map((r) => [r.product.external_code, r.answers.map((a) => a.value)])).toEqual(
      [
        ["SKU-1", [true, ["p1"]]],
        ["SKU-2", [false, undefined]],
      ],
    );
    expect(avail.rows[0]?.answers[1]?.photos.map((p) => p.id)).toEqual(["p1"]);
    expect(avail.rows[1]?.answers[1]?.photos).toEqual([]);
    expect(other.map((o) => [o.key, o.productId, o.value, o.photos.length])).toEqual([
      ["open", SKU3, false, 0],
      ["on_shelf", null, true, 0],
      ["gone", null, undefined, 1],
    ]);
  });
});
