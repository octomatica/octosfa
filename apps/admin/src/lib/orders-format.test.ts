// How the orders of the admin read (task O.10): money, numbers and the transfer status.
import { describe, expect, test } from "vitest";
import { moneyText, numberText, transferText } from "./orders";

const transfer = (status: "pending" | "sent" | "failed" | null) => ({
  status,
  attempts: 0,
  error: null,
  transferred_at: null,
  next_at: null,
});

describe("orders format", () => {
  test("money in the currency with two places; an unknown code — the number and the code", () => {
    expect(moneyText("330.0000", "PLN")).toMatch(/^PLN\s330\.00$|^330\.00\sPLN$/);
    expect(moneyText("1234.5", "EUR")).toContain("1,234.50");
    expect(moneyText("12", "ZZZ1")).toBe("12 ZZZ1");
    expect(moneyText("oops", "PLN")).toBe("oops");
  });

  test("numbers up to three places", () => {
    expect(numberText("1.5000")).toBe("1.5");
    expect(numberText("22.00")).toBe("22");
    expect(numberText("x")).toBe("x");
  });

  test("the transfer status in words; none — no connector", () => {
    expect(transferText(transfer("sent"))).toBe("Sent");
    expect(transferText(transfer("failed"))).toBe("Failed");
    expect(transferText(transfer("pending"))).toBe("Pending");
    expect(transferText(transfer(null))).toBe("No connector");
  });
});
