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
