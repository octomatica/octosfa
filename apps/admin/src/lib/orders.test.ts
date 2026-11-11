// @vitest-environment node
// «Orders» in the admin (task O.9, ADR-0135): the checks of the form, the body of «Save» and the
// templates of the directory files against admin.yaml.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  DIRECTORY_COLUMNS,
  directoryTemplate,
  type OrderDirectory,
  orderFormOf,
  orderSettingsBody,
  vatRateError,
  vatRateRefusal,
  webhookUrlError,
  webhookUrlRefusal,
} from "./orders";

const schemas = parse(
  readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
).components.schemas;

const SAVED = {
  enabled: false,
  allow_price_list_edit: false,
  allow_warehouse_edit: true,
  discount_edit: false,
  delivery_type_enabled: false,
  promo_enabled: false,
  vat_rate: null,
};

describe("VAT rate", () => {
  test.each([
    ["", false, undefined],
    ["", true, "Set the VAT rate to turn orders on"],
    ["22", true, undefined],
    ["7,5", false, undefined],
    ["0.25", false, undefined],
    ["100", false, "A number from 0 to less than 100, at most 2 decimal places"],
    ["1.234", false, "A number from 0 to less than 100, at most 2 decimal places"],
    ["-1", false, "A number from 0 to less than 100, at most 2 decimal places"],
  ])("%j with orders %s", (vatRate, enabled, error) => {
    expect(vatRateError({ ...orderFormOf(SAVED), enabled, vatRate })).toBe(error);
  });

  test("a refusal of the API about the rate — its text", () => {
    expect(vatRateRefusal("body/vat_rate Set the rate")).toBe("Set the rate");
    expect(vatRateRefusal("Forbidden")).toBeUndefined();
  });
});

describe("the body of «Save»", () => {
  test("nothing changed — nothing to send", () => {
    expect(orderSettingsBody(SAVED, orderFormOf(SAVED))).toBeUndefined();
    const saved = { ...SAVED, vat_rate: "7.50" };
    expect(orderSettingsBody(saved, { ...orderFormOf(saved), vatRate: "7,5" })).toBeUndefined();
  });

  test("only what changed; the rate as the API takes it, empty — null", () => {
    const form = { ...orderFormOf(SAVED), enabled: true, promo_enabled: true, vatRate: "7,50" };
    expect(orderSettingsBody(SAVED, form)).toEqual({
      enabled: true,
      promo_enabled: true,
      vat_rate: "7.5",
    });
    const saved = { ...SAVED, vat_rate: "22.00" };
    expect(orderSettingsBody(saved, { ...orderFormOf(saved), vatRate: " " })).toEqual({
      vat_rate: null,
    });
  });
});

describe("directory templates", () => {
  const description: string = schemas.ImportOrderDirectoryRequestInput.description;
  const columns = (directory: string) =>
    new RegExp(`(?:^|; |: )${directory}: ([^;]+?)(?:;|$|\\.)`)
      .exec(description.replace(/\s+/g, " "))?.[1]
      ?.split(", ")
      .map((c) => c.replace("*", ""));

  test.each(Object.keys(DIRECTORY_COLUMNS) as OrderDirectory[])("%s", (directory) => {
    expect(DIRECTORY_COLUMNS[directory]).toEqual(columns(directory));
    const lines = directoryTemplate(directory).csv().slice(1).trimEnd().split("\r\n");
    expect(lines[0]).toBe(DIRECTORY_COLUMNS[directory].join(","));
    for (const line of lines.slice(1)) {
      expect(line.split(",")).toHaveLength(DIRECTORY_COLUMNS[directory].length);
    }
  });
});

describe("webhook address", () => {
  const invalid = "An https:// address without a login, at most 2000 characters";
  test.each([
    ["", "Enter the https:// address of the webhook"],
    [" https://erp.example.com/orders ", undefined],
    ["http://erp.example.com", invalid],
    ["erp", invalid],
    ["https://u:p@erp.example.com", invalid],
    [`https://e.com/${"a".repeat(2000)}`, invalid],
  ])("%j", (url, error) => {
    expect(webhookUrlError(url)).toBe(error);
  });

  test("a refusal of the API about the address — its text", () => {
    expect(webhookUrlRefusal("body/webhook_url Not https")).toBe("Not https");
    expect(webhookUrlRefusal("Forbidden")).toBeUndefined();
  });
});
