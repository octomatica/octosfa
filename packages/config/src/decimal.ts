// Decimals compare exactly (RFC-2, semantics 5): a JSON number by its shortest decimal form, a
// string in the format of `Decimal` of the contract. Normalized to digits without leading and
// trailing zeros and the position of the decimal point in them.
export type Decimal = { negative: boolean; digits: string; point: number };

export const decimalString = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?$/;
const numberString = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:e([+-]?[0-9]+))?$/;

export function decimal(value: unknown): Decimal | undefined {
  let m: RegExpExecArray | null = null;
  if (typeof value === "string") m = decimalString.exec(value);
  else if (typeof value === "number" && Number.isFinite(value))
    m = numberString.exec(String(value));
  if (m === null) return undefined;
  const [, sign, whole = "", frac = "", exp = "0"] = m;
  const all = whole + frac;
  const lead = all.length - all.replace(/^0+/, "").length;
  const digits = all.slice(lead).replace(/0+$/, "");
  if (digits === "") return { negative: false, digits: "", point: 0 };
  return { negative: sign === "-", digits, point: whole.length + Number(exp) - lead };
}

export function compareDecimals(a: Decimal, b: Decimal): number {
  if (a.negative !== b.negative) return a.negative ? -1 : 1;
  const sign = a.negative ? -1 : 1;
  if (a.digits === "" || b.digits === "") {
    return a.digits === b.digits ? 0 : (a.digits === "" ? -1 : 1) * sign;
  }
  if (a.point !== b.point) return (a.point < b.point ? -1 : 1) * sign;
  const length = Math.max(a.digits.length, b.digits.length);
  const x = a.digits.padEnd(length, "0");
  const y = b.digits.padEnd(length, "0");
  return x === y ? 0 : (x < y ? -1 : 1) * sign;
}
