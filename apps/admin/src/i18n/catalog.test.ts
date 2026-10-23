// The Russian catalog has every text of the English one (ADR-0094 п. 4). `tsc` checks the keys; this
// test also checks that no text is empty and that texts with values take the same values.
import { expect, test } from "vitest";
import { en } from "./en";
import { ru } from "./ru";

type Tree = { [key: string]: unknown };

function leaves(tree: Tree, path = ""): [string, unknown][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    value !== null && typeof value === "object"
      ? leaves(value as Tree, `${path}${key}.`)
      : [[`${path}${key}`, value] as [string, unknown]],
  );
}

test("the same keys, no empty text, functions of the same arity", () => {
  const english = leaves(en);
  const russian = new Map(leaves(ru));
  expect([...russian.keys()]).toEqual(english.map(([key]) => key));
  for (const [key, value] of english) {
    const other = russian.get(key);
    expect(typeof other, key).toBe(typeof value);
    if (typeof value === "string") expect((other as string).trim(), key).not.toBe("");
    if (typeof value === "function")
      expect((other as (...a: unknown[]) => unknown).length, key).toBe(value.length);
  }
});

/** Values a text function is tried with: plural forms, a name, no value. */
const SAMPLES: unknown[] = [1, 2, 5, "Anna", undefined];
/** Texts whose values are words of a closed list. */
const SPECIAL: Record<string, unknown[][]> = {
  "configChanges.count": [
    [1, "question", "added"],
    [2, "block", "removed"],
    [5, "template", "changed"],
  ],
  "configChanges.head": [["question", "Price", "changed"]],
};

test.each([
  ["en", en],
  ["ru", ru],
] as const)("every text function of %s gives a text", (_, catalog) => {
  for (const [key, value] of leaves(catalog)) {
    if (typeof value !== "function") continue;
    const fn = value as (...a: unknown[]) => unknown;
    const calls = SPECIAL[key] ?? SAMPLES.map((v) => Array(fn.length).fill(v));
    const texts = calls.flatMap((args) => {
      try {
        return [fn(...args)];
      } catch {
        // A value of another kind than the text takes («Anna» for a count).
        return [];
      }
    });
    expect(texts.length, key).toBeGreaterThan(0);
    for (const text of texts) {
      expect(typeof text, key).toBe("string");
      expect((text as string).trim(), key).not.toBe("");
    }
  }
});
